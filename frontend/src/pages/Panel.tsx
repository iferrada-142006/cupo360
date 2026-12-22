import { useState } from 'react'
import { fmtD, num, pct } from '../api'
import { Bars, ErrorBox, Loading, PageHeader, useFetch } from '../components/ui'

type P = {
  filtro: { criterio: string }
  indicadores: Record<string, number>
  tasa_recuperacion: { valor: number | null; numerador: number; denominador: number; texto: string }
  capacidad: Record<string, number | null>
  estados: { estado: string; n: number }[]
  por_especialidad: { nombre_oficial: string; liberados: number; recuperados: number; tasa_recuperacion: number | null }[]
  embudo: { etapa: string; n: number }[]
  aclaraciones: string[]
}

function Kpi({ l, v, sub, accent }: { l: string; v: string | number; sub?: string; accent?: boolean }) {
  return (
    <div className={`card p-3 ${accent ? 'border-teal2-600 bg-teal2-50' : ''}`}>
      <div className="text-xs text-slate-600">{l}</div>
      <div className="mt-0.5 text-2xl font-semibold tabular-nums text-petrol-900">{v}</div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>}
    </div>
  )
}

export default function Panel() {
  const [d, setD] = useState('')
  const [h, setH] = useState('')
  const { data, error, loading } = useFetch<P>(`/panel?${d ? `desde=${d}&` : ''}${h ? `hasta=${h}` : ''}`)
  const k = data?.indicadores
  return (
    <div>
      <PageHeader title="Panel de gestión" sub="Vista de la jefa del centro. Los filtros de fecha usan la fecha programada de la cita o del cupo (no la fecha del evento de gestión)." />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-3">
        <div><label htmlFor="d" className="block text-xs font-medium text-slate-600">Desde (fecha programada)</label><input id="d" type="date" className="input" value={d} onChange={e => setD(e.target.value)} /></div>
        <div><label htmlFor="h" className="block text-xs font-medium text-slate-600">Hasta</label><input id="h" type="date" className="input" value={h} onChange={e => setH(e.target.value)} /></div>
        {(d || h) && <button className="btn-ghost" onClick={() => { setD(''); setH('') }}>Quitar filtro</button>}
        {data && <span className="text-xs text-slate-500">{d || h ? `Periodo ${d ? fmtD(d) : 'inicio'} – ${h ? fmtD(h) : 'fin'}` : 'Todo el periodo de la agenda'}</span>}
      </div>
      {loading && !data && <Loading what="panel" />}
      {error && <ErrorBox msg={error} />}
      {data && k && (
        <div className="space-y-5">
          <section aria-label="Agenda"><h2 className="mb-2 text-sm font-semibold text-slate-700">Agenda</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <Kpi l="Citas de origen" v={k.citas_origen} sub="agenda original importada" />
              <Kpi l="Citas de reemplazo" v={k.citas_reemplazo} sub="creadas al recuperar cupos" />
              <Kpi l="Citas activas ahora" v={k.citas_activas} sub="agendada, confirmada o llegó" />
              <Kpi l="Atendidas" v={k.citas_atendidas} />
              <Kpi l="Cancelaciones" v={k.cancelaciones} sub={`${k.cancelaciones_sin_hora} históricas sin hora`} />
              <Kpi l="Inasistencias" v={k.inasistencias} sub="no libera cupo" />
            </div></section>
          <section aria-label="Recuperación"><h2 className="mb-2 text-sm font-semibold text-slate-700">Recuperación de cupos</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <Kpi l="Cupos liberados verificados" v={k.cupos_liberados_verificados} sub="cancelación ≥ 60 min, con hora" />
              <Kpi l="Cupos recuperados" v={k.cupos_recuperados} />
              <Kpi l="Pendientes de recuperación" v={k.cupos_pendientes} sub={`${k.cupos_en_oferta} con oferta pendiente`} />
              <Kpi l="Expirados / sin candidatos" v={`${k.cupos_expirados} / ${k.cupos_sin_candidatos}`} />
              <Kpi accent l="Tasa de recuperación" v={data.tasa_recuperacion.valor === null ? 'No aplica' : pct(data.tasa_recuperacion.valor)} sub={data.tasa_recuperacion.valor === null ? 'sin cupos liberados verificados' : `${data.tasa_recuperacion.numerador} / ${data.tasa_recuperacion.denominador}`} />
              <Kpi l="Ofertas totales" v={k.ofertas_total} sub={`${k.ofertas_aceptadas} aceptadas · ${k.ofertas_rechazadas} rechazadas · ${k.ofertas_sin_respuesta} sin respuesta`} />
            </div></section>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card p-4" aria-label="Estados"><h2 className="mb-3 font-semibold text-petrol-900">Distribución de estados de citas</h2>
              <Bars rows={data.estados.map(e => ({ label: e.estado.replace('_', ' '), value: e.n }))} /></section>
            <section className="card p-4" aria-label="Embudo"><h2 className="mb-3 font-semibold text-petrol-900">Embudo de gestión de ofertas</h2>
              <Bars color="bg-teal2-600" rows={data.embudo.map(e => ({ label: e.etapa, value: e.n }))} />
              <p className="mt-2 text-[11px] text-slate-500">Ofertas rechazadas: {k.ofertas_rechazadas} · no contestó: {k.ofertas_no_contesta} · expiradas: {k.ofertas_expiradas} · invalidadas: {k.ofertas_invalidadas} · pendientes: {k.ofertas_pendientes}.</p></section>
            <section className="card p-4" aria-label="Por especialidad"><h2 className="mb-3 font-semibold text-petrol-900">Cupos liberados y recuperados por especialidad</h2>
              <table className="w-full"><thead><tr>{['Especialidad (N231)', 'Liberados', 'Recuperados', 'Tasa'].map(x => <th key={x} className="th">{x}</th>)}</tr></thead>
                <tbody>{data.por_especialidad.map(e => <tr key={e.nombre_oficial}><td className="td">{e.nombre_oficial}</td><td className="td tabular-nums">{e.liberados}</td><td className="td tabular-nums">{e.recuperados}</td><td className="td">{e.tasa_recuperacion === null ? 'No aplica' : pct(e.tasa_recuperacion)}</td></tr>)}</tbody></table>
              <div className="mt-3">{data.por_especialidad.every(e => e.liberados === 0) ? <p className="text-xs text-slate-500">Aún no hay cupos liberados para graficar.</p> : null}<Bars color="bg-teal2-600" rows={data.por_especialidad.filter(e => e.liberados > 0).flatMap(e => [{ label: `${e.nombre_oficial} · liberados`, value: e.liberados }, { label: `${e.nombre_oficial} · recuper.`, value: e.recuperados }])} /></div></section>
            <section className="card p-4" aria-label="Capacidad"><h2 className="mb-3 font-semibold text-petrol-900">Capacidad (por slot original, duración real)</h2>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                {([['Slots de agenda original', data.capacidad.slots_agenda_original, ''], ['Horas programadas', data.capacidad.horas_programadas, ' h'], ['Horas perdidas (cancel. + inasist.)', data.capacidad.horas_perdidas_por_estado, ' h'], ['% de horas perdidas', null, ''], ['Horas liberadas verificadas', data.capacidad.horas_liberadas_verificadas, ' h'], ['Horas recuperadas', data.capacidad.horas_recuperadas, ' h']] as [string, number | null, string][]).map(([l, v, u]) => (
                  <div key={l}><dt className="text-xs text-slate-500">{l}</dt><dd className="text-lg font-semibold tabular-nums">{l.startsWith('%') ? pct(data.capacidad.pct_horas_perdidas as number | null) : `${num(v as number, 2)}${u}`}</dd></div>))}
              </dl>
              <p className="mt-2 text-[11px] text-slate-500">El estado de agenda es parcial: las citas futuras aún no tienen desenlace. Las horas recuperadas no suman capacidad nueva ni equivalen a atención realizada.</p></section>
          </div>
          <section className="card border-amber-300 bg-amber-50/50 p-4" aria-label="Aclaraciones"><h2 className="mb-2 font-semibold text-slate-800">Cómo leer estos indicadores</h2>
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">{data.aclaraciones.map(a => <li key={a}>{a}</li>)}<li>Criterio de filtro: {data.filtro.criterio}.</li></ul></section>
        </div>
      )}
    </div>
  )
}
