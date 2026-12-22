import { useEffect, useMemo, useState } from 'react'
import { api, fmtD, fmtDT } from '../api'
import { go } from '../App'
import { Empty, ErrorBox, EstadoBadge, Loading, Modal, PageHeader, RiesgoBadge, useAction, useApp, useDebounced, useFetch } from '../components/ui'

type Cita = {
  id: string; inicio: string; fin: string; duracion_min: number; profesional_id: string; box: string; paciente_id: string
  especialidad_codigo: string; especialidad_oficial: string; especialidad_dataset: string; estado: string; origen: string
  cita_original_id: string | null; oferta_id: number | null; cancelada_en: string | null
  riesgo: { marca: boolean; inasistencias: number; fechas: string[]; explicacion: string }
  acciones: { estado: string; etiqueta: string }[]
  cupo?: { id: number; estado: string; cita_reemplazo_id: string | null } | null; elegibilidad_cupo?: string
}
type Detalle = Cita & { eventos: { estado_anterior: string | null; estado_nuevo: string; ocurrido_en: string; actor: string; nota: string | null }[]; reemplazos: string[]; si_cancela_ahora?: { libera_cupo: boolean; motivo: string } }
const ESTADOS = ['agendada', 'confirmada', 'llego', 'atendida', 'cancelada', 'no_asistio']

export default function Agenda({ params }: { params: URLSearchParams }) {
  const { ahora, puedeOperar } = useApp()
  const [fecha, setFecha] = useState(params.get('fecha') || '')
  const [esp, setEsp] = useState('')
  const [estados, setEstados] = useState<string[]>([])
  const [q, setQ] = useState(params.get('q') || '')
  const [vista, setVista] = useState<'grupos' | 'tabla'>('grupos')
  const [detalle, setDetalle] = useState<string | null>(null)
  const [confirmar, setConfirmar] = useState<{ cita: Cita; accion: string } | null>(null)
  const [banner, setBanner] = useState<{ cupo: number; cita: string } | null>(null)
  const dq = useDebounced(q)
  useEffect(() => { if (!fecha && ahora) setFecha(ahora.slice(0, 10)) }, [ahora, fecha])
  const cat = useFetch<{ especialidades: { codigo: string; nombre_oficial: string; nombre_dataset: string }[] }>('/catalogos')
  const qs = `/agenda?fecha=${fecha}${esp ? `&especialidad=${esp}` : ''}${estados.length ? `&estado=${estados.join(',')}` : ''}${dq ? `&q=${encodeURIComponent(dq)}` : ''}`
  const { data, error, loading } = useFetch<{ items: Cita[]; total: number }>(fecha ? qs : null)

  const grupos = useMemo(() => {
    const m = new Map<string, Cita[]>()
    data?.items.forEach(c => { const k = `${c.profesional_id} · Box ${c.box}`; m.set(k, [...(m.get(k) || []), c]) })
    return [...m.entries()]
  }, [data])
  const esAhora = ahora.slice(0, 10)

  return (
    <div>
      <PageHeader title="Agenda ambulatoria" sub="Citas por profesional y box. Las acciones visibles dependen del estado actual de la cita (regla R1) y de la hora de simulación." />
      {banner && (
        <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-teal2-600 bg-teal2-50 p-3 text-sm">
          <span>La cancelación de <strong>{banner.cita}</strong> liberó el cupo <strong>#{banner.cupo}</strong>. Puede iniciar su recuperación.</span>
          <span className="flex gap-2"><button className="btn-teal" onClick={() => go('recuperacion', { cupo: banner.cupo })}>Ir a recuperar el cupo</button><button className="btn-ghost" onClick={() => setBanner(null)}>Cerrar</button></span>
        </div>
      )}
      <div className="card mb-3 flex flex-wrap items-end gap-3 p-3">
        <div>
          <label htmlFor="fecha" className="block text-xs font-medium text-slate-600">Fecha de la agenda</label>
          <input id="fecha" type="date" className="input" value={fecha} onChange={e => setFecha(e.target.value)} />
          <div className="mt-1 flex gap-1 text-xs">
            {['2026-12-16', '2026-12-17', '2026-12-18'].map(d => <button key={d} className={`rounded border px-1.5 py-0.5 ${fecha === d ? 'border-petrol-700 bg-petrol-100' : 'border-slate-300 bg-white'}`} onClick={() => setFecha(d)}>{fmtD(d).slice(0, 5)}</button>)}
          </div>
        </div>
        <div>
          <label htmlFor="esp" className="block text-xs font-medium text-slate-600">Especialidad</label>
          <select id="esp" className="input" value={esp} onChange={e => setEsp(e.target.value)}>
            <option value="">Todas</option>
            {cat.data?.especialidades.map(e => <option key={e.codigo} value={e.codigo}>{e.nombre_oficial} (N231: {e.codigo})</option>)}
          </select>
        </div>
        <fieldset>
          <legend className="text-xs font-medium text-slate-600">Estados</legend>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5">
            {ESTADOS.map(e => <label key={e} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={estados.includes(e)} onChange={() => setEstados(s => s.includes(e) ? s.filter(x => x !== e) : [...s, e])} />{e.replace('_', ' ')}</label>)}
          </div>
        </fieldset>
        <div>
          <label htmlFor="q" className="block text-xs font-medium text-slate-600">Buscar cita o paciente</label>
          <input id="q" className="input w-40" placeholder="CIT-0068 / PAC-052" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <div className="ml-auto text-xs">
          <div className="mb-1 font-medium text-slate-600">Vista</div>
          <div className="inline-flex overflow-hidden rounded-md border border-slate-300">
            {(['grupos', 'tabla'] as const).map(v => <button key={v} aria-pressed={vista === v} className={`px-2 py-1 ${vista === v ? 'bg-petrol-900 text-white' : 'bg-white'}`} onClick={() => setVista(v)}>{v === 'grupos' ? 'Por profesional' : 'Tabla'}</button>)}
          </div>
        </div>
      </div>
      <p className="mb-2 text-xs text-slate-500">Mostrando agenda del <strong>{fecha ? fmtD(fecha) : '…'}</strong> · {data?.total ?? 0} cita(s). Hora de simulación: {ahora ? fmtDT(ahora) : '…'}{fecha && fecha < esAhora ? ' · día ya transcurrido' : ''}.</p>

      <div className="card overflow-x-auto">
        {loading && !data && <Loading what="agenda" />}
        {error && <ErrorBox msg={error} />}
        {data && data.items.length === 0 && <Empty>No hay citas para los filtros seleccionados.</Empty>}
        {data && data.items.length > 0 && (
          <table className="w-full min-w-[860px]">
            <caption className="sr-only">Citas del día</caption>
            <thead><tr>{['Hora', 'Dur.', ...(vista === 'tabla' ? ['Profesional / Box'] : []), 'Especialidad', 'Paciente', 'Estado', 'Riesgo', 'Acciones'].map(h => <th key={h} className="th" scope="col">{h}</th>)}</tr></thead>
            {vista === 'grupos' ? grupos.map(([g, rows]) => (
              <tbody key={g}>
                <tr><th colSpan={7} className="bg-petrol-100 px-3 py-1.5 text-left text-xs font-semibold text-petrol-900">{g} — {rows[0].especialidad_oficial}</th></tr>
                {rows.map(c => <Fila key={c.id} c={c} grupo onDetalle={setDetalle} onAccion={(a) => setConfirmar({ cita: c, accion: a })} puedeOperar={puedeOperar} />)}
              </tbody>
            )) : <tbody>{data.items.map(c => <Fila key={c.id} c={c} onDetalle={setDetalle} onAccion={(a) => setConfirmar({ cita: c, accion: a })} puedeOperar={puedeOperar} />)}</tbody>}
          </table>
        )}
      </div>
      {detalle && <DetalleCita id={detalle} onClose={() => setDetalle(null)} />}
      {confirmar && <ConfirmarAccion {...confirmar} onClose={() => setConfirmar(null)} onCupo={(cupo, cita) => setBanner({ cupo, cita })} />}
    </div>
  )
}

function Fila({ c, grupo, onDetalle, onAccion, puedeOperar }: { c: Cita; grupo?: boolean; onDetalle: (id: string) => void; onAccion: (a: string) => void; puedeOperar: boolean }) {
  return (
    <tr className="hover:bg-slate-50">
      <td className="td tabular-nums"><strong>{c.inicio.slice(11, 16)}</strong></td>
      <td className="td tabular-nums">{c.duracion_min} min</td>
      {!grupo && <td className="td">{c.profesional_id} · {c.box}</td>}
      <td className="td" title={`Dataset: ${c.especialidad_dataset}`}>{c.especialidad_oficial}<span className="ml-1 text-xs text-slate-400">N231·{c.especialidad_codigo}</span></td>
      <td className="td"><strong>{c.paciente_id}</strong>
        <div className="text-xs text-slate-500"><button className="underline decoration-dotted" onClick={() => onDetalle(c.id)}>{c.id}</button>{c.origen === 'reemplazo' && <span className="ml-1 rounded bg-teal2-100 px-1 text-teal2-700">reemplazo de {c.cita_original_id}</span>}</div>
      </td>
      <td className="td"><EstadoBadge estado={c.estado} />
        {c.estado === 'cancelada' && <div className="mt-0.5 text-[11px] text-slate-500">{c.cupo ? `cupo #${c.cupo.id}: ${c.cupo.estado.replace('_', ' ')}` : c.elegibilidad_cupo}</div>}</td>
      <td className="td"><RiesgoBadge riesgo={c.riesgo} /></td>
      <td className="td">
        <div className="flex flex-wrap gap-1">
          {puedeOperar && c.acciones.map(a => <button key={a.estado} className={a.estado === 'cancelada' || a.estado === 'no_asistio' ? 'btn-danger !py-0.5 !text-xs' : 'btn-teal !py-0.5 !text-xs'} onClick={() => onAccion(a.estado)}>{a.etiqueta}</button>)}
          {c.cupo && c.cupo.estado !== 'recuperado' && puedeOperar && <button className="btn-ghost !py-0.5 !text-xs" onClick={() => go('recuperacion', { cupo: c.cupo!.id })}>Ver cupo</button>}
          {c.cupo?.cita_reemplazo_id && <button className="btn-ghost !py-0.5 !text-xs" onClick={() => onDetalle(c.cupo!.cita_reemplazo_id!)}>Ver reemplazo</button>}
        </div>
      </td>
    </tr>
  )
}

function ConfirmarAccion({ cita, accion, onClose, onCupo }: { cita: Cita; accion: string; onClose: () => void; onCupo: (cupo: number, cita: string) => void }) {
  const { data } = useFetch<Detalle>(`/citas/${cita.id}`)
  const { busy, run } = useAction()
  const [nota, setNota] = useState('')
  const titulo = cita.acciones.find(a => a.estado === accion)?.etiqueta || accion
  const aviso = accion === 'cancelada' ? data?.si_cancela_ahora : null
  const ok = async () => {
    const r = await run(() => api<{ libera_cupo: boolean; cupo_id: number | null; motivo?: string }>(`/citas/${cita.id}/transicion`, { method: 'POST', body: { estado: accion, nota: nota || null } }),
      r => accion === 'cancelada' ? (r.libera_cupo ? `Cita cancelada: se liberó el cupo #${r.cupo_id}.` : 'Cita cancelada: NO libera cupo (menos de 60 min de anticipación).') : `${titulo}: registrado.`)
    if (r) { if (r.cupo_id) onCupo(r.cupo_id, cita.id); onClose() }
  }
  return (
    <Modal title={`${titulo} — ${cita.id}`} onClose={onClose}>
      <p className="text-sm text-slate-700">{cita.paciente_id} · {fmtDT(cita.inicio)} · {cita.especialidad_oficial} · {cita.profesional_id}/{cita.box}</p>
      <p className="mt-1 text-sm">Estado: <EstadoBadge estado={cita.estado} /> → <EstadoBadge estado={accion} /></p>
      {accion === 'cancelada' && (
        <div className={`mt-3 rounded-md border p-2 text-sm ${aviso ? (aviso.libera_cupo ? 'border-teal2-600 bg-teal2-50' : 'border-amber-400 bg-amber-50') : 'border-slate-200'}`}>
          {aviso ? <><strong>{aviso.libera_cupo ? '✓ Libera cupo (R2). ' : '⚠ No libera cupo (R2). '}</strong>{aviso.motivo}</> : 'Calculando si libera cupo…'}
        </div>
      )}
      {accion === 'no_asistio' && <p className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-2 text-sm">Una inasistencia <strong>no libera cupo</strong> y cuenta para la marca de riesgo R7.</p>}
      <label htmlFor="nota" className="mt-3 block text-xs font-medium text-slate-600">Nota (opcional)</label>
      <input id="nota" maxLength={300} className="input w-full" value={nota} onChange={e => setNota(e.target.value)} />
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>Volver</button>
        <button className={accion === 'cancelada' || accion === 'no_asistio' ? 'btn-danger' : 'btn-teal'} disabled={busy} onClick={ok}>{busy ? 'Registrando…' : `Confirmar: ${titulo.toLowerCase()}`}</button>
      </div>
    </Modal>
  )
}

function DetalleCita({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error } = useFetch<Detalle>(`/citas/${id}`)
  return (
    <Modal title={`Cita ${id}`} onClose={onClose}>
      {error && <ErrorBox msg={error} />}
      {!data ? <Loading /> : (
        <div className="max-h-[60vh] space-y-2 overflow-y-auto text-sm">
          <p>{data.paciente_id} · {fmtDT(data.inicio)} ({data.duracion_min} min) · {data.especialidad_oficial}</p>
          <p>Estado: <EstadoBadge estado={data.estado} /> {data.origen === 'reemplazo' && <>· reemplazo de <strong>{data.cita_original_id}</strong> (oferta #{data.oferta_id})</>}</p>
          {data.reemplazos.length > 0 && <p>Cita(s) de reemplazo: <strong>{data.reemplazos.join(', ')}</strong> — esta cita original permanece cancelada.</p>}
          {data.estado === 'cancelada' && <p className="text-slate-600">{data.cancelada_en ? `Cancelada el ${fmtDT(data.cancelada_en)}.` : 'Cancelación histórica sin hora registrada: elegibilidad de cupo indeterminada.'}</p>}
          <p className="rounded bg-slate-50 p-2"><strong>Riesgo R7:</strong> {data.riesgo.explicacion}</p>
          <h3 className="font-semibold">Bitácora de estados</h3>
          <ol className="space-y-1">{data.eventos.map((e, i) => <li key={i} className="border-l-2 border-petrol-700 pl-2 text-xs"><strong>{e.estado_anterior ?? '—'} → {e.estado_nuevo}</strong> · {fmtDT(e.ocurrido_en)} · {e.actor}{e.nota && <div className="text-slate-500">{e.nota}</div>}</li>)}</ol>
        </div>
      )}
      <div className="mt-3 flex justify-end"><button className="btn-ghost" onClick={onClose}>Cerrar</button></div>
    </Modal>
  )
}
