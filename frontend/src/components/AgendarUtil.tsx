import { useEffect, useState, useSyncExternalStore } from 'react'
import { api, ApiError } from '../api'
import { useApp } from './ui'

/** Utilidades compartidas por Agendar hora, Ficha, Buscador y Lista de espera. */
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const DIAS_L = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const dowL = (iso: string) => DIAS_L[new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))).getUTCDay()]

/** «17 de diciembre» */
export const fechaLarga = (iso: string) => `${+iso.slice(8, 10)} de ${MESES_L[+iso.slice(5, 7) - 1]}`
/** «jueves 17 de diciembre» */
export const diaLargo = (iso: string) => `${dowL(iso)} ${fechaLarga(iso)}`
/** «jueves 17 de diciembre a las 09:30» */
export const diaHora = (iso: string) => `${diaLargo(iso)} a las ${iso.slice(11, 16)}`
/** Suma días a una fecha AAAA-MM-DD. */
export const sumarDias = (iso: string, n: number) => {
  const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n))
  return d.toISOString().slice(0, 10)
}
/** Días de calendario entre dos fechas (b − a). */
export const diasEntre = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000)
/** «hace 18 días», «hoy», «ayer» */
export const haceDias = (n: number) => (n <= 0 ? 'hoy' : n === 1 ? 'ayer' : `hace ${n} días`)
/** «Centro Médico Aurora Providencia (ficticio)» → «Aurora Providencia» */
export const centroCorto = (nombre: string) => nombre.replace(/\s*\(ficticio\)\s*$/i, '').replace(/^Centro M[eé]dico\s+/i, '')
/** El tipo de consulta del catálogo, en palabras de la secretaria. */
export const tipoLabel = (valor: string) => (/seguimiento/i.test(valor) ? 'Control' : valor)

export const OFERTA_PALABRAS: Record<string, string> = {
  aceptada: 'Aceptó', rechazada: 'Rechazó', no_contesta: 'No contestó', expirada: 'Se pasó la hora', pendiente: 'Esperando respuesta', invalidada: 'No se aplicó',
}

/** Parámetros de la URL (hash), reactivos. */
const subs = (cb: () => void) => { window.addEventListener('hashchange', cb); return () => window.removeEventListener('hashchange', cb) }
export const useHashQuery = () => {
  const h = useSyncExternalStore(subs, () => location.hash)
  return new URLSearchParams(h.split('?')[1] || '')
}

/** GET simple: reinicia al cambiar de ruta; con `vivo` se vuelve a pedir cuando la app se refresca. */
export function useGet<T>(path: string | null, vivo = false) {
  const { version } = useApp()
  const [st, setSt] = useState<{ path: string | null; data: T | null; error: ApiError | null }>({ path: null, data: null, error: null })
  const [intento, setIntento] = useState(0)
  useEffect(() => {
    if (!path) return
    let vivoFlag = true
    api<T>(path)
      .then(d => vivoFlag && setSt({ path, data: d, error: null }))
      .catch((e: ApiError) => vivoFlag && setSt({ path, data: null, error: e }))
    return () => { vivoFlag = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, intento, vivo ? version : 0])
  const actual = st.path === path && path !== null
  return { data: actual ? st.data : null, error: actual ? st.error : null, loading: path !== null && !(actual && (st.data || st.error)), retry: () => setIntento(n => n + 1) }
}

export type Ficha = {
  paciente_id: string
  riesgo: { marca: boolean; inasistencias: number; fechas: string[]; frase: string }
  frase_historial: string | null
  citas: { id: string; inicio: string; estado: string; especialidad: string; box: string; profesional_id: string }[]
  espera: { id: number; especialidad: string; especialidad_codigo: string; centro_id: string; prioridad: string; desde: string; desde_texto: string; estado: string; cita_asignada_id: string | null }[]
  ofertas: { id: number; cupo_id: number; estado: string; generada_en: string; respondida_en: string | null; hora: string; especialidad: string }[]
}
