import { useEffect, useState } from 'react'
import { api, fmtDT } from '../api'
import { go } from '../App'
import { Empty, ErrorBox, EstadoBadge, Loading, PageHeader, useAction, useApp, useFetch } from '../components/ui'

type Cupo = { id: number; cita_origen_id: string; especialidad_oficial: string; especialidad_codigo: string; profesional_id: string; box: string; centro_id: string; inicio: string; fin: string; liberado_en: string; minutos_disponibles: number; estado: string; cita_reemplazo_id: string | null; n_ofertas: number; oferta_pendiente: { id: number; paciente_id: string } | null }
type Cand = { id: number; paciente_id: string; centro_id: string; prioridad: string; fecha_ingreso_fmt: string; estado: string; elegible: boolean; motivo: string; motivo_codigo: string; posicion_cola: number | null; posicion_candidatos: number | null }
type Oferta = { id: number; paciente_id: string; estado: string; respuesta: string | null; generada_en: string; respondida_en: string | null; actor: string; prioridad: string; fecha_ingreso: string; posicion_cola: number; explicacion: string }
type Detalle = Cupo & { ofertas: Oferta[]; candidatos: Cand[]; eventos: { tipo: string; detalle: string; ocurrido_en: string; actor: string }[]; nota_orden: string }

const dur = (m: number) => (m >= 1440 ? `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h` : m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`)

export default function Recuperacion({ params }: { params: URLSearchParams }) {
  const { puedeOperar } = useApp()
  const [sel, setSel] = useState<number | null>(params.get('cupo') ? Number(params.get('cupo')) : null)
  const [filtro, setFiltro] = useState('disponible,en_oferta,sin_candidatos')
  const { data, error, loading } = useFetch<{ items: Cupo[] }>(`/cupos${filtro ? `?estado=${filtro}` : ''}`)
  useEffect(() => { const c = params.get('cupo'); if (c) setSel(Number(c)) }, [params])
  return (
    <div>
      <PageHeader title="Recuperación de cupos" sub="Cupos liberados por cancelaciones con al menos 60 minutos de anticipación. Seleccione un cupo para ver el candidato recomendado y registrar la respuesta del paciente." />
      <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
        <section aria-label="Cupos" className="card self-start">
          <div className="flex items-center justify-between border-b border-slate-200 p-2">
            <label htmlFor="f" className="sr-only">Filtrar cupos</label>
            <select id="f" className="input w-full" value={filtro} onChange={e => setFiltro(e.target.value)}>
              <option value="disponible,en_oferta,sin_candidatos">Pendientes de recuperación</option>
              <option value="recuperado">Recuperados</option>
              <option value="expirado">Expirados</option>
              <option value="">Todos</option>
            </select>
          </div>
          {loading && !data && <Loading what="cupos" />}
          {error && <ErrorBox msg={error} />}
          {data && data.items.length === 0 && <Empty>No hay cupos en este filtro. Los cupos aparecen al cancelar una cita con ≥ 60 min de anticipación (p. ej. CIT-0068 el 17-12 a las 10:00).</Empty>}
          <ul>
            {data?.items.map(c => (
              <li key={c.id}>
                <button onClick={() => { setSel(c.id); go('recuperacion', { cupo: c.id }) }} aria-current={sel === c.id}
                  className={`w-full border-b border-slate-100 p-3 text-left text-sm hover:bg-slate-50 ${sel === c.id ? 'bg-teal2-50' : ''}`}>
                  <div className="flex items-center justify-between"><strong>Cupo #{c.id}</strong><EstadoBadge estado={c.estado} /></div>
                  <div>{fmtDT(c.inicio)} · {c.especialidad_oficial}</div>
                  <div className="text-xs text-slate-500">{c.profesional_id} · Box {c.box} · {c.centro_id} · origen {c.cita_origen_id}</div>
                  <div className="text-xs text-slate-500">{c.estado === 'expirado' ? 'Ya comenzó' : c.estado === 'recuperado' ? `Reemplazo ${c.cita_reemplazo_id}` : `Disponible por ${dur(c.minutos_disponibles)}`}{c.oferta_pendiente && ` · oferta pendiente: ${c.oferta_pendiente.paciente_id}`}</div>
                </button>
              </li>
            ))}
          </ul>
        </section>
        {sel ? <DetalleCupo id={sel} puedeOperar={puedeOperar} /> : <div className="card"><Empty>Seleccione un cupo de la lista.</Empty></div>}
      </div>
    </div>
  )
}

function DetalleCupo({ id, puedeOperar }: { id: number; puedeOperar: boolean }) {
  const { data, error } = useFetch<Detalle>(`/cupos/${id}`)
  const { busy, run } = useAction()
  const [ver, setVer] = useState<'elegibles' | 'todos'>('elegibles')
  const [resultado, setResultado] = useState<string>('')
  if (error) return <ErrorBox msg={error} />
  if (!data) return <Loading what="cupo" />
  const pend = data.ofertas.find(o => o.estado === 'pendiente')
  const iniciar = () => run(() => api(`/cupos/${id}/recuperacion`, { method: 'POST' }), (r: any) => r.oferta_id ? `Oferta #${r.oferta_id} generada.` : 'No hay candidatos elegibles.')
  const responder = async (resp: 'acepta' | 'rechaza' | 'no_contesta') => {
    const r: any = await run(() => api(`/ofertas/${pend!.id}/respuesta`, { method: 'POST', body: { respuesta: resp } }), (r: any) =>
      resp === 'acepta' ? `Aceptada: se creó la cita ${r.cita_nueva_id}. La cita ${r.cita_original_id} permanece cancelada.` :
      r.siguiente_oferta_id ? `Respuesta registrada. Nueva oferta pendiente para ${r.siguiente_paciente}.` : 'Respuesta registrada. No quedan candidatos elegibles.')
    if (r) setResultado(resp === 'acepta' ? `✓ Cupo recuperado. Nueva cita ${r.cita_nueva_id} (confirmada) vinculada a ${r.cita_original_id} y a la oferta #${r.oferta_id}.` : resp === 'rechaza' ? '✕ Rechazo registrado; la oferta se conserva.' : '… «No contestó» registrado; la oferta se conserva.')
  }
  const lista = ver === 'elegibles' ? data.candidatos.filter(c => c.elegible) : data.candidatos
  const fechaAg = data.inicio.slice(0, 10)
  return (
    <section aria-label={`Detalle del cupo ${id}`} className="space-y-4">
      <div className="card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-petrol-900">Cupo #{data.id} — {data.especialidad_oficial}</h2>
            <p className="text-sm text-slate-600">{fmtDT(data.inicio)}–{data.fin.slice(11, 16)} · {data.profesional_id} · Box {data.box} · {data.centro_id} · liberado el {fmtDT(data.liberado_en)} por {data.cita_origen_id}</p>
            <p className="text-sm text-slate-600">{data.estado === 'expirado' ? 'El cupo ya comenzó (expirado).' : data.estado === 'recuperado' ? '' : `Tiempo disponible: ${dur(data.minutos_disponibles)}`}</p>
          </div>
          <EstadoBadge estado={data.estado} />
        </div>
        {resultado && <p role="status" className="mt-3 rounded-md border border-emerald-300 bg-emerald-50 p-2 text-sm">{resultado}</p>}
        {data.estado === 'recuperado' && (
          <div className="mt-3 flex flex-wrap gap-2 rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm">
            <span>Recuperado con la cita <strong>{data.cita_reemplazo_id}</strong>; la cita original <strong>{data.cita_origen_id}</strong> permanece cancelada.</span>
            <button className="btn-ghost !py-0.5" onClick={() => go('agenda', { fecha: fechaAg, q: data.cita_reemplazo_id || '' })}>Ver reemplazo en agenda</button>
            <button className="btn-ghost !py-0.5" onClick={() => go('agenda', { fecha: fechaAg, q: data.cita_origen_id })}>Ver original cancelada</button>
          </div>
        )}
        {data.estado === 'expirado' && <p className="mt-3 rounded-md border border-slate-300 bg-slate-50 p-2 text-sm">El cupo expiró sin ser recuperado; no se inventa respuesta del paciente. Ver bitácora más abajo.</p>}

        {pend && (
          <div className="mt-3 rounded-md border border-sky-300 bg-sky-50 p-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-sky-800">Oferta pendiente #{pend.id} · candidato recomendado</div>
            <p className="mt-1 text-sm"><strong>{pend.paciente_id}</strong> — {pend.explicacion}</p>
            <p className="mt-1 text-xs text-slate-600">Generada {fmtDT(pend.generada_en)} por {pend.actor}. Posición {pend.posicion_cola} del orden general de espera.</p>
            {puedeOperar ? (
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Respuesta del paciente">
                <button className="btn-teal" disabled={busy} onClick={() => responder('acepta')}>✓ Aceptó</button>
                <button className="btn-danger" disabled={busy} onClick={() => responder('rechaza')}>✕ Rechazó</button>
                <button className="btn-ghost" disabled={busy} onClick={() => responder('no_contesta')}>… No contestó</button>
              </div>
            ) : <p className="mt-2 text-xs text-slate-600">Perfil de solo lectura.</p>}
          </div>
        )}
        {!pend && (data.estado === 'disponible' || data.estado === 'sin_candidatos') && (
          <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
            {data.estado === 'sin_candidatos' ? <p className="mb-2">No quedan candidatos elegibles. Puede reintentar si ingresan nuevas personas a la lista de espera.</p> : <p className="mb-2">Aún no se inicia la recuperación: se seleccionará al primer candidato elegible.</p>}
            {puedeOperar && <button className="btn-primary" disabled={busy} onClick={iniciar}>{busy ? 'Procesando…' : data.estado === 'sin_candidatos' ? 'Reintentar recuperación' : 'Iniciar recuperación'}</button>}
          </div>
        )}
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
          <div>
            <h3 className="font-semibold text-petrol-900">Candidatos para este cupo</h3>
            <p className="text-xs text-slate-500">{data.nota_orden} Orden: prioridad clínica Alta→Media→Baja, ingreso más antiguo, id de entrada.</p>
          </div>
          <div className="inline-flex overflow-hidden rounded-md border border-slate-300 text-xs">
            {(['elegibles', 'todos'] as const).map(v => <button key={v} aria-pressed={ver === v} className={`px-2 py-1 ${ver === v ? 'bg-petrol-900 text-white' : 'bg-white'}`} onClick={() => setVer(v)}>{v === 'elegibles' ? 'Elegibles' : 'Con exclusiones'}</button>)}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px]">
            <thead><tr>{['N.º cand.', 'Pos. general', 'Paciente', 'Prioridad', 'Ingreso', 'Centro', 'Resultado'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>
              {lista.length === 0 && <tr><td colSpan={7}><Empty>Sin candidatos.</Empty></td></tr>}
              {lista.map(c => (
                <tr key={c.id} className={c.elegible ? '' : 'bg-slate-50 text-slate-500'}>
                  <td className="td tabular-nums">{c.posicion_candidatos ?? '—'}</td>
                  <td className="td tabular-nums">{c.posicion_cola ?? '—'}</td>
                  <td className="td font-medium">{c.paciente_id}</td>
                  <td className="td">{c.prioridad}</td>
                  <td className="td tabular-nums">{c.fecha_ingreso_fmt}</td>
                  <td className="td">{c.centro_id}</td>
                  <td className="td text-xs">{c.elegible ? <span className="text-emerald-800">✓ Elegible</span> : c.motivo_codigo === 'oferta_pendiente' ? <span className="text-sky-800"><strong>● En oferta:</strong> {c.motivo}</span> : <span><strong>✕ Excluido:</strong> {c.motivo}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="card p-3">
          <h3 className="mb-2 font-semibold text-petrol-900">Ofertas de este cupo</h3>
          {data.ofertas.length === 0 ? <p className="text-sm text-slate-500">Sin ofertas todavía.</p> : (
            <ol className="space-y-2">{data.ofertas.map(o => (
              <li key={o.id} className="rounded border border-slate-200 p-2 text-sm">
                <div className="flex justify-between"><strong>#{o.id} · {o.paciente_id}</strong><EstadoBadge estado={o.estado} /></div>
                <div className="text-xs text-slate-600">{o.prioridad} · ingreso {o.fecha_ingreso.slice(8)}-{o.fecha_ingreso.slice(5, 7)}-{o.fecha_ingreso.slice(0, 4)} · generada {fmtDT(o.generada_en)} ({o.actor}){o.respondida_en && ` · respuesta «${o.respuesta}» ${fmtDT(o.respondida_en)}`}</div>
              </li>))}</ol>
          )}
        </div>
        <div className="card p-3">
          <h3 className="mb-2 font-semibold text-petrol-900">Bitácora inmutable (solo anexar)</h3>
          <ol className="max-h-64 space-y-1 overflow-y-auto">{data.eventos.map((e, i) => <li key={i} className="border-l-2 border-petrol-700 pl-2 text-xs"><strong>{e.tipo.replace(/_/g, ' ')}</strong> · {fmtDT(e.ocurrido_en)} · {e.actor}<div className="text-slate-600">{e.detalle}</div></li>)}</ol>
        </div>
      </div>
    </section>
  )
}
