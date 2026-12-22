import { useState } from 'react'
import { fmtD, fmtDT } from '../api'
import { go } from '../App'
import { PageHeader, Loading, ErrorBox, Empty, EstadoBadge, useDebounced, useFetch } from '../components/ui'

type O = { id: number; cupo_id: number; paciente_id: string; estado: string; respuesta: string | null; generada_en: string; respondida_en: string | null; actor: string; prioridad: string; fecha_ingreso: string; posicion_cola: number; cupo_inicio: string; cita_origen_id: string; estado_cupo: string }
type E = { id: number; cupo_id: number; tipo: string; detalle: string; ocurrido_en: string; actor: string }

export default function Historial() {
  const [pac, setPac] = useState('')
  const [estado, setEstado] = useState('')
  const dp = useDebounced(pac)
  const { data, error, loading } = useFetch<{ items: O[] }>(`/ofertas?${dp ? `paciente_id=${encodeURIComponent(dp)}&` : ''}${estado ? `estado=${estado}` : ''}`)
  const ev = useFetch<{ items: E[] }>('/eventos?limit=60')
  return (
    <div>
      <PageHeader title="Historial de ofertas" sub="Registro de todas las ofertas y de la bitácora de eventos. La aplicación no permite modificar ni borrar ofertas o eventos; solo agregar." />
      <div className="card mb-3 flex flex-wrap items-end gap-3 p-3">
        <div><label htmlFor="p" className="block text-xs font-medium text-slate-600">Paciente</label><input id="p" className="input w-32" placeholder="PAC-022" value={pac} onChange={e => setPac(e.target.value)} /></div>
        <div><label htmlFor="e" className="block text-xs font-medium text-slate-600">Estado de la oferta</label>
          <select id="e" className="input" value={estado} onChange={e => setEstado(e.target.value)}><option value="">Todos</option>{['pendiente', 'aceptada', 'rechazada', 'no_contesta', 'expirada', 'invalidada'].map(x => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</select></div>
      </div>
      <div className="card mb-4 overflow-x-auto">
        {loading && !data && <Loading />}
        {error && <ErrorBox msg={error} />}
        {data && data.items.length === 0 && <Empty>Aún no hay ofertas. Cancele una cita con anticipación y use «Recuperación de cupos».</Empty>}
        {data && data.items.length > 0 && (
          <table className="w-full min-w-[900px]">
            <thead><tr>{['Oferta', 'Cupo', 'Paciente', 'Prioridad / ingreso', 'Pos.', 'Generada', 'Estado', 'Respuesta', ''].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{data.items.map(o => (
              <tr key={o.id} className="hover:bg-slate-50">
                <td className="td tabular-nums">#{o.id}</td>
                <td className="td">#{o.cupo_id}<div className="text-xs text-slate-500">{fmtDT(o.cupo_inicio)} · {o.cita_origen_id}</div></td>
                <td className="td font-medium">{o.paciente_id}</td>
                <td className="td text-xs">{o.prioridad} · {fmtD(o.fecha_ingreso)}</td>
                <td className="td tabular-nums">{o.posicion_cola}</td>
                <td className="td text-xs">{fmtDT(o.generada_en)}<div className="text-slate-500">{o.actor}</div></td>
                <td className="td"><EstadoBadge estado={o.estado} /></td>
                <td className="td text-xs">{o.respuesta ? `${o.respuesta} · ${o.respondida_en && fmtDT(o.respondida_en)}` : '—'}</td>
                <td className="td"><button className="btn-ghost !py-0.5 !text-xs" onClick={() => go('recuperacion', { cupo: o.cupo_id })}>Ver cupo</button></td>
              </tr>))}</tbody>
          </table>
        )}
      </div>
      <div className="card p-3">
        <h2 className="mb-2 font-semibold text-petrol-900">Bitácora de eventos (últimos 60, más recientes primero)</h2>
        {ev.data && ev.data.items.length === 0 && <p className="text-sm text-slate-500">Sin eventos.</p>}
        <ol className="space-y-1">{ev.data?.items.map(e => <li key={e.id} className="border-l-2 border-petrol-700 pl-2 text-xs"><strong>{e.tipo.replace(/_/g, ' ')}</strong> · cupo #{e.cupo_id} · {fmtDT(e.ocurrido_en)} · {e.actor}<div className="text-slate-600">{e.detalle}</div></li>)}</ol>
      </div>
    </div>
  )
}
