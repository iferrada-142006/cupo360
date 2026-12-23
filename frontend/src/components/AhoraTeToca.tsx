import { CalendarClock, CircleCheck, ClipboardCheck, PhoneCall } from 'lucide-react'
import { useState } from 'react'
import { ErrorState, Panel, cx } from './kit'
import { useApp, useFetch } from './ui'

type Tarea = { orden: number; tipo: 'ofrecer' | 'confirmar' | 'registrar'; texto: string; plazo: string; boton: string; ruta: string; razon: Record<string, unknown> }
const ICONO = { ofrecer: CalendarClock, confirmar: PhoneCall, registrar: ClipboardCheck }
const razonTexto = (r: Record<string, unknown>) => String(r.por_que || r.motivo || r.texto || '')

/** Franja «Ahora te toca»: máximo 3 tareas ya ordenadas y redactadas por el servidor. */
export default function AhoraTeToca() {
  const { puedeOperar, refresh } = useApp()
  const { data, error } = useFetch<{ items: Tarea[] }>('/hoy/tareas')
  const [abierta, setAbierta] = useState<number | null>(null)
  if (error && !data) return <div data-tour="ahora" className="mb-4"><ErrorState msg={error} onRetry={refresh} /></div>
  if (!data) return <div data-tour="ahora" className="mb-4 h-16 skel rounded-panel" role="status" aria-label="Cargando lo que te toca ahora" />
  const tareas = data.items.slice(0, 3)
  if (!tareas.length) {
    return (
      <p data-tour="ahora" data-vacio="1" className="mb-4 flex items-center gap-2 rounded-panel border border-linea bg-superficie px-4 py-3 text-base text-tinta">
        <CircleCheck className="h-5 w-5 shrink-0 text-accion" aria-hidden />No tienes nada pendiente ahora.
      </p>
    )
  }
  return (
    <Panel data-tour="ahora" className="mb-4 border-accion/40" aria-labelledby="ahora-titulo">
      <h2 id="ahora-titulo" className="border-b border-linea px-4 py-2.5 text-lg font-semibold text-tinta">Ahora te toca</h2>
      <ol className="divide-y divide-linea">
        {tareas.map(t => {
          const I = ICONO[t.tipo] || PhoneCall
          const razon = razonTexto(t.razon)
          const mostrarPlazo = t.plazo && !t.texto.includes(t.plazo)
          return (
            <li key={t.orden} className="px-4 py-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <I className="h-5 w-5 shrink-0 text-accion" aria-hidden />
                <div className="min-w-0 flex-1 basis-64">
                  <p className="text-base text-tinta">{t.texto}</p>
                  {mostrarPlazo && <p className="text-sm font-semibold text-tinta-2">{t.plazo}</p>}
                </div>
                <div className="flex items-center gap-2">
                  {razon && (
                    <button type="button" aria-expanded={abierta === t.orden} aria-controls={`razon-${t.orden}`} onClick={() => setAbierta(abierta === t.orden ? null : t.orden)}
                      className="inline-flex h-11 items-center rounded-control px-2 text-sm font-semibold text-accion underline underline-offset-2 hover:bg-linea/60">¿Por qué?</button>
                  )}
                  {puedeOperar ? (
                    <a href={t.ruta} className={cx('inline-flex h-11 items-center justify-center rounded-control border border-accion bg-accion px-5 text-sm font-semibold text-white hover:bg-accion-hover')}>{t.boton}</a>
                  ) : null}
                </div>
              </div>
              {razon && abierta === t.orden && <p id={`razon-${t.orden}`} className="mt-2 rounded-control bg-fondo p-3 text-sm text-tinta">{razon}</p>}
            </li>
          )
        })}
      </ol>
    </Panel>
  )
}
