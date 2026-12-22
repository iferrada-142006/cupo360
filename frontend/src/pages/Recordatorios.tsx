import { useState } from 'react'
import { BellRing, CheckCircle2, ChevronDown, TriangleAlert } from 'lucide-react'
import { api } from '../api'
import { useAction, useApp, useFetch } from '../components/ui'
import { Button, EmptyState, ErrorState, Field, LoadingBlock, Panel, PageHeader, Select, StatusBadge, cx } from '../components/kit'
import { fmtLargo, plural } from '../lib/fmt'

type R = { orden: number; cita_id: string; paciente_id: string; inicio: string; estado: string; profesional_id: string; box: string; marca_riesgo: boolean; inasistencias: number; explicacion: string; recordatorio_registrado_en: string | null }
const motivo = (r: R) => (r.marca_riesgo ? `${plural(r.inasistencias, 'inasistencia', 'inasistencias')} en los últimos 90 días` : r.inasistencias ? `${plural(r.inasistencias, 'inasistencia', 'inasistencias')} reciente, bajo el umbral de riesgo` : 'Sin inasistencias recientes')

export default function Recordatorios() {
  const { puedeOperar, ahora } = useApp()
  const [horas, setHoras] = useState(72)
  const { data, error, loading } = useFetch<{ items: R[]; criterio: string }>(`/recordatorios?horas=${horas}`)
  const { busy, run } = useAction()
  const [abierto, setAbierto] = useState<string | null>(null)
  const marcar = (c: string) => run(() => api('/recordatorios', { method: 'POST', body: { cita_id: c } }), 'Recordatorio registrado. Es simulado: no se envió ningún mensaje.')
  const riesgo = data?.items.filter(r => r.marca_riesgo) ?? []
  const resto = data?.items.filter(r => !r.marca_riesgo) ?? []
  const fila = (r: R) => (
    <li key={r.cita_id} className="border-b border-linea last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
        <span className="nums flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-fondo text-sm font-semibold" title="Orden de prioridad">{r.orden}</span>
        <div className="min-w-[9rem]"><strong className="nums text-base">{r.paciente_id}</strong><div className="nums text-sm text-tinta-2">{fmtLargo(r.inicio)}</div></div>
        <div className="min-w-0 flex-1 basis-56">
          <p className={cx('flex items-center gap-1.5 text-sm', r.marca_riesgo && 'font-semibold text-est-riesgo-fg')}>{r.marca_riesgo && <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />}{motivo(r)}</p>
          <p className="text-xs text-tinta-2">{r.cita_id} · {r.profesional_id}, box {r.box}</p>
        </div>
        <StatusBadge estado={r.estado} />
        <div className="ml-auto flex items-center gap-2">
          <button type="button" aria-expanded={abierto === r.cita_id} onClick={() => setAbierto(abierto === r.cita_id ? null : r.cita_id)} className="flex min-h-9 items-center gap-1 text-sm font-semibold text-accion"><ChevronDown className={cx('h-4 w-4 transition-transform', abierto === r.cita_id && 'rotate-180')} aria-hidden />Detalle</button>
          {r.recordatorio_registrado_en
            ? <span className="flex items-center gap-1 text-sm font-semibold text-est-atendida-fg"><CheckCircle2 className="h-4 w-4" aria-hidden />Registrado {fmtLargo(r.recordatorio_registrado_en)}</span>
            : puedeOperar ? <Button size="sm" variant="primary" disabled={busy} onClick={() => marcar(r.cita_id)}>Registrar recordatorio</Button> : <span className="text-sm text-tinta-2">Pendiente</span>}
        </div>
      </div>
      {abierto === r.cita_id && <p className="animate-fade-in border-t border-linea bg-fondo px-4 py-2 text-sm">{r.explicacion}</p>}
    </li>
  )
  return (
    <div>
      <PageHeader sub="A quién recordar primero y por qué. Es un recordatorio simulado: no se envía ninguna llamada ni mensaje, y este orden no afecta a la lista de espera." />
      <Panel className="mb-3 flex flex-wrap items-end gap-4 p-3">
        <Field label={`Próximas citas desde ${ahora ? fmtLargo(ahora) : '…'}`} htmlFor="h" className="w-44"><Select id="h" value={horas} onChange={e => setHoras(Number(e.target.value))}>{[24, 48, 72, 168].map(h => <option key={h} value={h}>{h === 168 ? '7 días' : `${h} horas`}</option>)}</Select></Field>
        <p className="min-w-0 flex-1 basis-72 pb-1 text-xs text-tinta-2">Orden: primero quienes tienen riesgo de inasistencia, luego la cita más próxima, luego más inasistencias recientes.</p>
      </Panel>
      {loading && !data && <Panel><LoadingBlock what="recordatorios" /></Panel>}
      {error && <Panel><ErrorState msg={error} /></Panel>}
      {data && data.items.length === 0 && <Panel><EmptyState icon={<BellRing className="h-6 w-6" aria-hidden />} title="No hay citas activas en este plazo">Pruebe con un plazo más largo.</EmptyState></Panel>}
      {data && data.items.length > 0 && (
        <div className="space-y-4">
          <Panel aria-labelledby="h-r"><h2 id="h-r" className="flex items-center gap-2 border-b border-linea px-4 py-3 text-xl font-semibold"><TriangleAlert className="h-5 w-5 text-est-riesgo-fg" aria-hidden />Con riesgo de inasistencia <span className="nums rounded-full bg-est-riesgo-bg px-2 text-sm text-est-riesgo-fg">{riesgo.length}</span></h2>
            {riesgo.length ? <ul>{riesgo.map(fila)}</ul> : <p className="p-4 text-sm text-tinta-2">Nadie con riesgo en este plazo.</p>}</Panel>
          <Panel aria-labelledby="h-o"><h2 id="h-o" className="flex items-center gap-2 border-b border-linea px-4 py-3 text-xl font-semibold">Resto de las citas <span className="nums rounded-full bg-linea px-2 text-sm">{resto.length}</span></h2>
            {resto.length ? <ul>{resto.map(fila)}</ul> : <p className="p-4 text-sm text-tinta-2">No hay más citas en este plazo.</p>}</Panel>
        </div>
      )}
    </div>
  )
}
