import { useState } from 'react'
import { BookOpen, CircleDashed, FilterX } from 'lucide-react'
import { num, pct } from '../api'
import { useFetch } from '../components/ui'
import { Button, DateField, EmptyState, ErrorState, Field, InfoTip, LoadingBlock, Panel as Card, PageHeader, SlotBlock, Stat, cx, CupoEstado } from '../components/kit'
import { SidePanel } from '../components/overlays'
import { estadoLabel, fmtFecha, plural } from '../lib/fmt'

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

/** Barra horizontal con el valor escrito justo después de la barra. */
function Barras({ filas, tono = 'bg-accion', fmt = (v: number) => String(v), labelW = '11rem' }: { filas: { label: string; value: number; tono?: string }[]; tono?: string; fmt?: (v: number) => string; labelW?: string }) {
  const max = Math.max(1, ...filas.map(r => r.value))
  return (
    <ul className="space-y-2">
      {filas.map(r => (
        <li key={r.label} className="grid items-center gap-3 text-sm" style={{ gridTemplateColumns: `minmax(0,${labelW}) 1fr` }}>
          <span className="truncate text-tinta" title={r.label}>{r.label}</span>
          <span className="flex items-center gap-2">
            <span className={cx('h-5 rounded-[4px]', r.tono || tono)} style={{ width: `calc((100% - 3rem) * ${r.value / max})`, minWidth: r.value > 0 ? 4 : 2, opacity: r.value > 0 ? 1 : 0.35 }} />
            <span className="nums font-semibold">{fmt(r.value)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Bloques de cupo (hasta 40); sobre esa cifra, barra proporcional. */
function BloquesCupo({ rec, pen, exp }: { rec: number; pen: number; exp: number }) {
  const total = rec + pen + exp
  const seg: { estado: CupoEstado; n: number; label: string }[] = [
    { estado: 'recuperado', n: rec, label: 'recuperados' }, { estado: 'disponible', n: pen, label: 'pendientes' }, { estado: 'expirado', n: exp, label: 'expirados o sin candidatos' }]
  const resumen = seg.map(s => `${s.n} ${s.label}`).join(', ')
  if (total > 40) {
    return (
      <div role="img" aria-label={`Cupos liberados: ${resumen}`} className="flex h-10 gap-1">
        {seg.filter(s => s.n > 0).map(s => <SlotBlock key={s.estado} estado={s.estado} style={{ flexGrow: s.n }} className="h-full" />)}
      </div>
    )
  }
  return (
    <div role="img" aria-label={`Cupos liberados: ${resumen}`} className="flex flex-wrap gap-1.5">
      {seg.flatMap(s => Array.from({ length: s.n }, (_, i) => <SlotBlock key={`${s.estado}${i}`} estado={s.estado} className="h-9 w-14" />))}
    </div>
  )
}

const DEF: Record<string, string> = {
  citas_origen: 'Citas de la agenda original importada al sistema. No incluye las citas de reemplazo.',
  citas_reemplazo: 'Citas nuevas creadas al aceptar una oferta. No se cuentan dos veces con el cupo que reemplazan.',
  citas_activas: 'Citas agendadas, confirmadas o con la persona en sala en este momento.',
  cupos_liberados: 'Cupos que nacieron de una cancelación con hora registrada y 60 minutos o más de anticipación. Una cita cancelada no siempre libera un cupo.',
  recuperados: 'Cupos que se llenaron con una cita de reemplazo. Recuperar un cupo no es lo mismo que atender a la persona.',
  tasa: 'Cupos recuperados dividido por cupos liberados verificados. Si no hay cupos liberados, no se calcula.',
}

export default function PanelGestion() {
  const [d, setD] = useState('')
  const [h, setH] = useState('')
  const [defs, setDefs] = useState(false)
  const { data, error, loading } = useFetch<P>(`/panel?${d ? `desde=${d}&` : ''}${h ? `hasta=${h}` : ''}`)
  const k = data?.indicadores
  const cap = data?.capacidad
  const lib = k?.cupos_liberados_verificados ?? 0
  const sinCupos = lib === 0

  return (
    <div>
      <PageHeader sub="Resumen del centro. Los filtros de fecha usan la fecha programada de la cita o del cupo, no la fecha en que se gestionó."
        right={<Button variant="secondary" icon={<BookOpen className="h-4 w-4" aria-hidden />} onClick={() => setDefs(true)}>Definiciones</Button>} />
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3">
        <Field label="Desde" htmlFor="d"><DateField id="d" value={d} onChange={e => setD(e.target.value)} /></Field>
        <Field label="Hasta" htmlFor="h"><DateField id="h" value={h} onChange={e => setH(e.target.value)} /></Field>
        {(d || h) && <Button variant="secondary" icon={<FilterX className="h-4 w-4" aria-hidden />} onClick={() => { setD(''); setH('') }}>Quitar filtro</Button>}
        {data && <span className="pb-2 text-xs text-tinta-2">{d || h ? `Periodo ${d ? fmtFecha(d) : 'desde el inicio'} a ${h ? fmtFecha(h) : 'el final'}` : 'Todo el periodo de la agenda'}</span>}
      </Card>
      {loading && !data && <Card><LoadingBlock rows={6} what="el panel" /></Card>}
      {error && <Card><ErrorState msg={error} /></Card>}
      {data && k && cap && (
        <div className="space-y-4">
          {/* 1 · ¿Cuántos cupos recuperamos? */}
          <Card className="p-4" aria-labelledby="h-rec">
            <h2 id="h-rec" className="mb-3 text-xl font-semibold">¿Cuántos cupos recuperamos?</h2>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <div className="grid grid-cols-3 gap-3">
                <Stat label="Liberados" value={lib} hint={DEF.cupos_liberados} sub="por cancelación con 60 min o más" />
                <Stat label="Recuperados" value={k.cupos_recuperados} hint={DEF.recuperados} tone="ok" />
                <Stat label="Tasa" big={false} tone="ok" hint={DEF.tasa} value={data.tasa_recuperacion.valor === null ? 'No aplica' : pct(data.tasa_recuperacion.valor)} sub={data.tasa_recuperacion.valor === null ? 'Sin cupos liberados' : `${data.tasa_recuperacion.numerador} de ${data.tasa_recuperacion.denominador}`} />
              </div>
              <div>
                {sinCupos ? (
                  <div className="flex h-full items-center gap-3 rounded-control border border-dashed border-cupo-borde/70 bg-cupo/50 p-4 text-sm text-cupo-fg">
                    <CircleDashed className="h-6 w-6 shrink-0" aria-hidden />
                    <p><strong>Todavía no se libera ningún cupo.</strong> La tasa de recuperación aparecerá con el primer cupo liberado. Mientras tanto, abajo puede ver cómo va la agenda y cuántas horas se han perdido.</p>
                  </div>
                ) : (
                  <>
                    <BloquesCupo rec={k.cupos_recuperados} pen={k.cupos_pendientes} exp={k.cupos_expirados + k.cupos_sin_candidatos} />
                    <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                      <span className="flex items-center gap-1.5"><SlotBlock estado="recuperado" className="h-3 w-5 !border" aria-hidden /><strong className="nums">{k.cupos_recuperados}</strong> recuperados</span>
                      <span className="flex items-center gap-1.5"><SlotBlock estado="disponible" className="h-3 w-5 !border" aria-hidden /><strong className="nums">{k.cupos_pendientes}</strong> pendientes ({k.cupos_en_oferta} con oferta)</span>
                      <span className="flex items-center gap-1.5"><SlotBlock estado="expirado" className="h-3 w-5 !border" aria-hidden /><strong className="nums">{k.cupos_expirados + k.cupos_sin_candidatos}</strong> expirados o sin candidatos</span>
                    </p>
                  </>
                )}
              </div>
            </div>
          </Card>

          {/* 2 · ¿Por qué se pierden horas? */}
          <Card className="p-4" aria-labelledby="h-per">
            <h2 id="h-per" className="mb-3 text-xl font-semibold">¿Por qué se pierden horas?</h2>
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-2 text-sm text-tinta-2">Citas perdidas en el periodo: {plural(k.cancelaciones + k.inasistencias, 'cita', 'citas')}.</p>
                <Barras filas={[{ label: 'Cancelaciones', value: k.cancelaciones, tono: 'bg-est-cancelada-fg' }, { label: 'Inasistencias', value: k.inasistencias, tono: 'bg-est-noasistio-fg' }]} labelW="9rem" />
                <p className="mt-2 text-xs text-tinta-2">Una cancelación puede liberar un cupo si se avisó con 60 minutos o más de anticipación. Una inasistencia nunca libera cupo. {k.cancelaciones_sin_hora > 0 && `${plural(k.cancelaciones_sin_hora, 'cancelación histórica no tiene', 'cancelaciones históricas no tienen')} hora registrada.`}</p>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Stat label="Horas programadas" value={`${num(cap.horas_programadas as number, 1)} h`} hint="Suma de la duración real de las citas de la agenda original." />
                <Stat label="Horas perdidas" value={`${num(cap.horas_perdidas_por_estado as number, 1)} h`} hint="Horas de las citas canceladas o con inasistencia, por la duración real de cada una." />
                <Stat label="Del total" value={pct(cap.pct_horas_perdidas as number | null)} sub="horas perdidas / programadas" />
              </div>
            </div>
            <p className="mt-3 text-xs text-tinta-2">El estado de la agenda es parcial: las citas futuras aún no tienen desenlace. Las horas recuperadas no suman capacidad nueva ni equivalen a atención realizada.</p>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* 3 · ¿Dónde ocurre? */}
            <Card className="p-4" aria-labelledby="h-esp">
              <h2 id="h-esp" className="mb-3 text-xl font-semibold">¿Dónde ocurre?</h2>
              {data.por_especialidad.every(e => e.liberados === 0) ? (
                <EmptyState title="Aún no hay cupos liberados por especialidad">Cuando se libere el primero, verá aquí cuántos se recuperan en cada especialidad.</EmptyState>
              ) : (
                <ul className="space-y-3">
                  {data.por_especialidad.filter(e => e.liberados > 0).map(e => (
                    <li key={e.nombre_oficial}>
                      <div className="mb-1 flex items-baseline justify-between text-sm"><strong>{e.nombre_oficial}</strong><span className="text-xs text-tinta-2">{e.tasa_recuperacion === null ? 'No aplica' : pct(e.tasa_recuperacion, 0)} recuperado</span></div>
                      <Barras labelW="6.5rem" filas={[{ label: 'Liberados', value: e.liberados, tono: 'bg-cupo-borde' }, { label: 'Recuperados', value: e.recuperados, tono: 'bg-accion' }]} />
                    </li>
                  ))}
                </ul>
              )}
              <details className="mt-3 border-t border-linea pt-2"><summary className="min-h-9 cursor-pointer py-1.5 text-sm font-semibold text-accion">Ver datos en tabla</summary>
                <table className="mt-2 w-full text-sm"><thead><tr>{['Especialidad', 'Liberados', 'Recuperados', 'Tasa'].map(x => <th key={x} scope="col" className="border-b border-linea px-2 py-1.5 text-left text-xs text-tinta-2">{x}</th>)}</tr></thead>
                  <tbody>{data.por_especialidad.map(e => <tr key={e.nombre_oficial}><td className="border-b border-linea px-2 py-1.5">{e.nombre_oficial}</td><td className="nums border-b border-linea px-2 py-1.5">{e.liberados}</td><td className="nums border-b border-linea px-2 py-1.5">{e.recuperados}</td><td className="border-b border-linea px-2 py-1.5">{e.tasa_recuperacion === null ? 'No aplica' : pct(e.tasa_recuperacion)}</td></tr>)}</tbody></table>
              </details>
            </Card>

            {/* 4 · ¿Cómo va el proceso? */}
            <Card className="p-4" aria-labelledby="h-emb">
              <h2 id="h-emb" className="mb-3 text-xl font-semibold">¿Cómo va el proceso?</h2>
              <Barras tono="bg-accion" filas={data.embudo.map(e => ({ label: e.etapa, value: e.n }))} labelW="12rem" />
              <p className="mt-3 text-xs text-tinta-2">Ofertas: {k.ofertas_total} en total, {k.ofertas_aceptadas} aceptadas, {k.ofertas_rechazadas} rechazadas, {k.ofertas_no_contesta} sin respuesta, {k.ofertas_expiradas} expiradas, {k.ofertas_invalidadas} invalidadas y {k.ofertas_pendientes} pendientes.</p>
            </Card>
          </div>

          {/* 5 · Detalle de la agenda */}
          <Card className="p-4" aria-labelledby="h-ag">
            <h2 id="h-ag" className="mb-3 text-xl font-semibold">Detalle de la agenda</h2>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 xl:grid-cols-6">
              {([['Citas de origen', k.citas_origen, DEF.citas_origen], ['Citas de reemplazo', k.citas_reemplazo, DEF.citas_reemplazo], ['Activas ahora', k.citas_activas, DEF.citas_activas], ['Atendidas', k.citas_atendidas, ''], ['Cancelaciones', k.cancelaciones, ''], ['Inasistencias', k.inasistencias, '']] as [string, number, string][]).map(([l, v, def]) => (
                <div key={l}><dt className="flex items-center gap-1 text-xs font-semibold text-tinta-2">{l}{def && <InfoTip text={def} label={`Qué significa: ${l}`} />}</dt><dd className="nums text-3xl font-semibold">{v}</dd></div>
              ))}
            </dl>
            <h3 className="mb-2 mt-5 text-base">Estado de las citas</h3>
            <Barras labelW="9rem" filas={data.estados.map(e => ({ label: estadoLabel(e.estado), value: e.n, tono: e.estado === 'atendida' ? 'bg-est-atendida-fg' : e.estado === 'no_asistio' ? 'bg-est-noasistio-fg' : e.estado === 'cancelada' ? 'bg-est-cancelada-fg' : 'bg-est-confirmada-fg' }))} />
            <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-linea pt-4 sm:grid-cols-4">
              {([['Slots de agenda original', cap.slots_agenda_original, ''], ['Horas liberadas verificadas', cap.horas_liberadas_verificadas, ' h'], ['Horas recuperadas', cap.horas_recuperadas, ' h']] as [string, number | null, string][]).map(([l, v, u]) => (
                <div key={l}><dt className="text-xs font-semibold text-tinta-2">{l}</dt><dd className="nums text-xl font-semibold">{num(v as number, 2)}{u}</dd></div>
              ))}
            </dl>
          </Card>
        </div>
      )}

      <SidePanel open={defs} onClose={() => setDefs(false)} title="Definiciones" subtitle="Cómo leer estos indicadores">
        {data && (
          <ul className="list-disc space-y-3 pl-5 text-sm">
            {data.aclaraciones.map(a => <li key={a}>{a}</li>)}
            <li>Criterio de filtro: {data.filtro.criterio}.</li>
          </ul>
        )}
      </SidePanel>
    </div>
  )
}
