import { useCallback, useEffect, useRef, useState } from 'react'
import { getPerfil, getSesion } from '../api'
import { useApp } from '../components/ui'
import { parseHash } from '../lib/nav'

export type Riesgo = { marca: boolean; inasistencias: number; fechas?: string[]; frase: string }
export type AccionUI = { accion: string; etiqueta: string }
export type AccionesUI = { principal: AccionUI | null; secundaria: AccionUI | null; tambien?: AccionUI | null }
export type CupoCita = { id: number; estado: string; cita_reemplazo_id: string | null; origen?: string }
export type Cita = {
  id: string; inicio: string; fin: string; duracion_min: number; profesional_id: string; box: string; paciente_id: string
  especialidad_codigo: string; especialidad_oficial: string; estado: string; origen: string; cita_original_id: string | null
  riesgo: Riesgo; acciones_ui: AccionesUI; motivo_cancelacion: string | null; cupo?: CupoCita | null
}
export type Profesional = { id: string; especialidad_codigo: string; especialidad: string; box: string }

export const CUPO_ABIERTO = ['disponible', 'en_oferta', 'sin_candidatos']
export const esPorLlenar = (c: Cita) => c.estado === 'cancelada' && !!c.cupo && CUPO_ABIERTO.includes(c.cupo.estado)
export const MOTIVOS: { id: string; label: string }[] = [
  { id: 'enfermedad', label: 'Enfermedad' }, { id: 'trabajo_estudio', label: 'Trabajo o estudio' }, { id: 'transporte', label: 'Transporte' },
  { id: 'ya_se_atendio', label: 'Ya se atendió' }, { id: 'error_agenda', label: 'Error de agenda' }, { id: 'otro', label: 'Otro' }, { id: 'no_lo_dijo', label: 'No lo dijo' },
]
export const cupoTexto = (e: string) => ({ disponible: 'Hora por llenar', en_oferta: 'Se está ofreciendo', sin_candidatos: 'Nadie pudo tomarla', recuperado: 'Ya tiene hora', expirado: 'Se pasó la hora' } as Record<string, string>)[e] ?? e
export const motivoLabel = (m: string | null) => MOTIVOS.find(x => x.id === m)?.label ?? m ?? ''
export const espCorta = (n: string) => n.replace(/ Adulto$/, '').replace(/ y Ortopedia$/, '')
export const hhmm = (iso: string) => iso.slice(11, 16)
export const mins = (iso: string) => +iso.slice(11, 13) * 60 + +iso.slice(14, 16)
export const addDays = (d: string, n: number) => { const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n)); return t.toISOString().slice(0, 10) }
export const diaSemana = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))).getUTCDay()
/** Horario informado: lunes a viernes 09:00–12:00 y 14:00–15:30. */
export const enHorario = (fecha: string, m: number) => { const d = diaSemana(fecha); return d >= 1 && d <= 5 && ((m >= 540 && m < 720) || (m >= 840 && m < 930)) }

/** Vista optimista: durante los 6 s de «Deshacer» la cita ya se ve en su estado nuevo. */
export type Diferida = { id: string; accion: 'llego' | 'atendida'; persona: string; hasta: number }
export function conOptimismo(c: Cita, p: Diferida | undefined): Cita {
  if (!p) return c
  if (p.accion === 'llego') return { ...c, estado: 'llego', acciones_ui: { principal: { accion: 'atendida', etiqueta: 'Atendida' }, secundaria: null } }
  return { ...c, estado: 'atendida', acciones_ui: { principal: { accion: 'ver', etiqueta: 'Ver detalle' }, secundaria: null } }
}

const ESPERA = 6000
type Interno = Diferida & { timer: number }

/** «Llegó» y «Atendida» se guardan a los 6 s salvo que se pulse Deshacer; si la persona se va de la pantalla, se guardan de inmediato. */
export function useDiferidas() {
  const { toast, refresh } = useApp()
  const aux = useRef({ toast, refresh })
  aux.current = { toast, refresh }
  const store = useRef(new Map<string, Interno>())
  const cadena = useRef(new Map<string, Promise<unknown>>())
  const [lista, setLista] = useState<Diferida[]>([])
  const [ahora, setAhora] = useState(Date.now())
  const sync = () => setLista([...store.current.values()].map(({ timer: _t, ...d }) => d))

  const enviar = (id: string, accion: 'llego' | 'atendida') => {
    const path = accion === 'llego' ? `/api/citas/${id}/llegada` : `/api/citas/${id}/transicion`
    const prev = cadena.current.get(id) ?? Promise.resolve()
    const p = prev.then(() => fetch(path, {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Perfil': getPerfil(), 'X-Sesion': getSesion() },
      body: accion === 'atendida' ? JSON.stringify({ estado: 'atendida' }) : undefined,
    })).then(async r => {
      if (!r.ok) { let m = `Error ${r.status}`; try { m = (await r.json()).mensaje || m } catch { /* sin cuerpo */ } aux.current.toast(m, 'err') }
    }).catch(() => aux.current.toast('No se pudo guardar. Revisa la conexión e inténtalo de nuevo.', 'err'))
      .finally(() => aux.current.refresh())
    cadena.current.set(id, p)
  }
  const guardar = useCallback((id: string) => {
    const d = store.current.get(id)
    if (!d) return
    window.clearTimeout(d.timer)
    store.current.delete(id)
    sync()
    enviar(id, d.accion)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const iniciar = useCallback((id: string, accion: 'llego' | 'atendida', persona: string) => {
    if (store.current.has(id)) guardar(id)
    const timer = window.setTimeout(() => guardar(id), ESPERA)
    store.current.set(id, { id, accion, persona, hasta: Date.now() + ESPERA, timer })
    setAhora(Date.now())
    sync()
  }, [guardar])
  const deshacer = useCallback((id: string) => {
    const d = store.current.get(id)
    if (!d) return
    window.clearTimeout(d.timer)
    store.current.delete(id)
    sync()
  }, [])
  const guardarTodo = useCallback(() => { [...store.current.keys()].forEach(guardar) }, [guardar])

  useEffect(() => {
    const salir = () => guardarTodo()
    const oculta = () => { if (document.visibilityState === 'hidden') guardarTodo() }
    const hash = () => { if (parseHash().route !== 'hoy') guardarTodo() }
    window.addEventListener('pagehide', salir)
    document.addEventListener('visibilitychange', oculta)
    window.addEventListener('hashchange', hash)
    return () => {
      window.removeEventListener('pagehide', salir)
      document.removeEventListener('visibilitychange', oculta)
      window.removeEventListener('hashchange', hash)
      guardarTodo()
    }
  }, [guardarTodo])
  useEffect(() => {
    if (!lista.length) return
    const t = window.setInterval(() => setAhora(Date.now()), 250)
    return () => window.clearInterval(t)
  }, [lista.length])

  return { lista, ahora, iniciar, deshacer, guardar, mapa: new Map(lista.map(d => [d.id, d])) as Map<string, Diferida> }
}
