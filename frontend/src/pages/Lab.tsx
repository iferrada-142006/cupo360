import { useEffect, useState } from 'react'
import { FlaskConical } from 'lucide-react'
import { api, num, pct } from '../api'
import { useAction, useFetch } from '../components/ui'
import { Button, DataTable, ErrorState, Field, LoadingBlock, Panel, Select, Stat, Tabs, TextField, cx } from '../components/kit'

const AVISO = 'Análisis exploratorio con datos ficticios. No es un modelo clínicamente validado.'
type Tab = 'descriptivo' | 'bayes' | 'simulador' | 'metodologia'
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const mesLabel = (m: string) => `${MES[+m.slice(5, 7) - 1]} ${m.slice(2, 4)}`

export default function Lab() {
  const [tab, setTab] = useState<Tab>('descriptivo')
  return (
    <div>
      <p role="note" className="mb-4 flex items-start gap-2 rounded-panel border border-est-lab-fg/30 bg-est-lab-bg px-4 py-3 text-sm font-semibold text-est-lab-fg">
        <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span>{AVISO} <span className="font-normal">Este módulo es independiente: no modifica la prioridad clínica, la elegibilidad ni el orden en que se ofrecen los cupos.</span></span>
      </p>
      <Panel>
        <div className="px-3"><Tabs lab label="Secciones del laboratorio" value={tab} onChange={setTab} tabs={[{ id: 'descriptivo', label: 'Análisis histórico' }, { id: 'bayes', label: 'Estimación bayesiana' }, { id: 'simulador', label: 'Simulador de impacto' }, { id: 'metodologia', label: 'Metodología' }]} /></div>
        <div className="p-4">
          {tab === 'descriptivo' && <Descriptivo />}
          {tab === 'bayes' && <Bayes />}
          {tab === 'simulador' && <Simulador />}
          {tab === 'metodologia' && <Metodologia />}
        </div>
      </Panel>
    </div>
  )
}

function Etiqueta({ tipo }: { tipo: 'observado' | 'hipotetico' | 'resultado' }) {
  const t = { observado: ['Dato observado', 'bg-est-atendida-bg text-est-atendida-fg'], hipotetico: ['Supuesto editable', 'bg-est-lab-bg text-est-lab-fg'], resultado: ['Resultado del escenario', 'bg-est-confirmada-bg text-est-confirmada-fg'] }[tipo]
  return <span className={cx('rounded-tag px-1.5 py-0.5 text-xs font-semibold', t[1])}>{t[0]}</span>
}

/** Barras verticales con el valor escrito sobre cada barra; los meses extremos incompletos van rayados. */
function GraficoMeses({ meses }: { meses: { mes: string; tasa: number | null; parcial: boolean }[] }) {
  const W = 560, H = 230, ml = 36, mb = 44, mt = 18
  const max = Math.max(0.05, ...meses.map(m => m.tasa || 0)) * 1.15
  const bw = (W - ml) / meses.length
  const y = (v: number) => mt + (H - mt - mb) * (1 - v / max)
  const ticks = [0, max / 2, max]
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-2xl" role="img" aria-label={`Tasa de inasistencia por mes: ${meses.map(m => `${mesLabel(m.mes)} ${pct(m.tasa)}${m.parcial ? ' (mes incompleto)' : ''}`).join(', ')}`}>
      <defs><pattern id="rayas" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--linea)" /><rect width="3" height="6" fill="var(--accion)" /></pattern></defs>
      {ticks.map(t => <g key={t}><line x1={ml} x2={W} y1={y(t)} y2={y(t)} stroke="var(--linea)" /><text x={ml - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--tinta-2)">{(t * 100).toFixed(0)} %</text></g>)}
      {meses.map((m, i) => {
        const x = ml + i * bw + bw * 0.18, w = bw * 0.64, v = m.tasa || 0
        return (
          <g key={m.mes}>
            <rect x={x} y={y(v)} width={w} height={H - mb - y(v)} rx="3" fill={m.parcial ? 'url(#rayas)' : 'var(--accion)'} stroke="var(--accion)" />
            <text x={x + w / 2} y={y(v) - 5} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--tinta)">{m.tasa === null ? '—' : (m.tasa * 100).toFixed(1).replace('.', ',') + ' %'}</text>
            <text x={x + w / 2} y={H - mb + 16} textAnchor="middle" fontSize="12" fill="var(--tinta)">{mesLabel(m.mes)}</text>
            {m.parcial && <text x={x + w / 2} y={H - mb + 30} textAnchor="middle" fontSize="10.5" fill="var(--tinta-2)">incompleto</text>}
          </g>
        )
      })}
    </svg>
  )
}

function Descriptivo() {
  const { data: d, error } = useFetch<any>('/lab/descriptivo')
  if (error) return <ErrorState msg={error} />
  if (!d) return <LoadingBlock rows={4} what="el análisis" />
  const meses = d.por_mes.map((m: any, i: number) => ({ mes: m.mes, tasa: m.tasa_inasistencia as number | null, parcial: i === 0 || i === d.por_mes.length - 1 }))
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[['Registros', d.total_registros], ['Pacientes distintos', d.pacientes_distintos], ['Asistencias', d.asistencias], ['Inasistencias', d.inasistencias], ['Cancelaciones', d.cancelaciones], ['Con riesgo de inasistencia', d.pacientes_r7]].map(([l, v]) => <Stat key={l as string} label={l as string} value={v as number} />)}
      </div>
      <section className="rounded-panel border border-linea bg-fondo p-4">
        <h2 className="text-xl font-semibold">Tasa observada de inasistencia: {pct(d.tasa_inasistencia.valor)}</h2>
        <p className="mt-1 text-sm">{d.tasa_inasistencia.numerador} inasistencias de {d.tasa_inasistencia.denominador} citas con resultado ({d.asistencias} asistencias y {d.inasistencias} inasistencias). Las {d.cancelaciones} cancelaciones se informan por separado.</p>
        <p className="mt-1 text-xs text-tinta-2">{d.nota_tasa} Referencia: cancelaciones más inasistencias sobre todos los registros = {pct(d.perdida_incl_cancelaciones.valor)} ({d.perdida_incl_cancelaciones.numerador} de {d.perdida_incl_cancelaciones.denominador}).</p>
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        <section><h2 className="mb-2 text-xl font-semibold">Inasistencia por mes</h2>
          <GraficoMeses meses={meses} />
          <p className="mt-1 text-xs text-tinta-2">Tasa mensual de inasistencia sobre las citas con resultado. Los meses extremos están incompletos: los datos van del 16-06 al 15-12.</p>
          <details className="mt-2"><summary className="min-h-9 cursor-pointer py-1.5 text-sm font-semibold text-accion">Ver datos</summary>
            <DataTable rows={d.por_mes} rowKey={(m: any) => m.mes} caption="Registros por mes" columns={[
              { key: 'mes', header: 'Mes', cell: (m: any) => mesLabel(m.mes) }, { key: 'a', header: 'Asistió', align: 'right', cell: (m: any) => m.asistio }, { key: 'n', header: 'No asistió', align: 'right', cell: (m: any) => m.no_asistio },
              { key: 'c', header: 'Cancelada', align: 'right', cell: (m: any) => m.cancelada }, { key: 't', header: 'Tasa', align: 'right', cell: (m: any) => pct(m.tasa_inasistencia) }]} />
          </details></section>
        <section><h2 className="mb-2 text-xl font-semibold">Inasistencias por paciente</h2>
          <ul className="space-y-2">{(() => { const mx = Math.max(1, ...d.frecuencia_por_paciente.map((f: any) => f.pacientes)); return d.frecuencia_por_paciente.map((f: any) => (
            <li key={f.inasistencias} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-2 text-sm"><span>{f.inasistencias === 1 ? '1 inasistencia' : `${f.inasistencias} inasistencias`}</span><span className="h-5 rounded-[4px] bg-fondo"><span className="block h-5 rounded-[4px] bg-accion" style={{ width: `${(f.pacientes / mx) * 100}%`, minWidth: 4 }} /></span><span className="nums text-right font-semibold">{f.pacientes}</span></li>)) })()}</ul>
          <p className="mt-2 text-xs text-tinta-2">Número de pacientes según cuántas inasistencias acumulan. {d.nota_r7}</p><p className="mt-1 text-xs text-tinta-2">{d.variables_no_disponibles}</p></section>
      </div>
    </div>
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
  const { data: b, error } = useFetch<any>(`/lab/bayes?k=${k}`)
  const [corte, setCorte] = useState('2026-10-16')
  const val = useFetch<any>(`/lab/validacion?corte=${corte}&k=${k}`)
  const [soloInfo, setSoloInfo] = useState(false)
  if (error) return <ErrorState msg={error} />
  if (!b) return <LoadingBlock rows={4} what="la estimación" />
  const items = b.items.filter((i: any) => !soloInfo || i.info_insuficiente)
  return (
    <div className="space-y-5">
      <section className="rounded-panel border border-linea bg-fondo p-4">
        <h2 className="text-xl font-semibold">Qué muestra esta estimación</h2>
        <p className="mt-1 text-sm">La tasa histórica de inasistencia es <strong>{pct(b.previa.media_m, 1)}</strong>. Para cada paciente con historial, la estimación combina esa tasa con sus propias inasistencias: si tiene pocas citas registradas, su estimación se acerca al promedio; si tiene muchas, pesa más su propio historial. Hay <strong>{b.pacientes_con_historial}</strong> pacientes con historial y <strong>{b.pacientes_info_insuficiente}</strong> con información insuficiente (menos de 3 citas con resultado). Quien no tiene historial no recibe una estimación individual.</p>
        <p className="mt-2 text-xs text-tinta-2">Es independiente de la marca de riesgo de inasistencia del centro (2 o más en 90 días) y ninguna de las dos altera la prioridad clínica.</p>
      </section>

      <section className="flex flex-wrap items-end gap-4">
        <Field label="Fuerza de la previa (k)" htmlFor="k" className="w-40"><Select id="k" value={k} onChange={e => setK(Number(e.target.value))}>{[5, 10, 20].map(x => <option key={x} value={x}>k = {x}</option>)}</Select></Field>
        <p className="min-w-0 flex-1 basis-80 pb-1 text-sm text-tinta-2">Distribución previa Beta(α = {num(b.previa.alpha, 2)}, β = {num(b.previa.beta, 2)}), con media {pct(b.previa.media_m, 2)}. <em>k es un supuesto metodológico, no un parámetro clínico.</em></p>
      </section>

      <section className="rounded-panel border border-linea p-4"><h2 className="text-xl font-semibold">Validación temporal exploratoria</h2>
        <div className="mt-2"><Field label="Fecha de corte" htmlFor="corte" className="w-48"><TextField id="corte" type="date" value={corte} onChange={e => e.target.value && setCorte(e.target.value)} /></Field></div>
        {val.data && (val.data.valida ? (
          <div className="mt-3 space-y-1 text-sm"><p>Entrenamiento (antes del {corte.split('-').reverse().join('-')}): {val.data.n_entrenamiento} citas. Prueba (desde esa fecha): {val.data.n_prueba} citas con {val.data.inasistencias_prueba} inasistencias.</p>
            <p>Error (Brier) del modelo: <strong>{val.data.brier_modelo.toFixed(4)}</strong>. Error de la tasa histórica simple ({pct(val.data.tasa_base_entrenamiento)}): <strong>{val.data.brier_baseline.toFixed(4)}</strong>. Diferencia relativa: {pct(val.data.mejora_relativa)} ({val.data.mejora_relativa > 0 ? 'el modelo se equivoca menos' : 'sin mejora sobre la tasa simple'}).</p>
            <ul className="list-disc pl-5 text-xs text-tinta-2">{val.data.limitaciones.map((l: string) => <li key={l}>{l}</li>)}</ul></div>
        ) : <p className="mt-3 text-sm text-est-noasistio-fg">{val.data.mensaje} (entrenamiento {val.data.n_entrenamiento}, prueba {val.data.n_prueba}).</p>)}
      </section>

      <section>
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2 className="text-xl font-semibold">Estimación por paciente</h2>
          <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-accion" checked={soloInfo} onChange={e => setSoloInfo(e.target.checked)} />Solo con información insuficiente</label>
          <span className="text-xs text-tinta-2">Gráfico: punto = media estimada, barra = intervalo de credibilidad 95 %, cuadro = tasa observada.</span>
        </div>
        <DataTable rows={items.slice(0, 60)} rowKey={(i: any) => i.paciente_id} caption="Estimación por paciente" maxHeight="28rem"
          card={(i: any) => (<div className="space-y-1 text-sm"><div className="flex items-center justify-between"><strong className="nums">{i.paciente_id}</strong>{i.marca_r7 && <span className="text-xs font-semibold text-est-riesgo-fg">Con riesgo de inasistencia</span>}</div><p className="text-xs text-tinta-2">{i.x} inasistencias en {i.n} citas · observada {pct(i.tasa_empirica)}</p><p>Estimada: <strong>{pct(i.media_posterior)}</strong> (IC 95 %: {pct(i.ic95[0], 0)} a {pct(i.ic95[1], 0)})</p><Intervalo lo={i.ic95[0]} mid={i.media_posterior} hi={i.ic95[1]} emp={i.tasa_empirica} />{i.advertencia && <p className="text-xs text-est-noasistio-fg">{i.advertencia}</p>}</div>)}
          columns={[
            { key: 'p', header: 'Paciente', cell: (i: any) => <strong className="nums">{i.paciente_id}</strong> },
            { key: 'n', header: 'Citas', align: 'right', cell: (i: any) => i.n }, { key: 'x', header: 'Inasist.', align: 'right', cell: (i: any) => i.x },
            { key: 'e', header: 'Observada', align: 'right', cell: (i: any) => pct(i.tasa_empirica) },
            { key: 'm', header: `Estimada (k=${k})`, align: 'right', cell: (i: any) => <strong>{pct(i.media_posterior)}</strong> },
            { key: 'ic', header: 'IC 95 %', align: 'right', cell: (i: any) => `${pct(i.ic95[0], 0)} a ${pct(i.ic95[1], 0)}` },
            { key: 'g', header: 'Gráfico', cell: (i: any) => <Intervalo lo={i.ic95[0]} mid={i.media_posterior} hi={i.ic95[1]} emp={i.tasa_empirica} /> },
            { key: 'r', header: 'Riesgo', cell: (i: any) => (i.marca_r7 ? <span className="text-xs font-semibold text-est-riesgo-fg">Sí</span> : <span className="text-tinta-2">—</span>) },
            { key: 'a', header: 'Aviso', cell: (i: any) => <span className="text-xs text-est-noasistio-fg">{i.advertencia}</span> }]} />
        <p className="mt-2 text-xs text-tinta-2">Se muestran los 60 primeros, ordenados por la estimación más alta.</p>
      </section>
    </div>
  )
}

const NOMBRES: Record<string, string> = { conservador: 'Conservador', base: 'Base', optimista: 'Optimista' }
const CAMPOS: [string, string, number, number][] = [['citas_mes', 'Citas por mes', 0, 1], ['tasa_perdida', 'Tasa de pérdida (cancelación e inasistencia)', 0, 0.01], ['proporcion_elegible', 'Proporción de pérdidas elegibles (60 min o más)', 0, 0.01], ['tasa_recuperacion', 'Tasa de recuperación', 0, 0.01], ['duracion_min', 'Duración promedio (min)', 1, 1]]

function Simulador() {
  const [esc, setEsc] = useState<Record<string, Record<string, number>> | null>(null)
  const [res, setRes] = useState<any>(null)
  const [valor, setValor] = useState('')
  const [err, setErr] = useState('')
  const { busy, run } = useAction()
  const calc = async () => {
    setErr('')
    try { setRes(await api('/lab/simulacion', { method: 'POST', body: { escenarios: esc, valor_hora: valor ? Number(valor) : null } })) } catch (x) { setErr((x as Error).message); throw x }
  }
  useEffect(() => { api<any>('/lab/simulacion', { method: 'POST', body: {} }).then(r => { setRes(r); setEsc(Object.fromEntries(Object.entries(r.escenarios).map(([k, v]: any) => [k, v.parametros]))) }).catch(e => setErr(e.message)) }, [])
  if (err && !res) return <ErrorState msg={err} />
  if (!esc || !res) return <LoadingBlock rows={4} what="el simulador" />
  const set = (s: string, c: string, v: string) => setEsc({ ...esc, [s]: { ...esc[s], [c]: Number(v) } })
  const h6 = res.observado.historial_6_meses, ag = res.observado.agenda_original
  const maxH = Math.max(1, ...Object.values(res.escenarios).map((v: any) => v.horas_recuperables_anio))
  return (
    <div className="space-y-5">
      <section className="rounded-panel border border-linea bg-fondo p-4">
        <div className="mb-1 flex items-center gap-2"><Etiqueta tipo="observado" /><h2 className="text-xl font-semibold">Lo que sí se observó</h2></div>
        <p className="text-sm">Historial de 6 meses: {h6.registros} registros, {h6.no_asistio} inasistencias y {h6.canceladas} cancelaciones ({pct(h6.tasa_cancelacion_o_inasistencia)} de pérdida). Agenda de 3 días: {ag.canceladas} canceladas y {ag.no_asistio} inasistencias de {ag.citas} citas (el desenlace aún es parcial).</p>
      </section>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <section>
          <div className="mb-2 flex items-center gap-2"><Etiqueta tipo="hipotetico" /><h2 className="text-xl font-semibold">Supuestos</h2></div>
          <DataTable rows={CAMPOS} rowKey={c => c[0]} caption="Supuestos por escenario" columns={[
            { key: 'l', header: 'Parámetro', cell: c => c[1] },
            ...Object.keys(esc).map(s => ({ key: s, header: NOMBRES[s] || s, cell: (c: (typeof CAMPOS)[number]) => <><label className="sr-only" htmlFor={`${s}-${c[0]}`}>{c[1]}, escenario {NOMBRES[s] || s}</label><TextField id={`${s}-${c[0]}`} type="number" min={c[2]} max={c[3] < 1 ? 1 : undefined} step={c[3]} className="w-24 !px-2" value={esc[s][c[0]]} onChange={e => set(s, c[0], e.target.value)} /></> }))]} />
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <Field label="Valor por hora, hipotético (CLP, opcional)" htmlFor="vh" className="w-64"><TextField id="vh" type="number" min={0} value={valor} onChange={e => setValor(e.target.value)} placeholder="Vacío: no calcular" /></Field>
            <Button variant="primary" loading={busy} onClick={() => run(calc, 'Escenarios recalculados.')}>Recalcular escenarios</Button>
          </div>
          <p className="mt-2 text-xs text-tinta-2">Estos valores son supuestos que usted puede cambiar, no resultados observados. El valor por hora es hipotético: no es ingreso real.</p>
          {err && <p role="alert" className="mt-2 text-sm text-peligro">{err}</p>}
        </section>
        <section>
          <div className="mb-2 flex items-center gap-2"><Etiqueta tipo="resultado" /><h2 className="text-xl font-semibold">Capacidad potencial recuperable</h2></div>
          <DataTable rows={[['Pérdidas por mes (citas)', 'perdidas_mes'], ['Cupos elegibles por mes', 'cupos_elegibles_mes'], ['Cupos recuperables por mes', 'cupos_recuperables_mes'], ['Horas recuperables por mes', 'horas_recuperables_mes'], ['Cupos recuperables por año', 'cupos_recuperables_anio'], ['Horas recuperables por año', 'horas_recuperables_anio'], ...(valor ? [['Valor hipotético anual (CLP)', 'valor_hipotetico_anio']] : [])] as [string, string][]} rowKey={r => r[1]} caption="Resultados por escenario" columns={[
            { key: 'l', header: 'Resultado', cell: r => r[0] },
            ...Object.keys(res.escenarios).map(s => ({ key: s, header: NOMBRES[s] || s, align: 'right' as const, cell: (r: [string, string]) => <strong>{num(res.escenarios[s][r[1]], r[1] === 'valor_hipotetico_anio' ? 0 : 1)}</strong> }))]} />
          <h3 className="mb-2 mt-4 text-base">Horas recuperables al año</h3>
          <ul className="space-y-2">{Object.entries(res.escenarios).map(([s, v]: any) => (
            <li key={s} className="grid grid-cols-[6.5rem_1fr_4.5rem] items-center gap-2 text-sm"><span>{NOMBRES[s] || s}</span><span className="h-5 rounded-[4px] bg-fondo"><span className="block h-5 rounded-[4px] bg-accion" style={{ width: `${(v.horas_recuperables_anio / maxH) * 100}%`, minWidth: 4 }} /></span><span className="nums text-right font-semibold">{num(v.horas_recuperables_anio, 0)} h</span></li>))}</ul>
          <p className="mt-2 text-xs text-tinta-2">Es capacidad potencial, no atención efectivamente realizada. Una inasistencia no libera cupo.</p>
        </section>
      </div>
    </div>
  )
}

function Metodologia() {
  return (
    <div className="max-w-4xl space-y-4 text-sm">
      <h2 className="text-xl font-semibold">Ficha metodológica</h2>
      <p><strong>Fuente:</strong> historial de asistencia (396 registros ficticios, del 16-06 al 15-12-2026), citas de la agenda y parámetros editables del simulador. No hay datos reales.</p>
      <p><strong>Tasa de inasistencia observada:</strong> inasistencias dividido por (asistencias más inasistencias). Las cancelaciones se informan aparte. No es el 20 % aproximado de horas perdidas del enunciado, que es otro concepto e incluye cancelaciones.</p>
      <p><strong>Estimación bayesiana (Beta-Binomial):</strong> x<sub>i</sub> | p<sub>i</sub> ~ Binomial(n<sub>i</sub>, p<sub>i</sub>); p<sub>i</sub> ~ Beta(α, β) con α = m·k y β = (1−m)·k; posterior Beta(α + x<sub>i</sub>, β + n<sub>i</sub> − x<sub>i</sub>); media (α + x<sub>i</sub>) / (α + β + n<sub>i</sub>). m es la tasa global histórica y k ∈ {'{'}5, 10, 20{'}'} es un supuesto de sensibilidad.</p>
      <p><strong>Horizonte:</strong> solo registros con fecha igual o anterior a la del reloj de la simulación. No se usan datos posteriores.</p>
      <p><strong>Inferencia y simulación:</strong> la estimación infiere a partir de datos observados, con incertidumbre. El simulador proyecta escenarios con supuestos ingresados, sin datos que los respalden.</p>
      <p><strong>Interpretación apropiada:</strong> es un insumo exploratorio para conversar sobre recordatorios y capacidad. No decide quién recibe un cupo, no cambia prioridades clínicas y no es una predicción validada. La marca de riesgo de inasistencia (2 o más en 90 días) es una regla determinista e independiente.</p>
      <details className="rounded-panel border border-linea bg-fondo p-4"><summary className="min-h-9 cursor-pointer py-1.5 font-semibold text-accion">Sección técnica para el evaluador</summary>
        <ul className="mt-2 list-disc space-y-1.5 pl-5">
          <li>Intervalo de credibilidad 95 %: cuantiles 2,5 % y 97,5 % de la posterior Beta, con la beta incompleta regularizada (fracción continua) y bisección; sin SciPy.</li>
          <li>Validación temporal: los parámetros (m, α, β, n<sub>i</sub>, x<sub>i</sub>) se estiman solo con registros anteriores al corte y se evalúan en los posteriores. Brier = media((p̂ − y)²) frente a la tasa global de entrenamiento. Sin fuga temporal. Muestra pequeña: indicativo, no concluyente.</li>
          <li>Los pacientes con menos de 3 citas con resultado se marcan «información insuficiente». Quien no tiene historial no recibe estimación individual.</li>
          <li>Simulador: pérdidas = citas · tasa; elegibles = pérdidas · proporción; recuperables = elegibles · tasa de recuperación; horas = recuperables · duración / 60; anual = 12 · mensual. El valor económico es hipotético si se ingresa.</li>
          <li>Limitaciones: datos ficticios, sin covariables (especialidad, profesional, hora), un solo centro de historial y sin validación clínica.</li>
        </ul></details>
    </div>
  )
}
