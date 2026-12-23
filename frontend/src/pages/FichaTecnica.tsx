import { ReactNode, useState } from 'react'
import { FlaskConical } from 'lucide-react'
import { num, pct } from '../api'
import { useApp, useFetch } from '../components/ui'
import { Button, DataTable, ErrorState, Field, LabTag, LoadingBlock, Panel, Select, Stat, TextField } from '../components/kit'
import backtestJson from '../lib/backtest.json'
import { fmtFecha } from '../lib/fmt'
import { GraficoMeses } from './ResumenPartes'

const SECCIONES: [string, string][] = [
  ['f-para', '1. Para qué sirve'], ['f-fuente', '2. Fuente y cobertura de datos'], ['f-esperar', '3. Cómo se calcula «Qué esperar para mañana»'],
  ['f-tendencia', '4. Comparación junio–agosto frente a octubre–diciembre'], ['f-reglas', '5. Marca R7, orden R3 y lo que la estimación no toca'],
  ['f-backtest', '6. Validación semana a semana'], ['f-bayes', '7. Estimación individual (exploratoria)'], ['f-panel', '8. Indicadores completos de gestión'], ['f-no', '9. Qué no se muestra y por qué'],
]
const pv = (p: number) => (p < 0.0001 ? '< 0,0001' : p.toLocaleString('es-CL', { maximumSignificantDigits: 2 }))
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const mesLabel = (m: string) => `${MES[+m.slice(5, 7) - 1]} ${m.slice(2, 4)}`
const MES_LARGO = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

function Sec({ id, titulo, children, tag }: { id: string; titulo: string; children: ReactNode; tag?: ReactNode }) {
  return (
    <Panel className="scroll-mt-4 p-4 sm:p-5" aria-labelledby={id}>
      <h2 id={id} tabIndex={-1} className="flex flex-wrap items-center gap-3 text-xl font-semibold outline-none">{titulo}{tag}</h2>
      <div className="mt-3 max-w-4xl space-y-3 text-base [&_h3]:mt-5 [&_h3]:text-base [&_h3]:font-semibold">{children}</div>
    </Panel>
  )
}
const Nota = ({ children }: { children: ReactNode }) => <p className="text-sm text-tinta-2">{children}</p>
const Dato = ({ d }: { d: { error: string | null; data: unknown } }) => (d.error ? <ErrorState msg={d.error} /> : d.data ? null : <LoadingBlock rows={3} />)

function Descriptivo() {
  const f = useFetch<any>('/lab/descriptivo')
  const cal = useFetch<{ items: { fuente: string; fila: string; tipo: string; detalle: string }[] }>('/calidad-datos')
  const d = f.data
  return (
    <>
      <Dato d={f} />
      {d && (
        <>
          <p>Fuente: <code>{d.fuente}</code> (historial de asistencia) y la agenda del centro. Fecha de referencia del reloj: {fmtFecha(d.fecha_referencia)}. {d.etiqueta}</p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6 max-w-none">
            {[['Registros', d.total_registros], ['Personas distintas', d.pacientes_distintos], ['Asistencias', d.asistencias], ['Inasistencias', d.inasistencias], ['Cancelaciones', d.cancelaciones], ['Con marca R7', d.pacientes_r7]].map(([l, v]) => <Stat key={l as string} label={l as string} value={v as number} />)}
          </div>
          <p>Tasa observada de inasistencia: <strong>{pct(d.tasa_inasistencia.valor)}</strong> ({d.tasa_inasistencia.numerador} de {d.tasa_inasistencia.denominador} citas con resultado). Las cancelaciones se informan aparte. {d.nota_tasa} Referencia: cancelaciones más inasistencias sobre todos los registros = {pct(d.perdida_incl_cancelaciones.valor)} ({d.perdida_incl_cancelaciones.numerador} de {d.perdida_incl_cancelaciones.denominador}).</p>
          <h3>Inasistencia por mes</h3>
          <GraficoMeses titulo="Tasa de inasistencia por mes" meses={d.por_mes.map((m: any, i: number) => ({ mes: m.mes, etiqueta: MES_LARGO[+m.mes.slice(5, 7) - 1], tasa: m.tasa_inasistencia, ausencias: m.no_asistio, resultados: m.asistio + m.no_asistio, incompleto: i === 0 || i === d.por_mes.length - 1 }))} />
          <DataTable rows={d.por_mes} rowKey={(m: any) => m.mes} caption="Registros por mes" card={(m: any) => <p className="text-sm"><strong>{mesLabel(m.mes)}</strong>: asistió {m.asistio}, no asistió {m.no_asistio}, canceló {m.cancelada} (tasa {pct(m.tasa_inasistencia)}).</p>}
            columns={[{ key: 'm', header: 'Mes', cell: (m: any) => mesLabel(m.mes) }, { key: 'a', header: 'Asistió', align: 'right', cell: (m: any) => m.asistio }, { key: 'n', header: 'No asistió', align: 'right', cell: (m: any) => m.no_asistio },
              { key: 'c', header: 'Canceló', align: 'right', cell: (m: any) => m.cancelada }, { key: 't', header: 'Tasa', align: 'right', cell: (m: any) => pct(m.tasa_inasistencia) }]} />
          <Nota>Los meses extremos están incompletos (los datos van del 16-06 al 15-12). {d.variables_no_disponibles}</Nota>
        </>
      )}
      <h3>Calidad de los datos</h3>
      <Dato d={cal} />
      {cal.data && (cal.data.items.length === 0 ? <p>No se detectaron problemas.</p> : (
        <ul className="list-disc space-y-1 pl-5">{cal.data.items.map((i, k) => <li key={k}><strong>{i.tipo.replace(/_/g, ' ')}</strong> ({i.fuente}{i.fila !== '*' ? `, ${i.fila}` : ''}): {i.detalle}</li>)}</ul>
      ))}
    </>
  )
}

function Esperar() {
  const { ahora } = useApp()
  const base = ahora ? new Date(Date.UTC(+ahora.slice(0, 4), +ahora.slice(5, 7) - 1, +ahora.slice(8, 10) + 1)).toISOString().slice(0, 10) : ''
  const f = useFetch<any>(base ? `/que-esperar/dia?fecha=${base}` : null)
  return (
    <>
      <p>Es un cálculo <strong>beta-binomial predictivo con previa uniforme</strong> Beta(1, 1). Con las citas del día que todavía no tienen desenlace (<em>m</em>), y las ausencias <em>a</em> sobre <em>n</em> resultados desde el 1 de octubre de 2026, la distribución posterior de la tasa de ausencia es Beta(1 + a, 1 + n − a); la cantidad de ausencias esperadas sigue una beta-binomial de parámetros (m, 1 + a, 1 + n − a).</p>
      <p>Se muestra el <strong>rango del 80 %</strong>: del cuantil del 10 % al del 90 % de esa distribución, con cobertura real algo mayor porque la distribución es discreta. Se recalcula cada vez que cambia una fecha o el estado de una cita (una cita atendida, cancelada o ya perdida sale de las pendientes).</p>
      <p><strong>Límites.</strong> La tasa depende del periodo elegido. Si se usaran 6 meses de historial se mezclarían periodos con tasas distintas (51 de 359 resultados = 14 %) y el rango bajaría a 4–10 ausencias para un día con unas 48 citas, subestimando el nivel actual. No distingue especialidad, profesional ni persona, y no sabe quién faltará.</p>
      {f.data && (
        <div className="rounded-control border border-linea bg-fondo p-3 text-sm">
          <p className="font-semibold">Ejemplo con el día siguiente al del reloj ({fmtFecha(f.data.fecha)})</p>
          <p>{f.data.frase}</p>
          <p>Base: {f.data.base.ausencias} ausencias en {f.data.base.resultados} resultados desde {fmtFecha(f.data.base.desde)}. Rango {f.data.rango.min}–{f.data.rango.max}, cobertura real {pct(f.data.rango.cobertura, 1)}. {f.data.seguridad}</p>
        </div>
      )}
      <Dato d={f} />
    </>
  )
}

function Tendencia() {
  const f = useFetch<any>('/que-esperar/tendencia')
  const t = f.data
  return (
    <>
      <Dato d={f} />
      {t && (
        <>
          <DataTable rows={[['Junio–agosto', t.antes], ['Octubre–diciembre', t.ahora]] as [string, any][]} rowKey={r => r[0]} caption="Tasas de ausencia por periodo"
            card={r => <p className="text-sm"><strong>{r[0]}</strong>: {r[1].ausencias} de {r[1].resultados} ({pct(r[1].tasa)}), del {fmtFecha(r[1].desde)} al {fmtFecha(r[1].hasta)}.</p>}
            columns={[{ key: 'p', header: 'Periodo', cell: r => r[0] }, { key: 'a', header: 'Ausencias', align: 'right', cell: r => r[1].ausencias }, { key: 'n', header: 'Resultados', align: 'right', cell: r => r[1].resultados },
              { key: 't', header: 'Tasa', align: 'right', cell: r => pct(r[1].tasa) }, { key: 'd', header: 'Fechas', cell: r => `${fmtFecha(r[1].desde)} al ${fmtFecha(r[1].hasta)}` }]} />
          <p>Se comparan las tasas {t.antes.ausencias}/{t.antes.resultados} y {t.ahora.ausencias}/{t.ahora.resultados} con la <strong>prueba exacta de Fisher</strong> (dos colas): <strong>p = {pv(t.p_fisher)}</strong>. Frase mostrada a la jefa: «{t.frase}»</p>
          <p className="rounded-control border border-est-lab-fg/30 bg-est-lab-bg p-3 text-sm font-semibold text-est-lab-fg">{t.nota_tecnica} No explica la causa del aumento.</p>
        </>
      )}
    </>
  )
}

function Backtest() {
  const b = backtestJson as any
  if (!b || b.pendiente) return <p className="rounded-control border border-dashed border-borde-control bg-fondo p-3">Pendiente: la validación semana a semana todavía no está cargada. Cuando se complete, aquí aparecerá, por semana, cuántas ausencias se predijeron en rango y cuántas ocurrieron.</p>
  const semanas: any[] = Array.isArray(b.semanas) ? b.semanas : []
  const dentro = semanas.filter(s => s.dentro === true).length
  const txt = (v: unknown) => (v === null || v === undefined ? '—' : String(v))
  return (
    <>
      <p>Cada semana se calculó el rango del 80 % usando solo datos anteriores y se comparó con las ausencias que realmente ocurrieron.</p>
      {(b.cobertura !== undefined || semanas.length > 0) && (
        <p><strong>Cobertura observada: {typeof b.cobertura === 'number' ? pct(b.cobertura, 0) : txt(b.cobertura ?? `${dentro} de ${semanas.length} semanas`)}</strong>{b.nivel !== undefined && <> frente a un nivel nominal de {typeof b.nivel === 'number' ? pct(b.nivel, 0) : txt(b.nivel)}</>}.</p>
      )}
      {semanas.length > 0 && (
        <DataTable rows={semanas} rowKey={(s, i = 0) => `${s.fecha}${i}`} caption="Validación semana a semana"
          card={s => <p className="text-sm"><strong>{txt(s.fecha)}</strong>: {txt(s.citas)} citas, {txt(s.ausencias)} ausencias; rango {Array.isArray(s.rango) ? `${s.rango[0]}–${s.rango[1]}` : '—'}; {s.dentro ? 'dentro del rango' : 'fuera del rango'}.</p>}
          columns={[{ key: 'f', header: 'Semana', cell: s => txt(s.fecha) }, { key: 'c', header: 'Citas', align: 'right', cell: s => txt(s.citas) }, { key: 'a', header: 'Ausencias', align: 'right', cell: s => txt(s.ausencias) },
            { key: 'r', header: 'Rango previsto', align: 'right', cell: s => (Array.isArray(s.rango) ? `${s.rango[0]}–${s.rango[1]}` : '—') }, { key: 'd', header: '¿Dentro?', cell: s => (s.dentro === true ? 'Sí' : s.dentro === false ? 'No' : '—') }]} />
      )}
      {b.nota && <Nota>{String(b.nota)}</Nota>}
    </>
  )
}

function Intervalo({ lo, mid, hi, emp }: { lo: number; mid: number; hi: number; emp: number }) {
  const w = 140, x = (v: number) => Math.min(w, Math.max(0, v * w))
  return (
    <svg width={w + 8} height="18" role="img" aria-label={`Media posterior ${pct(mid)}, intervalo 95 % de ${pct(lo)} a ${pct(hi)}; tasa observada ${pct(emp)}`}>
      <line x1="4" x2={w + 4} y1="9" y2="9" stroke="var(--linea)" />
      <line x1={x(lo) + 4} x2={x(hi) + 4} y1="9" y2="9" stroke="var(--accion)" strokeWidth="4" strokeLinecap="round" />
      <circle cx={x(mid) + 4} cy="9" r="4.5" fill="var(--petroleo)" />
      <rect x={x(emp) + 1} y="3" width="6" height="12" fill="none" stroke="var(--tinta-2)" strokeWidth="1.5" />
    </svg>
  )
}

function Bayes() {
  const [k, setK] = useState(10)
  const [corte, setCorte] = useState('2026-10-16')
  const [vista, setVista] = useState(15)
  const b = useFetch<any>(`/lab/bayes?k=${k}`)
  const val = useFetch<any>(`/lab/validacion?corte=${corte}&k=${k}`)
  const v = val.data
  const items: any[] = b.data?.items || []
  return (
    <>
      <p className="flex items-start gap-2 rounded-control border border-est-lab-fg/30 bg-est-lab-bg p-3 text-sm font-semibold text-est-lab-fg"><FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Análisis exploratorio con datos ficticios, no validado clínicamente. No modifica la prioridad, la elegibilidad ni el orden en que se ofrecen las horas, y no se muestra a las usuarias de la app.</p>
      <Dato d={b} />
      {b.data && (
        <>
          <p>Modelo beta-binomial por persona: x<sub>i</sub> | p<sub>i</sub> ~ Binomial(n<sub>i</sub>, p<sub>i</sub>), p<sub>i</sub> ~ Beta(α, β) con α = m·k y β = (1−m)·k, media posterior (α + x<sub>i</sub>) / (α + β + n<sub>i</sub>). La tasa histórica es <strong>{pct(b.data.previa.media_m, 1)}</strong>; hay <strong>{b.data.pacientes_con_historial}</strong> personas con historial y <strong>{b.data.pacientes_info_insuficiente}</strong> con información insuficiente (menos de 3 citas con resultado).</p>
          <div className="flex flex-wrap items-end gap-4">
            <Field label="Fuerza de la previa (k)" htmlFor="k" className="w-40"><Select id="k" value={k} onChange={e => setK(Number(e.target.value))}>{[5, 10, 20].map(x => <option key={x} value={x}>k = {x}</option>)}</Select></Field>
            <p className="min-w-0 flex-1 basis-72 pb-1 text-sm text-tinta-2">Previa Beta(α = {num(b.data.previa.alpha, 2)}, β = {num(b.data.previa.beta, 2)}), media {pct(b.data.previa.media_m, 2)}. k es un supuesto metodológico, no un parámetro clínico: se muestra su sensibilidad cambiando k.</p>
          </div>
        </>
      )}
      <h3>Validación temporal (Brier)</h3>
      <Field label="Fecha de corte" htmlFor="corte" className="w-48"><TextField id="corte" type="date" value={corte} onChange={e => e.target.value && setCorte(e.target.value)} /></Field>
      {v && (v.valida ? (
        <div className="space-y-1">
          <p>Entrenamiento (antes del {fmtFecha(corte)}): {v.n_entrenamiento} citas. Prueba: {v.n_prueba} citas con {v.inasistencias_prueba} inasistencias.</p>
          <p>Brier del modelo: <strong>{v.brier_modelo.toFixed(4)}</strong>. Brier de la tasa histórica simple ({pct(v.tasa_base_entrenamiento)}): <strong>{v.brier_baseline.toFixed(4)}</strong>. Diferencia relativa: {pct(v.mejora_relativa)} ({v.mejora_relativa > 0 ? 'el modelo se equivoca menos' : 'sin mejora sobre la tasa simple'}).</p>
          <ul className="list-disc pl-5 text-sm text-tinta-2">{v.limitaciones.map((l: string) => <li key={l}>{l}</li>)}</ul>
        </div>
      ) : <p className="text-est-noasistio-fg">{v.mensaje} (entrenamiento {v.n_entrenamiento}, prueba {v.n_prueba}).</p>)}
      <h3>Estimación por persona</h3>
      <p className="text-sm text-tinta-2">Punto = media posterior, barra = intervalo de credibilidad del 95 %, cuadro = tasa observada. Ordenado de mayor a menor estimación.</p>
      {items.length > 0 && (
        <>
          <DataTable rows={items.slice(0, vista)} rowKey={(i: any) => i.paciente_id} caption="Estimación individual exploratoria"
            card={(i: any) => <div className="space-y-1 text-sm"><p><strong className="nums">{i.paciente_id}</strong> · {i.x} inasistencias en {i.n} citas (observada {pct(i.tasa_empirica)})</p><p>Estimada: <strong>{pct(i.media_posterior)}</strong> (IC 95 %: {pct(i.ic95[0], 0)} a {pct(i.ic95[1], 0)})</p><Intervalo lo={i.ic95[0]} mid={i.media_posterior} hi={i.ic95[1]} emp={i.tasa_empirica} />{i.advertencia && <p className="text-est-noasistio-fg">{i.advertencia}</p>}</div>}
            columns={[
              { key: 'p', header: 'Persona', cell: (i: any) => <><strong className="nums">{i.paciente_id}</strong>{i.advertencia && <span className="block text-xs text-est-noasistio-fg">{i.advertencia}</span>}</> },
              { key: 'n', header: 'Inasistió / citas', align: 'right', cell: (i: any) => `${i.x} de ${i.n}` },
              { key: 'e', header: 'Observada', align: 'right', cell: (i: any) => pct(i.tasa_empirica) }, { key: 'm', header: `Estimada (k=${k})`, align: 'right', cell: (i: any) => <strong>{pct(i.media_posterior)}</strong> },
              { key: 'ic', header: 'IC 95 %', align: 'right', cell: (i: any) => `${pct(i.ic95[0], 0)} a ${pct(i.ic95[1], 0)}` }, { key: 'g', header: 'Gráfico', cell: (i: any) => <Intervalo lo={i.ic95[0]} mid={i.media_posterior} hi={i.ic95[1]} emp={i.tasa_empirica} /> }]} />
          {vista < items.length && <Button onClick={() => setVista(vista + 20)}>Mostrar más ({items.length - vista} restantes)</Button>}
        </>
      )}
    </>
  )
}

function PanelTecnico() {
  const f = useFetch<any>('/panel')
  const p = f.data
  const k = p?.indicadores, cap = p?.capacidad
  return (
    <>
      <p>Lo que antes mostraba el Panel, completo, para auditoría. Los filtros de fecha usan la fecha programada de la cita o del cupo.</p>
      <Dato d={f} />
      {p && k && cap && (
        <>
          <dl className="grid max-w-none grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 xl:grid-cols-5">
            {([['Citas de origen', k.citas_origen], ['Citas de reemplazo', k.citas_reemplazo], ['Citas activas', k.citas_activas], ['Atendidas', k.citas_atendidas], ['Cancelaciones', k.cancelaciones], ['Inasistencias', k.inasistencias],
              ['Cupos liberados verificados', k.cupos_liberados_verificados], ['Cupos recuperados', k.cupos_recuperados], ['Cupos pendientes', k.cupos_pendientes], ['Ofertas en total', k.ofertas_total], ['Ofertas aceptadas', k.ofertas_aceptadas],
              ['Ofertas rechazadas', k.ofertas_rechazadas], ['Ofertas sin respuesta', k.ofertas_no_contesta], ['Ofertas expiradas', k.ofertas_expiradas], ['Ofertas invalidadas', k.ofertas_invalidadas]] as [string, number][]).map(([l, v]) => (
              <div key={l}><dt className="text-xs font-semibold text-tinta-2">{l}</dt><dd className="nums text-2xl font-semibold">{v}</dd></div>))}
          </dl>
          <h3>Capacidad</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>Slots de la agenda original: {cap.slots_agenda_original}; horas programadas: {num(cap.horas_programadas, 1)} h.</li>
            <li>Horas perdidas por estado: {num(cap.horas_perdidas_por_estado, 1)} h ({pct(cap.pct_horas_perdidas)}); por cancelación {num(cap.horas_canceladas, 1)} h y por inasistencia {num(cap.horas_inasistencia, 1)} h.</li>
            <li>Horas liberadas verificadas: {num(cap.horas_liberadas_verificadas, 1)} h; horas recuperadas: {num(cap.horas_recuperadas, 1)} h. Tasa de recuperación: {p.tasa_recuperacion?.valor === null ? 'no aplica' : `${pct(p.tasa_recuperacion?.valor)} (${p.tasa_recuperacion?.numerador} de ${p.tasa_recuperacion?.denominador})`}.</li>
          </ul>
          <h3>Estado de las citas</h3>
          <DataTable rows={p.estados} rowKey={(e: any) => e.estado} caption="Citas por estado" card={(e: any) => <p className="text-sm">{e.estado.replace(/_/g, ' ')}: <strong>{e.n}</strong></p>}
            columns={[{ key: 'e', header: 'Estado', cell: (e: any) => e.estado.replace(/_/g, ' ') }, { key: 'n', header: 'Citas', align: 'right', cell: (e: any) => e.n }]} />
          <h3>Por especialidad</h3>
          <DataTable rows={p.por_especialidad} rowKey={(e: any) => e.especialidad_codigo} caption="Cupos por especialidad" card={(e: any) => <p className="text-sm"><strong>{e.nombre_oficial}</strong> (código {e.especialidad_codigo}): {e.liberados} liberados, {e.recuperados} recuperados, tasa {e.tasa_recuperacion === null ? 'no aplica' : pct(e.tasa_recuperacion)}.</p>}
            columns={[{ key: 'e', header: 'Especialidad', cell: (e: any) => `${e.nombre_oficial} (${e.especialidad_codigo})` }, { key: 'l', header: 'Liberados', align: 'right', cell: (e: any) => e.liberados }, { key: 'r', header: 'Recuperados', align: 'right', cell: (e: any) => e.recuperados },
              { key: 't', header: 'Tasa', align: 'right', cell: (e: any) => (e.tasa_recuperacion === null ? 'No aplica' : pct(e.tasa_recuperacion)) }]} />
          <h3>Embudo</h3>
          <DataTable rows={p.embudo} rowKey={(e: any) => e.etapa} caption="Embudo de recuperación" card={(e: any) => <p className="text-sm">{e.etapa}: <strong>{e.n}</strong></p>}
            columns={[{ key: 'e', header: 'Etapa', cell: (e: any) => e.etapa }, { key: 'n', header: 'Cantidad', align: 'right', cell: (e: any) => e.n }]} />
          <h3>Aclaraciones</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">{p.aclaraciones.map((a: string) => <li key={a}>{a}</li>)}</ul>
        </>
      )}
    </>
  )
}

export default function FichaTecnica(_: { params: URLSearchParams }) {
  const ir = (id: string) => { const el = document.getElementById(id); el?.scrollIntoView({ behavior: 'smooth', block: 'start' }); el?.focus({ preventScroll: true }) }
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-base text-tinta-2">Esta página es para quien audita o evalúa el método; usa términos técnicos. La jefa y la secretaria no la necesitan para trabajar.</p>
      <Panel className="p-4" aria-labelledby="f-indice">
        <h2 id="f-indice" className="text-base font-semibold">Índice</h2>
        <nav aria-label="Secciones de la ficha técnica"><ol className="mt-1 grid gap-x-6 sm:grid-cols-2">
          {SECCIONES.map(([id, t]) => <li key={id}><button type="button" onClick={() => ir(id)} className="min-h-11 text-left text-base font-semibold text-accion underline">{t}</button></li>)}
        </ol></nav>
      </Panel>
      <Sec id="f-para" titulo="1. Para qué sirve">
        <p>Cupo360 es una herramienta <strong>exploratoria</strong> que trabaja con <strong>datos ficticios</strong> de un centro de ejemplo («Aurora Providencia»). Ayuda a ver cuántas horas se pierden, a ofrecerlas a quien espera y a anticipar cuántas personas faltarán. Nada de lo que muestra es un resultado clínico validado ni una predicción garantizada.</p>
        <p>Esta ficha documenta de dónde sale cada número, qué supuestos tiene y qué no hace, para que se pueda revisar.</p>
      </Sec>
      <Sec id="f-fuente" titulo="2. Fuente y cobertura de datos"><Descriptivo /></Sec>
      <Sec id="f-esperar" titulo="3. Cómo se calcula «Qué esperar para mañana»"><Esperar /></Sec>
      <Sec id="f-tendencia" titulo="4. Comparación junio–agosto frente a octubre–diciembre"><Tendencia /></Sec>
      <Sec id="f-reglas" titulo="5. Marca R7, orden R3 y lo que la estimación no toca">
        <p><strong>Marca R7 («Riesgo de inasistencia»):</strong> regla determinista, 2 o más inasistencias en los últimos 90 días (historial más operación del centro). Es una marca discreta e informativa: no bloquea agendar ni ofrecer horas.</p>
        <p><strong>Orden R3 de la lista de espera:</strong> prioridad clínica (Alta, Media, Baja), luego fecha de ingreso más antigua y, a igualdad, el identificador de la entrada. No interviene la edad, el género, el riesgo de inasistencia ni ninguna estimación.</p>
        <p><strong>Garantía:</strong> la estimación de ausencias y la estimación individual son solo explicativas. <strong>Nunca cambian el orden de la lista de espera ni quitan horas</strong> a nadie, ni alteran la marca R7 o la elegibilidad (R4).</p>
      </Sec>
      <Sec id="f-backtest" titulo="6. Validación semana a semana"><Backtest /></Sec>
      <Sec id="f-bayes" titulo="7. Estimación individual bayesiana" tag={<LabTag>Exploratorio</LabTag>}><Bayes /></Sec>
      <Sec id="f-panel" titulo="8. Indicadores completos de gestión"><PanelTecnico /></Sec>
      <Sec id="f-no" titulo="9. Qué no se muestra y por qué">
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Riesgo en porcentaje por persona:</strong> con 3 a 5 citas por persona la estimación es muy incierta, y un número individual puede leerse como un veredicto. Solo existe la marca R7 y la estimación exploratoria de la sección 7.</li>
          <li><strong>«Mejor hora para llamar»:</strong> el historial no registra a qué hora se llamó ni con qué resultado; cualquier recomendación sería inventada.</li>
          <li><strong>Comparaciones por especialidad o profesional:</strong> el historial no trae esas variables y, con tan pocos casos por grupo, las diferencias serían ruido. Evitarlas también previene juzgar a profesionales con datos insuficientes.</li>
          <li><strong>Sobreventa (agendar más citas que horas):</strong> se descartó porque trasladaría el costo de una predicción incierta a personas reales que podrían quedar sin atención.</li>
          <li><strong>Simulador de escenarios:</strong> sus resultados dependen de supuestos sin datos que los respalden; se reemplazó por una sola pregunta con sus supuestos a la vista («¿Y si recuperáramos más?»).</li>
        </ul>
      </Sec>
    </div>
  )
}
