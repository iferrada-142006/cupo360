import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Compass, PlayCircle, X } from 'lucide-react'
import { api } from '../api'
import { Button } from './kit'
import { go, parseHash, setParams } from '../lib/nav'
import { useApp } from './ui'

const VISTO = 'cupo360.tour'
const BIENVENIDA = 'cupo360.bienvenida'

type Paso = { ruta: string; objetivo: string; titulo: string; texto: string }
const PASOS: Paso[] = [
  { ruta: 'hoy', objetivo: '[data-tour="ahora"]', titulo: 'Esto te toca ahora', texto: 'Aquí aparecen, en orden de urgencia, hasta 3 cosas que conviene hacer. Cada una dice qué hacer, por qué y hasta cuándo, y tiene un solo botón.' },
  { ruta: 'hoy', objetivo: '[data-tour="agendar"]', titulo: 'Aquí agendas', texto: 'Este botón agenda una hora en menos de 30 segundos. También puedes hacer clic en un hueco vacío de la agenda o en «Agendar» junto a una persona de la lista de espera.' },
  { ruta: 'hoy', objetivo: '[data-tour="llamadas"]', titulo: 'Aquí ves a quién llamar y por qué', texto: 'En Llamadas está la lista de a quién llamar: horas por llenar y citas por confirmar. El número indica cuántas llamadas hay pendientes. Cada una explica por qué le toca a esa persona y qué decirle.' },
]

const visible = (sel: string): HTMLElement | null => {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) return el }
  return null
}

/** Recorrido de 3 pasos sobre la pantalla real. Se abre solo la primera vez y se repite con «?tour=1» (botón en Ayuda). */
export function Tour() {
  const { puedeOperar, perfil } = useApp()
  const [paso, setPaso] = useState<number | null>(null)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const card = useRef<HTMLDivElement>(null)

  const cerrar = useCallback(() => { localStorage.setItem(VISTO, '1'); setPaso(null); setParams({ tour: null }, true) }, [])
  // apertura explícita (?tour=1) o automática en la primera visita
  useEffect(() => {
    const revisar = () => { if (parseHash().params.get('tour')) { if (parseHash().route !== 'hoy') go('hoy', { tour: 1 }); else setPaso(0) } }
    revisar(); window.addEventListener('hashchange', revisar)
    return () => window.removeEventListener('hashchange', revisar)
  }, [])
  useEffect(() => {
    if (!perfil || !puedeOperar || localStorage.getItem(VISTO) || parseHash().route !== 'hoy') return
    const t = window.setTimeout(() => setPaso(p => p ?? 0), 900)
    return () => window.clearTimeout(t)
  }, [perfil, puedeOperar])

  const medir = useCallback(() => {
    if (paso === null) return
    const el = visible(PASOS[paso].objetivo)
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'auto' }); setRect(el.getBoundingClientRect()) } else setRect(null)
  }, [paso])
  useLayoutEffect(() => { medir() }, [medir])
  useEffect(() => {
    if (paso === null) return
    window.addEventListener('resize', medir); window.addEventListener('scroll', medir, true)
    const t = window.setTimeout(medir, 400)   // tras cargar la franja de tareas
    return () => { window.removeEventListener('resize', medir); window.removeEventListener('scroll', medir, true); window.clearTimeout(t) }
  }, [paso, medir])
  useEffect(() => { if (paso !== null) card.current?.focus() }, [paso])
  useEffect(() => {
    if (paso === null) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [paso, cerrar])

  if (paso === null) return null
  const p = PASOS[paso]
  const ultimo = paso === PASOS.length - 1
  const W = Math.min(360, window.innerWidth - 24)
  let style: React.CSSProperties = { width: W, left: Math.max(12, (window.innerWidth - W) / 2), top: Math.max(12, window.innerHeight / 2 - 110) }
  if (rect) {
    const abajo = rect.bottom + 12 + 190 < window.innerHeight
    const left = Math.min(Math.max(12, rect.left + rect.width / 2 - W / 2), window.innerWidth - W - 12)
    style = { width: W, left, top: abajo ? rect.bottom + 12 : Math.max(12, rect.top - 12 - 190) }
    if (window.innerWidth >= 768 && rect.right + W + 24 < window.innerWidth && rect.height > 200) style = { width: W, left: rect.right + 12, top: Math.max(12, rect.top + 8) }
    if (window.innerWidth >= 768 && rect.left < 260 && rect.width < 260) style = { width: W, left: rect.right + 12, top: Math.max(12, rect.top - 8) }
  }
  return (
    <div className="fixed inset-0 z-[80]" aria-live="polite">
      {rect ? <div className="pointer-events-none fixed rounded-panel ring-4 ring-cupo-borde" style={{ left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12, boxShadow: '0 0 0 9999px rgba(18,38,43,.55)' }} />
        : <div className="fixed inset-0 bg-tinta/55" />}
      <div ref={card} tabIndex={-1} role="dialog" aria-label={`Recorrido, paso ${paso + 1} de ${PASOS.length}: ${p.titulo}`}
        className="fixed rounded-panel border border-linea bg-superficie p-4 shadow-flota outline-none" style={style}>
        <div className="flex items-start gap-2">
          <p className="flex-1 text-sm font-semibold text-accion">Paso {paso + 1} de {PASOS.length}</p>
          <button type="button" onClick={cerrar} aria-label="Saltar el recorrido" className="-mr-2 -mt-2 flex h-11 w-11 items-center justify-center rounded-control text-tinta-2 hover:bg-linea/70"><X className="h-5 w-5" aria-hidden /></button>
        </div>
        <h2 className="text-xl font-semibold text-tinta">{p.titulo}</h2>
        <p className="mt-1 text-base text-tinta">{p.texto}</p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <Button variant="ghost" onClick={cerrar}>Saltar</Button>
          <div className="flex gap-2">
            {paso > 0 && <Button onClick={() => setPaso(paso - 1)}>Atrás</Button>}
            <Button variant="primary" icon={ultimo ? undefined : <ArrowRight className="h-4 w-4" aria-hidden />} onClick={() => (ultimo ? cerrar() : setPaso(paso + 1))}>{ultimo ? 'Listo' : 'Siguiente'}</Button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Línea de bienvenida para quien evalúa: qué es Cupo360 y un caso guiado que parte en CIT-0052. */
export function Bienvenida() {
  const [abierta, setAbierta] = useState(() => !localStorage.getItem(BIENVENIDA))
  const { puedeOperar } = useApp()
  const [cargando, setCargando] = useState(false)
  if (!abierta) return null
  const caso = async () => {
    setCargando(true)
    try {
      const r = await api<{ items: { id: number; cita_origen_id: string }[] }>('/cupos?estado=disponible,en_oferta')
      const c = r.items.find(x => x.cita_origen_id === 'CIT-0052') || r.items[0]
      localStorage.setItem(BIENVENIDA, '1'); setAbierta(false)
      go('llamadas', c ? { cupo: c.id, guia: 1 } : {})
    } finally { setCargando(false) }
  }
  const cerrar = () => { localStorage.setItem(BIENVENIDA, '1'); setAbierta(false) }
  return (
    <section aria-label="Bienvenida" className="mb-4 flex flex-wrap items-center gap-3 rounded-panel border border-linea bg-superficie p-3 pr-2">
      <Compass className="h-5 w-5 shrink-0 text-accion" aria-hidden />
      <p className="min-w-0 flex-1 text-base text-tinta"><strong>Cupo360</strong> ayuda a que las horas médicas canceladas no se pierdan: te dice qué hacer ahora, a quién llamar y qué decirle. Es una demostración con datos ficticios.</p>
      <div className="flex flex-wrap gap-2">
        {puedeOperar && <Button variant="primary" icon={<PlayCircle className="h-5 w-5" aria-hidden />} loading={cargando} onClick={caso}>Probar un caso guiado</Button>}
        <Button onClick={() => setParams({ tour: 1 })}>Ver recorrido</Button>
        <Button variant="ghost" onClick={cerrar} aria-label="Cerrar la bienvenida"><X className="h-5 w-5" aria-hidden /></Button>
      </div>
    </section>
  )
}
