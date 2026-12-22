import { useState } from 'react'
import { api, fmtDT } from '../api'
import { PageHeader, Loading, ErrorBox, Empty, EstadoBadge, useAction, useApp, useFetch } from '../components/ui'

type R = { orden: number; cita_id: string; paciente_id: string; inicio: string; estado: string; profesional_id: string; box: string; marca_riesgo: boolean; inasistencias: number; explicacion: string; recordatorio_registrado_en: string | null }

export default function Recordatorios() {
  const { puedeOperar, ahora } = useApp()
  const [horas, setHoras] = useState(72)
  const { data, error, loading } = useFetch<{ items: R[]; criterio: string }>(`/recordatorios?horas=${horas}`)
  const { busy, run } = useAction()
  const marcar = (c: string) => run(() => api('/recordatorios', { method: 'POST', body: { cita_id: c } }), 'Recordatorio simulado registrado (no se envió ningún mensaje).')
  return (
    <div>
      <PageHeader title="Recordatorios priorizados" sub="Próximas citas activas que requieren recordatorio. El orden aplica solo a recordatorios (no a la lista de espera). Los recordatorios son simulados: no se envían llamadas, SMS, WhatsApp ni correos." />
      <div className="card mb-3 flex flex-wrap items-end gap-4 p-3 text-sm">
        <div><label htmlFor="h" className="block text-xs font-medium text-slate-600">Horizonte desde {ahora && fmtDT(ahora)}</label>
          <select id="h" className="input" value={horas} onChange={e => setHoras(Number(e.target.value))}>{[24, 48, 72, 168].map(h => <option key={h} value={h}>{h} horas</option>)}</select></div>
        <p className="text-xs text-slate-600">Criterio: 1) marca R7 (≥ 2 inasistencias en 90 días) · 2) cita más próxima · 3) más inasistencias · 4) id de cita.</p>
      </div>
      <div className="card overflow-x-auto">
        {loading && !data && <Loading />}
        {error && <ErrorBox msg={error} />}
        {data && data.items.length === 0 && <Empty>No hay citas activas en el horizonte seleccionado.</Empty>}
        {data && data.items.length > 0 && (
          <table className="w-full min-w-[780px]">
            <thead><tr>{['#', 'Cita', 'Paciente', 'Inicio', 'Estado', 'Riesgo R7', 'Recordatorio'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{data.items.map(r => (
              <tr key={r.cita_id} className="hover:bg-slate-50">
                <td className="td tabular-nums">{r.orden}</td>
                <td className="td">{r.cita_id}<div className="text-xs text-slate-500">{r.profesional_id} · {r.box}</div></td>
                <td className="td font-medium">{r.paciente_id}</td>
                <td className="td tabular-nums">{fmtDT(r.inicio)}</td>
                <td className="td"><EstadoBadge estado={r.estado} /></td>
                <td className="td text-xs">{r.marca_riesgo ? <strong className="text-rose-800">▲ Con marca · {r.inasistencias}</strong> : r.inasistencias ? `${r.inasistencias} inasistencia` : '—'}<div className="text-slate-500">{r.explicacion}</div></td>
                <td className="td">{r.recordatorio_registrado_en ? <span className="text-xs text-emerald-800">✓ Registrado {fmtDT(r.recordatorio_registrado_en)}</span> : puedeOperar ? <button className="btn-teal !py-0.5 !text-xs" disabled={busy} onClick={() => marcar(r.cita_id)}>Registrar recordatorio simulado</button> : <span className="text-xs text-slate-500">Pendiente</span>}</td>
              </tr>))}</tbody>
          </table>
        )}
      </div>
    </div>
  )
}
