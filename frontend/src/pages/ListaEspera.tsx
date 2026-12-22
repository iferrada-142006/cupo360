import { useState } from 'react'
import { PageHeader, Loading, ErrorBox, Empty, EstadoBadge, useDebounced, useFetch } from '../components/ui'

type Item = { id: number; paciente_id: string; especialidad_codigo: string; nombre_oficial: string; nombre_dataset: string; centro_id: string; prioridad: string; fecha_ingreso_fmt: string; antiguedad_dias: number; estado: string; posicion_cola: number | null; cita_asignada_id: string | null }

export default function ListaEspera() {
  const [f, setF] = useState({ centro: '', especialidad: '', prioridad: '', estado: '', q: '', orden: 'cola' })
  const dq = useDebounced(f.q)
  const qs = new URLSearchParams(Object.entries({ ...f, q: dq }).filter(([, v]) => v)).toString()
  const cat = useFetch<{ especialidades: { codigo: string; nombre_oficial: string }[]; centros: { id: string }[] }>('/catalogos')
  const { data, error, loading } = useFetch<{ items: Item[]; total: number; nota_orden: string }>(`/lista-espera?${qs}`)
  const set = (k: string) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value }))
  return (
    <div>
      <PageHeader title="Lista de espera" sub="Orden GENERAL de espera por centro y especialidad. No es el orden de candidatos de un cupo concreto, que además excluye por conflicto horario y ofertas previas (ver Recuperación de cupos)." />
      <div className="card mb-3 flex flex-wrap items-end gap-3 p-3">
        {([['centro', 'Centro', cat.data?.centros.map(c => [c.id, c.id])], ['especialidad', 'Especialidad (N231)', cat.data?.especialidades.map(e => [e.codigo, `${e.nombre_oficial} (${e.codigo})`])], ['prioridad', 'Prioridad', ['Alta', 'Media', 'Baja'].map(x => [x, x])], ['estado', 'Estado', [['vigente', 'vigente'], ['asignada', 'asignada']]]] as [string, string, string[][] | undefined][]).map(([k, l, opts]) => (
          <div key={k}><label htmlFor={k} className="block text-xs font-medium text-slate-600">{l}</label>
            <select id={k} className="input" value={(f as any)[k]} onChange={set(k)}><option value="">Todos</option>{opts?.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
        ))}
        <div><label htmlFor="q" className="block text-xs font-medium text-slate-600">Paciente</label><input id="q" className="input w-32" placeholder="PAC-022" value={f.q} onChange={set('q')} /></div>
        <div><label htmlFor="orden" className="block text-xs font-medium text-slate-600">Ordenar por</label>
          <select id="orden" className="input" value={f.orden} onChange={set('orden')}><option value="cola">Orden de espera (R3)</option><option value="antiguedad">Antigüedad</option><option value="paciente">Paciente</option></select></div>
      </div>
      <div className="card overflow-x-auto">
        {loading && !data && <Loading what="lista de espera" />}
        {error && <ErrorBox msg={error} />}
        {data && data.items.length === 0 && <Empty>No hay personas en espera con estos filtros.</Empty>}
        {data && data.items.length > 0 && (
          <table className="w-full min-w-[800px]">
            <caption className="px-3 py-2 text-left text-xs text-slate-500">{data.total} entrada(s). Orden: prioridad Alta → Media → Baja; dentro de cada prioridad, ingreso más antiguo; empate: id de entrada.</caption>
            <thead><tr>{['Pos.', 'Paciente', 'Especialidad', 'Centro', 'Prioridad', 'Ingreso', 'Antigüedad', 'Estado'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{data.items.map(i => (
              <tr key={i.id} className="hover:bg-slate-50">
                <td className="td tabular-nums">{i.posicion_cola ?? '—'}</td>
                <td className="td font-medium">{i.paciente_id}</td>
                <td className="td">{i.nombre_oficial} <span className="text-xs text-slate-400">N231·{i.especialidad_codigo}</span>{i.nombre_dataset !== i.nombre_oficial && <div className="text-[11px] text-slate-500">dataset: «{i.nombre_dataset}»</div>}</td>
                <td className="td">{i.centro_id}</td>
                <td className="td"><strong className={i.prioridad === 'Alta' ? 'text-rose-800' : ''}>{i.prioridad === 'Alta' ? '▲ ' : i.prioridad === 'Baja' ? '▽ ' : '● '}{i.prioridad}</strong></td>
                <td className="td tabular-nums">{i.fecha_ingreso_fmt}</td>
                <td className="td tabular-nums">{i.antiguedad_dias} d</td>
                <td className="td"><EstadoBadge estado={i.estado} />{i.cita_asignada_id && <div className="text-[11px] text-slate-500">cita {i.cita_asignada_id}</div>}</td>
              </tr>))}</tbody>
          </table>
        )}
      </div>
    </div>
  )
}
