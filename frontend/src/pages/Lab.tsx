import { useEffect, useState } from 'react'
import { api, num, pct } from '../api'
import { Bars, ErrorBox, Loading, PageHeader, useAction, useFetch } from '../components/ui'

const ETIQUETA = 'Análisis exploratorio con datos ficticios. No constituye un modelo clínicamente validado.'
type Tab = 'descriptivo' | 'bayes' | 'simulador' | 'metodologia'

export default function Lab() {
  const [tab, setTab] = useState<Tab>('descriptivo')
  const tabs: [Tab, string][] = [['descriptivo', 'Análisis histórico'], ['bayes', 'Estimación bayesiana'], ['simulador', 'Simulador de impacto'], ['metodologia', 'Metodología']]
  return (
    <div>
      <PageHeader lab title="Cupo360 Lab — inteligencia operacional" sub="Módulo complementario e independiente: no modifica la priorización clínica, la elegibilidad ni el orden de asignación de cupos." />
      <p role="note" className="mb-3 rounded-md border border-lab-600 bg-lab-100 px-3 py-2 text-sm font-medium text-lab-700">⚗ {ETIQUETA}</p>
      <div role="tablist" aria-label="Secciones del laboratorio" className="mb-4 flex flex-wrap gap-1 border-b border-lab-100">
        {tabs.map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`-mb-px rounded-t-md border px-3 py-1.5 text-sm ${tab === id ? 'border-lab-600 border-b-white bg-white font-semibold text-lab-700' : 'border-transparent text-slate-600 hover:bg-lab-100'}`}>{l}</button>)}
      </div>
      {tab === 'descriptivo' && <Descriptivo />}
      {tab === 'bayes' && <Bayes />}
      {tab === 'simulador' && <Simulador />}
      {tab === 'metodologia' && <Metodologia />}
    </div>
  )
}

function Descriptivo() {
  const { data: d, error } = useFetch<any>('/lab/descriptivo')
  if (error) return <ErrorBox msg={error} />
  if (!d) return <Loading />
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        {[['Registros', d.total_registros], ['Pacientes distintos', d.pacientes_distintos], ['Asistencias', d.asistencias], ['Inasistencias', d.inasistencias], ['Cancelaciones', d.cancelaciones], ['Pacientes con marca R7', d.pacientes_r7]].map(([l, v]) => (
          <div key={l as string} className="card p-3"><div className="text-xs text-slate-600">{l}</div><div className="text-2xl font-semibold tabular-nums text-lab-700">{v}</div></div>))}
      </div>
      <div className="card p-4">
        <h2 className="font-semibold text-lab-700">Tasa observada de inasistencia: {pct(d.tasa_inasistencia.valor)}</h2>
        <p className="text-sm text-slate-700">= {d.tasa_inasistencia.numerador} no_asistio / ({d.asistencias} asistio + {d.inasistencias} no_asistio) = {d.tasa_inasistencia.numerador}/{d.tasa_inasistencia.denominador}. Las {d.cancelaciones} cancelaciones se informan por separado.</p>
        <p className="mt-1 text-xs text-slate-600">{d.nota_tasa} Referencia: cancelaciones + inasistencias sobre todos los registros = {pct(d.perdida_incl_cancelaciones.valor)} ({d.perdida_incl_cancelaciones.numerador}/{d.perdida_incl_cancelaciones.denominador}).</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-4"><h2 className="mb-3 font-semibold text-lab-700">Distribución temporal (registros por mes)</h2>
          <table className="w-full"><thead><tr>{['Mes', 'Asistió', 'No asistió', 'Cancel.', 'Tasa inasist.'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{d.por_mes.map((m: any) => <tr key={m.mes}><td className="td">{m.mes}</td><td className="td tabular-nums">{m.asistio}</td><td className="td tabular-nums">{m.no_asistio}</td><td className="td tabular-nums">{m.cancelada}</td><td className="td tabular-nums">{pct(m.tasa_inasistencia)}</td></tr>)}</tbody></table>
          <div className="mt-3"><Bars color="bg-lab-600" fmt={v => v.toFixed(1).replace('.', ',') + ' %'} rows={d.por_mes.map((m: any) => ({ label: m.mes, value: (m.tasa_inasistencia || 0) * 100 }))} /></div>
          <p className="mt-2 text-[11px] text-slate-500">Los meses extremos pueden estar incompletos (datos desde 16-06 hasta 15-12).</p></section>
        <section className="card p-4"><h2 className="mb-3 font-semibold text-lab-700">Inasistencias por paciente</h2>
          <Bars color="bg-lab-600" rows={d.frecuencia_por_paciente.map((f: any) => ({ label: `${f.inasistencias} inasist.`, value: f.pacientes }))} />
          <p className="mt-2 text-xs text-slate-600">{d.nota_r7}</p><p className="mt-1 text-xs text-slate-500">{d.variables_no_disponibles}</p></section>
      </div>
    </div>
  )
}

function Intervalo({ lo, mid, hi, emp }: { lo: number; mid: number; hi: number; emp: number }) {
  const w = 160, x = (v: number) => Math.min(w, Math.max(0, v * w))
  return (
    <svg width={w + 8} height="18" role="img" aria-label={`Media posterior ${pct(mid)}, intervalo 95 % ${pct(lo)} a ${pct(hi)}; tasa empírica ${pct(emp)}`}>
      <line x1="4" x2={w + 4} y1="9" y2="9" stroke="#e2e8f0" />
      <line x1={x(lo) + 4} x2={x(hi) + 4} y1="9" y2="9" stroke="#6d28d9" strokeWidth="3" />
      <circle cx={x(mid) + 4} cy="9" r="4" fill="#6d28d9" />
      <rect x={x(emp) + 1} y="4" width="6" height="10" fill="none" stroke="#0f766e" strokeWidth="1.5" />
    </svg>
  )
}

function Bayes() {
  const [k, setK] = useState(10)
  const { data: b, error } = useFetch<any>(`/lab/bayes?k=${k}`)
  const [corte, setCorte] = useState('2026-10-16')
  const val = useFetch<any>(`/lab/validacion?corte=${corte}&k=${k}`)
  const [soloInfo, setSoloInfo] = useState(false)
  if (error) return <ErrorBox msg={error} />
  if (!b) return <Loading />
  const items = b.items.filter((i: any) => !soloInfo || i.info_insuficiente)
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-4 p-4">
        <div><label htmlFor="k" className="block text-xs font-medium text-slate-600">Fuerza de la previa k (supuesto)</label>
          <select id="k" className="input" value={k} onChange={e => setK(Number(e.target.value))}>{[5, 10, 20].map(x => <option key={x} value={x}>k = {x}</option>)}</select></div>
        <p className="max-w-2xl text-sm text-slate-700">Previa Beta(α = {num(b.previa.alpha, 2)}, β = {num(b.previa.beta, 2)}) con media m = {pct(b.previa.media_m, 2)}. <em>k es un supuesto metodológico, no un parámetro clínico.</em> El suavizamiento evita que un paciente con 1–2 observaciones quede en 0 % o 100 %.</p>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={soloInfo} onChange={e => setSoloInfo(e.target.checked)} />Solo con información insuficiente (n &lt; 3)</label>
      </div>
      <div className="card p-4"><h2 className="font-semibold text-lab-700">Validación temporal exploratoria</h2>
        <label htmlFor="corte" className="mr-2 text-xs text-slate-600">Fecha de corte</label>
        <input id="corte" type="date" className="input" value={corte} onChange={e => setCorte(e.target.value)} />
        {val.data && (val.data.valida ? (
          <div className="mt-2 text-sm"><p>Entrenamiento (&lt; {corte}): n = {val.data.n_entrenamiento}. Prueba (≥ {corte}): n = {val.data.n_prueba} con {val.data.inasistencias_prueba} inasistencias.</p>
            <p>Brier modelo bayesiano: <strong>{val.data.brier_modelo.toFixed(4)}</strong> · Brier baseline (tasa histórica {pct(val.data.tasa_base_entrenamiento)}): <strong>{val.data.brier_baseline.toFixed(4)}</strong> · diferencia relativa {pct(val.data.mejora_relativa)} ({val.data.mejora_relativa > 0 ? 'modelo menor error' : 'sin mejora sobre el baseline'}).</p>
            <ul className="mt-1 list-disc pl-5 text-xs text-slate-600">{val.data.limitaciones.map((l: string) => <li key={l}>{l}</li>)}</ul></div>
        ) : <p className="mt-2 text-sm text-amber-800">{val.data.mensaje} (entrenamiento {val.data.n_entrenamiento}, prueba {val.data.n_prueba}).</p>)}
      </div>
      <div className="card overflow-x-auto">
        <div className="border-b border-slate-200 p-3 text-sm"><strong>{b.pacientes_con_historial}</strong> pacientes con historial ({b.pacientes_info_insuficiente} con información insuficiente). Pacientes sin historial no reciben evaluación individual. <span className="text-slate-500">Marca R7 y esta estimación son independientes; ninguna altera la prioridad clínica.</span>
          <div className="mt-1 text-xs text-slate-500">Leyenda gráfico: ● media posterior · barra = intervalo de credibilidad 95 % · □ tasa empírica.</div></div>
        <table className="w-full min-w-[820px]">
          <thead><tr>{['Paciente', 'Obs. (n)', 'Inasist. (x)', 'Tasa empírica', `Media posterior (k=${k})`, 'IC 95 %', 'Gráfico', 'R7', 'Aviso'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>{items.slice(0, 60).map((i: any) => (
            <tr key={i.paciente_id}><td className="td font-medium">{i.paciente_id}</td><td className="td tabular-nums">{i.n}</td><td className="td tabular-nums">{i.x}</td><td className="td tabular-nums">{pct(i.tasa_empirica)}</td><td className="td tabular-nums">{pct(i.media_posterior)}</td>
              <td className="td text-xs tabular-nums">{pct(i.ic95[0], 0)}–{pct(i.ic95[1], 0)}</td><td className="td"><Intervalo lo={i.ic95[0]} mid={i.media_posterior} hi={i.ic95[1]} emp={i.tasa_empirica} /></td>
              <td className="td">{i.marca_r7 ? <strong className="text-rose-800">▲ Sí</strong> : '—'}</td><td className="td text-xs text-amber-800">{i.advertencia}</td></tr>))}</tbody>
        </table>
        <p className="p-2 text-xs text-slate-500">Se muestran los 60 primeros por media posterior descendente.</p>
      </div>
    </div>
  )
}

const NOMBRES: Record<string, string> = { conservador: 'Conservador', base: 'Base', optimista: 'Optimista' }
const CAMPOS: [string, string, number, number][] = [['citas_mes', 'Citas mensuales', 0, 1], ['tasa_perdida', 'Tasa de pérdida (cancelación + inasistencia)', 0, 0.01], ['proporcion_elegible', 'Proporción de pérdidas elegibles (≥ 60 min)', 0, 0.01], ['tasa_recuperacion', 'Tasa hipotética de recuperación', 0, 0.01], ['duracion_min', 'Duración promedio (min)', 1, 1]]

function Simulador() {
  const [esc, setEsc] = useState<Record<string, Record<string, number>> | null>(null)
  const [res, setRes] = useState<any>(null)
  const [valor, setValor] = useState('')
  const [err, setErr] = useState('')
  const { busy, run } = useAction()
  const calc = async (e = esc, v = valor) => {
    setErr('')
    try { setRes(await api('/lab/simulacion', { method: 'POST', body: { escenarios: e, valor_hora: v ? Number(v) : null } })) } catch (x) { setErr((x as Error).message) }
  }
  useEffect(() => { api<any>('/lab/simulacion', { method: 'POST', body: {} }).then(r => { setRes(r); setEsc(Object.fromEntries(Object.entries(r.escenarios).map(([k, v]: any) => [k, v.parametros]))) }) }, [])
  if (!esc || !res) return <Loading />
  const set = (s: string, c: string, v: string) => setEsc({ ...esc, [s]: { ...esc[s], [c]: Number(v) } })
  return (
    <div className="space-y-4">
      <div className="card p-4"><h2 className="font-semibold text-lab-700">Datos observados vs parámetros hipotéticos</h2>
        <p className="text-sm text-slate-700">Observado (historial 6 meses): {res.observado.historial_6_meses.registros} registros, {res.observado.historial_6_meses.no_asistio} no asistió y {res.observado.historial_6_meses.canceladas} canceladas ({pct(res.observado.historial_6_meses.tasa_cancelacion_o_inasistencia)} de pérdida por cancelación o inasistencia). Agenda de 3 días: {res.observado.agenda_original.canceladas} canceladas y {res.observado.agenda_original.no_asistio} inasistencias de {res.observado.agenda_original.citas} citas (desenlace aún parcial).</p>
        <p className="mt-1 text-xs text-slate-600">Los valores de las columnas siguientes son <strong>supuestos editables</strong>, no resultados observados.</p></div>
      <div className="card overflow-x-auto"><table className="w-full min-w-[640px]">
        <thead><tr><th className="th">Parámetro (hipotético)</th>{Object.keys(esc).map(s => <th key={s} className="th">{NOMBRES[s] || s}</th>)}</tr></thead>
        <tbody>{CAMPOS.map(([c, l, min, step]) => <tr key={c}><td className="td">{l}</td>{Object.keys(esc).map(s => <td key={s} className="td"><label className="sr-only" htmlFor={`${s}-${c}`}>{l} — {s}</label><input id={`${s}-${c}`} type="number" min={min} max={step < 1 ? 1 : undefined} step={step} className="input w-28" value={esc[s][c]} onChange={e => set(s, c, e.target.value)} /></td>)}</tr>)}
          <tr><td className="td">Valor hipotético por hora (opcional, CLP)</td><td className="td" colSpan={3}><input aria-label="Valor hipotético por hora" type="number" min={0} className="input w-44" value={valor} onChange={e => setValor(e.target.value)} placeholder="vacío = no calcular" /> <span className="text-xs text-slate-500">Valor hipotético ingresado por usted; no es ingreso real.</span></td></tr></tbody></table>
        <div className="flex items-center gap-3 p-3">{err && <span role="alert" className="text-sm text-rose-700">{err}</span>}<button className="btn-lab" disabled={busy} onClick={() => run(() => calc(), 'Escenarios recalculados.')}>Recalcular escenarios</button></div></div>
      <div className="card overflow-x-auto"><table className="w-full min-w-[640px]">
        <caption className="px-3 py-2 text-left text-sm font-semibold text-lab-700">Resultados de los escenarios (capacidad potencial, no atención efectiva)</caption>
        <thead><tr><th className="th">Resultado</th>{Object.keys(res.escenarios).map(s => <th key={s} className="th">{NOMBRES[s] || s}</th>)}</tr></thead>
        <tbody>{([['Pérdidas mensuales (citas)', 'perdidas_mes'], ['Cupos elegibles / mes', 'cupos_elegibles_mes'], ['Cupos recuperables / mes', 'cupos_recuperables_mes'], ['Horas recuperables / mes', 'horas_recuperables_mes'], ['Cupos recuperables / año', 'cupos_recuperables_anio'], ['Horas recuperables / año', 'horas_recuperables_anio'], ...(valor ? [['Valor hipotético anual (CLP)', 'valor_hipotetico_anio']] : [])] as [string, string][]).map(([l, c]) => (
          <tr key={c}><td className="td">{l}</td>{Object.entries(res.escenarios).map(([s, v]: any) => <td key={s} className="td tabular-nums font-medium">{num(v[c], c === 'valor_hipotetico_anio' ? 0 : 1)}</td>)}</tr>))}</tbody></table></div>
      <div className="card p-4"><h2 className="mb-3 font-semibold text-lab-700">Horas recuperables al año por escenario</h2>
        <Bars color="bg-lab-600" fmt={v => num(v, 0) + ' h'} rows={Object.entries(res.escenarios).map(([s, v]: any) => ({ label: NOMBRES[s] || s, value: v.horas_recuperables_anio }))} />
        <ul className="mt-3 list-disc pl-5 text-xs text-slate-600">{res.formulas.map((f: string) => <li key={f}>{f}</li>)}<li>{res.supuestos}</li></ul></div>
    </div>
  )
}

function Metodologia() {
  return (
    <div className="card space-y-3 p-4 text-sm text-slate-700">
      <h2 className="font-semibold text-lab-700">Ficha metodológica</h2>
      <p><strong>Fuente:</strong> historial_asistencia.csv (396 registros ficticios, 16-06 a 15-12-2026), citas de la agenda y parámetros editables del simulador. No hay datos reales.</p>
      <p><strong>Tasa de inasistencia observada:</strong> no_asistio / (asistio + no_asistio). Las cancelaciones se informan aparte. No es el ≈ 20 % de horas perdidas del enunciado (otro concepto, incluye cancelaciones).</p>
      <p><strong>Estimación bayesiana (Beta-Binomial):</strong> x<sub>i</sub> | p<sub>i</sub> ~ Binomial(n<sub>i</sub>, p<sub>i</sub>); p<sub>i</sub> ~ Beta(α, β) con α = m·k, β = (1−m)·k; posterior Beta(α + x<sub>i</sub>, β + n<sub>i</sub> − x<sub>i</sub>); media (α + x<sub>i</sub>)/(α + β + n<sub>i</sub>). m es la tasa global histórica; k ∈ {'{'}5, 10, 20{'}'} es un supuesto de sensibilidad.</p>
      <p><strong>Horizonte:</strong> solo registros con fecha ≤ fecha de referencia del reloj de simulación; no se usan datos posteriores.</p>
      <p><strong>Inferencia vs simulación:</strong> la estimación bayesiana infiere a partir de datos observados (con incertidumbre); el simulador proyecta escenarios con supuestos ingresados, sin datos que los respalden.</p>
      <p><strong>Interpretación apropiada:</strong> insumo exploratorio para conversar sobre recordatorios y capacidad. No decide quién recibe un cupo, no cambia prioridades clínicas y no es una predicción validada. La marca oficial R7 (≥ 2 inasistencias en 90 días) es una regla determinista independiente.</p>
      <details className="rounded border border-lab-100 bg-lab-50 p-3"><summary className="cursor-pointer font-medium text-lab-700">Sección técnica (evaluador)</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Intervalo de credibilidad 95 %: cuantiles 2,5 % y 97,5 % de la posterior Beta, calculados con la beta incompleta regularizada (fracción continua) y bisección; sin SciPy.</li>
          <li>Validación temporal: parámetros (m, α, β, n<sub>i</sub>, x<sub>i</sub>) estimados solo con registros anteriores al corte; evaluación en registros posteriores; Brier = media((p̂ − y)²) frente al baseline de tasa global de entrenamiento. Sin fuga temporal. Muestra pequeña: indicativo, no concluyente.</li>
          <li>Pacientes con n &lt; 3 se marcan «información insuficiente»; los pacientes sin historial no reciben estimación individual.</li>
          <li>Simulador: pérdidas = citas·tasa; elegibles = pérdidas·proporción; recuperables = elegibles·tasa_rec; horas = recuperables·duración/60; anual = 12·mensual. Una inasistencia no libera cupo; el valor económico es hipotético si se ingresa.</li>
          <li>Limitaciones: datos ficticios, sin covariables (especialidad, profesional, hora), un solo centro de historial, sin validación clínica.</li>
        </ul></details>
    </div>
  )
}
