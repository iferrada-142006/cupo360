import { useEffect, useRef, useState } from 'react'
import { CalendarCheck, CalendarDays, CalendarPlus, Check, CircleAlert, Clock, Hourglass, Lock, Search, SearchX, UserRound } from 'lucide-react'
import { api, ApiError } from '../api'
import { Button, DateField, ErrorState, Field, LoadingBlock, RiskBadge, SegmentedControl, Select, TextField, cx } from './kit'
import { SidePanel } from './overlays'
import { useApp, useDebounced, useDevolverFoco } from './ui'
import { cerrarAgendar, abrirAgendar, go } from '../lib/nav'
import { fmtDia } from '../lib/fmt'
import { Ficha, diaHora, diaLargo, fechaLarga, sumarDias, tipoLabel, useGet, useHashQuery } from './AgendarUtil'

type Hora = { inicio: string; fin?: string; profesional_id: string; box: string }
type Sel = Hora & { origen: 'sugerida' | 'hueco' }
type Opciones = {
  especialidades: { codigo: string; nombre: string }[]
  tipos_consulta: { codigo: string; valor: string }[]
  profesionales: { id: string; especialidad_codigo: string; especialidad: string; box: string }[]
  horario: string
}
type Horas = { items: (Hora & { texto: string })[]; espera: { n: number; primera: string | null }; horario: string }
type Conflicto = { codigo: string; mensaje: string; alternativa?: string; espera?: { n: number; primera: string | null }; cupo_id?: number }
type Exito = { id: string; inicio: string; resumen: string; espera_cerrada_id: number | null }
type Pre = { ap?: string; ae?: string; apr?: string; ab?: string; ai?: string }

const BTN = 'min-h-[44px]'
const HORARIO = 'Atención: lunes a viernes, 09:00–12:00 y 14:00–15:30.'
const PASOS = ['¿Quién?', '¿Qué y cuándo?', 'Revisar y agendar']

/** Anfitrión del panel (se monta en el shell y lee la URL). */
export default function AgendarPanel() {
  const q = useHashQuery()
  const open = q.get('agendar') === '1'
  const { puedeOperar } = useApp()
  const wasOpen = useRef(false)
  const snap = useRef<{ key: number; pre: Pre }>({ key: 0, pre: {} })
  const [, force] = useState(0)
  if (open && !wasOpen.current) {
    snap.current = { key: snap.current.key + 1, pre: { ap: q.get('ap') || undefined, ae: q.get('ae') || undefined, apr: q.get('apr') || undefined, ab: q.get('ab') || undefined, ai: q.get('ai') || undefined } }
  }
  wasOpen.current = open
  useDevolverFoco(open)
  const otra = () => { abrirAgendar(); snap.current = { key: snap.current.key + 1, pre: {} }; force(n => n + 1) }
  const dirtyRef = useRef(false)
  const [confirmar, setConfirmar] = useState(false)
  useEffect(() => { if (!open) { setConfirmar(false); dirtyRef.current = false } }, [open])
  const pedirCerrar = () => { if (dirtyRef.current) setConfirmar(true); else cerrarAgendar() }
  return (
    <SidePanel open={open} onClose={pedirCerrar} width="md:w-[480px]" title="Agendar hora" subtitle="Sin salir de la agenda: quién, qué y cuándo.">
      {open && (puedeOperar
        ? <Flujo key={snap.current.key} pre={snap.current.pre} onOtra={otra} dirtyRef={dirtyRef} confirmar={confirmar} onSeguir={() => setConfirmar(false)} />
        : <SoloLectura />)}
    </SidePanel>
  )
}

function SoloLectura() {
  return (
    <div className="rounded-panel border border-linea bg-fondo p-4 text-base" role="note">
      <p className="flex items-center gap-2 font-semibold"><Lock className="h-5 w-5" aria-hidden />Tu perfil es de solo lectura</p>
      <p className="mt-2 text-tinta-2">La jefa del centro puede ver la agenda, pero no agendar horas. Para agendar, cambia al perfil de secretaria desde el menú de perfil.</p>
      <Button className={cx('mt-4', BTN)} onClick={cerrarAgendar}>Cerrar</Button>
    </div>
  )
}

function Flujo({ pre, onOtra, dirtyRef, confirmar, onSeguir }: { pre: Pre; onOtra: () => void; dirtyRef: React.MutableRefObject<boolean>; confirmar: boolean; onSeguir: () => void }) {
  const { ahora, refresh } = useApp()
  const hoy = ahora.slice(0, 10)
  const opc = useGet<Opciones>('/agendar/opciones')
  const [paciente, setPaciente] = useState<string | null>(pre.ap ? pre.ap.toUpperCase() : null)
  const [paso, setPaso] = useState<1 | 2 | 3 | 4>(1)
  const [esp, setEsp] = useState<string>(pre.ae || '')
  const [tipo, setTipo] = useState<'1' | '2'>('1')
  const [tipoTocado, setTipoTocado] = useState(false)
  const [sel, setSel] = useState<Sel | null>(null)
  const [verMas, setVerMas] = useState(false)
  const [dia, setDia] = useState('')
  const [conflicto, setConflicto] = useState<Conflicto | null>(null)
  const [seguirIgual, setSeguirIgual] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [exito, setExito] = useState<Exito | null>(null)
  const [fallo, setFallo] = useState<string | null>(null)
  const titulo = useRef<HTMLHeadingElement>(null)
  const prefilled = useRef(false)

  const fichaR = useGet<Ficha>(paciente ? `/fichas/persona/${paciente}` : null)
  const ficha = fichaR.data

  // Prellenado desde un hueco de la agenda: profesional → especialidad, y la hora queda elegida.
  useEffect(() => {
    if (!opc.data || prefilled.current) return
    prefilled.current = true
    const prof = pre.apr ? opc.data.profesionales.find(p => p.id === pre.apr) : undefined
    if (prof && !esp) setEsp(prof.especialidad_codigo)
    if (pre.ai && pre.apr) setSel({ inicio: pre.ai, profesional_id: pre.apr, box: pre.ab || prof?.box || '', origen: 'hueco' })
  }, [opc.data]) // eslint-disable-line react-hooks/exhaustive-deps

  // Persona ya viene puesta: salta al paso 2 en cuanto se confirma que existe.
  const saltado = useRef(false)
  useEffect(() => { if (pre.ap && ficha && !saltado.current) { saltado.current = true; setPaso(2) } }, [ficha]) // eslint-disable-line react-hooks/exhaustive-deps
  // Si la persona espera una especialidad, queda preseleccionada.
  const esperaAplicada = useRef(false)
  useEffect(() => {
    if (!ficha || esperaAplicada.current || esp) return
    esperaAplicada.current = true
    const e = ficha.espera.find(x => x.estado === 'vigente')
    if (e) setEsp(e.especialidad_codigo)
  }, [ficha]) // eslint-disable-line react-hooks/exhaustive-deps
  // Control si ya se atendió antes en esa especialidad (se puede cambiar).
  useEffect(() => {
    if (tipoTocado || !ficha || !esp || !opc.data) return
    const nombre = opc.data.especialidades.find(e => e.codigo === esp)?.nombre
    setTipo(ficha.citas.some(c => c.especialidad === nombre && c.estado === 'atendida') ? '2' : '1')
  }, [esp, ficha, opc.data, tipoTocado])

  const espNombre = opc.data?.especialidades.find(e => e.codigo === esp)?.nombre || ''
  dirtyRef.current = !!sel && paso < 4

  // Foco al título del paso cuando cambia el paso.
  useEffect(() => { if (paso > 1) titulo.current?.focus() }, [paso])

  const tresQ = paciente && esp && paso === 2 ? `/agendar/horas?especialidad=${esp}&paciente_id=${paciente}&limite=3&hasta=${sumarDias(hoy, 28)}` : null
  const tres = useGet<Horas>(tresQ)
  const diaQ = paciente && esp && paso === 2 && verMas && dia ? `/agendar/horas?especialidad=${esp}&paciente_id=${paciente}&desde=${dia}&hasta=${dia}&limite=60` : null
  const delDia = useGet<Horas>(diaQ)
  useEffect(() => { if (verMas && !dia) setDia(sel?.inicio.slice(0, 10) || tres.data?.items[0]?.inicio.slice(0, 10) || hoy) }, [verMas, tres.data]) // eslint-disable-line react-hooks/exhaustive-deps

  const elegir = (h: Hora) => { setSel({ ...h, origen: 'sugerida' }); setConflicto(null); setFallo(null) }
  const mismo = (h: Hora) => !!sel && sel.inicio === h.inicio && sel.profesional_id === h.profesional_id
  const cambiarEsp = (v: string) => { setEsp(v); setSel(null); setVerMas(false); setDia('') }

  const enviar = async (override?: Sel, conMotivo?: string) => {
    const s = override || sel
    if (!s || !paciente || enviando) return
    setEnviando(true); setFallo(null)
    try {
      const r = await api<Exito>('/agendar', { method: 'POST', body: { paciente_id: paciente, profesional_id: s.profesional_id, inicio: s.inicio, box: s.box || undefined, tipo_consulta_codigo: tipo, motivo_espera: conMotivo || undefined } })
      setExito(r); setConflicto(null); setPaso(4); refresh()
    } catch (e) {
      const err = e as ApiError
      if (err.status === 409) {
        setConflicto({ codigo: err.code, mensaje: err.message, alternativa: err.data?.alternativa, espera: err.data?.espera, cupo_id: err.data?.cupo_id })
        if (err.code === 'hay_espera') setSeguirIgual(false)
        if (override) setSel(override)
        refresh()
      } else setFallo(err.message || 'No se pudo agendar. Revisa tu conexión e inténtalo de nuevo.')
    } finally { setEnviando(false) }
  }
  const usarAlternativa = () => { if (sel && conflicto?.alternativa) { const n = { ...sel, inicio: conflicto.alternativa, origen: 'sugerida' as const }; setSel(n); setConflicto(null); enviar(n) } }

  const resumen = sel && paciente ? `${paciente}, ${espNombre}, ${diaHora(sel.inicio)}${sel.box ? `, box ${sel.box}` : ''}, ${sel.profesional_id}` : ''

  return (
    <div className="flex min-h-full flex-col">
      {paso < 4 && <Indicador paso={paso} />}
      <div className="flex-1">
        {paso === 1 && <PasoQuien paciente={paciente} ficha={ficha} cargando={fichaR.loading} errorFicha={fichaR.error} onElegir={setPaciente} onLimpiar={() => setPaciente(null)} onSiguiente={() => setPaso(2)} />}
        {paso === 2 && (
          <section aria-labelledby="t-paso">
            <h3 id="t-paso" ref={titulo} tabIndex={-1} className="mb-3 text-xl font-semibold outline-none">¿Qué y cuándo?</h3>
            <p className="mb-3 flex flex-wrap items-center gap-2 text-sm"><UserRound className="h-4 w-4" aria-hidden /><strong className="nums">{paciente}</strong>
              <button type="button" className="min-h-[44px] rounded-control px-2 font-semibold text-accion underline" onClick={() => setPaso(1)}>Cambiar persona</button></p>
            {opc.error && <ErrorState msg={opc.error.message} onRetry={opc.retry} />}
            {opc.loading && <LoadingBlock what="las especialidades" rows={2} />}
            {opc.data && (
              <div className="space-y-4">
                <Field label="Especialidad" htmlFor="ag-esp">
                  <Select id="ag-esp" value={esp} onChange={e => cambiarEsp(e.target.value)}>
                    <option value="">Elige una especialidad</option>
                    {opc.data.especialidades.map(e => <option key={e.codigo} value={e.codigo}>{e.nombre}</option>)}
                  </Select>
                </Field>
                {ficha?.espera.some(x => x.estado === 'vigente' && x.especialidad_codigo === esp) && <p className="text-sm text-tinta-2">Esta persona espera hora de {espNombre}: por eso la elegimos.</p>}
                <div>
                  <p id="ag-tipo" className="mb-1 text-xs font-semibold text-tinta-2">Tipo de consulta</p>
                  <SegmentedControl label="Tipo de consulta" value={tipo} onChange={v => { setTipo(v); setTipoTocado(true) }}
                    options={opc.data.tipos_consulta.map(t => ({ id: t.codigo as '1' | '2', label: tipoLabel(t.valor) }))} />
                </div>
                <p className="flex items-start gap-2 text-sm text-tinta-2"><Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{HORARIO}</p>
                {!esp && <p className="rounded-control bg-fondo p-3 text-sm text-tinta-2">Elige una especialidad y te proponemos las primeras horas libres.</p>}
                {esp && (
                  <div>
                    <h4 className="mb-2 text-base font-semibold">{verMas ? 'Elige un día y una hora' : 'Las primeras horas libres'}</h4>
                    {sel?.origen === 'hueco' && (
                      <ul className="mb-2"><li><HoraBtn h={sel} activa={mismo(sel)} onClick={() => setSel(sel)} etiqueta="Hora que elegiste en la agenda" /></li></ul>
                    )}
                    {tres.loading && <LoadingBlock what="las horas" rows={3} />}
                    {tres.error && <ErrorState msg={tres.error.message} onRetry={tres.retry} />}
                    {tres.data && tres.data.items.length === 0 && <p className="rounded-control bg-fondo p-3 text-sm">No hay horas libres de {espNombre} en las próximas 4 semanas. Prueba con otra especialidad o revisa «Ver más horas».</p>}
                    {tres.data && tres.data.items.length > 0 && (
                      <ul className="space-y-2">
                        {tres.data.items.filter(h => !(sel?.origen === 'hueco' && mismo(h))).map(h => <li key={h.inicio + h.profesional_id}><HoraBtn h={h} activa={mismo(h)} onClick={() => elegir(h)} /></li>)}
                      </ul>
                    )}
                    <Button variant="secondary" className={cx('mt-3', BTN)} aria-expanded={verMas} icon={<CalendarDays className="h-4 w-4" aria-hidden />} onClick={() => setVerMas(v => !v)}>{verMas ? 'Ocultar calendario' : 'Ver más horas'}</Button>
                    {verMas && (
                      <div className="mt-3 rounded-panel border border-linea p-3">
                        <Field label="Día" htmlFor="ag-dia" hint="Elige cualquier día de las próximas 8 semanas.">
                          <DateField id="ag-dia" value={dia} min={hoy} max={sumarDias(hoy, 56)} onChange={e => setDia(e.target.value)} />
                        </Field>
                        <div className="mt-3" aria-live="polite">
                          {delDia.loading && dia && <LoadingBlock what="las horas del día" rows={2} />}
                          {delDia.error && <ErrorState msg={delDia.error.message} onRetry={delDia.retry} />}
                          {delDia.data && delDia.data.items.length === 0 && <p className="text-sm text-tinta-2">No quedan horas libres el {diaLargo(dia)}. Prueba con otro día (se atiende de lunes a viernes).</p>}
                          {delDia.data && delDia.data.items.length > 0 && (
                            <>
                              <p className="mb-2 text-sm font-semibold">{diaLargo(dia)}</p>
                              <ul className="grid grid-cols-2 gap-2">
                                {delDia.data.items.map(h => (
                                  <li key={h.inicio + h.profesional_id}>
                                    <button type="button" aria-pressed={mismo(h)} onClick={() => elegir(h)}
                                      className={cx('flex min-h-[44px] w-full flex-col items-start justify-center rounded-control border px-3 text-left text-sm', mismo(h) ? 'border-petroleo bg-petroleo text-white' : 'border-borde-control bg-superficie hover:bg-fondo')}>
                                      <span className="nums font-semibold">{h.inicio.slice(11, 16)}</span>
                                      <span className={cx('text-xs', mismo(h) ? 'text-white' : 'text-tinta-2')}>box {h.box} · {h.profesional_id}</span>
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        )}
        {paso === 3 && sel && (
          <section aria-labelledby="t-paso">
            <h3 id="t-paso" ref={titulo} tabIndex={-1} className="mb-3 text-xl font-semibold outline-none">Revisar y agendar</h3>
            <p className="rounded-panel border border-linea bg-fondo p-4 text-base" data-testid="resumen">Vas a agendar a <strong>{resumen}</strong>. Tipo de consulta: {tipoLabel(opc.data?.tipos_consulta.find(t => t.codigo === tipo)?.valor || '')}.</p>
            {ficha && <p className="mt-2 text-sm text-tinta-2">{ficha.riesgo.marca ? ficha.riesgo.frase : ''}</p>}
            {fallo && <div role="alert" className="mt-3 flex gap-2 rounded-panel border border-peligro/40 bg-peligro-fondo p-3 text-sm text-peligro"><CircleAlert className="h-5 w-5 shrink-0" aria-hidden />{fallo}</div>}
            {conflicto && <ConflictoView c={conflicto} sel={sel} paciente={paciente!} espNombre={espNombre} seguirIgual={seguirIgual} setSeguirIgual={setSeguirIgual} motivo={motivo} setMotivo={setMotivo}
              enviando={enviando} onAlternativa={usarAlternativa} onCambiar={() => { setConflicto(null); setPaso(2) }} onIgual={() => enviar(undefined, motivo.trim())} />}
          </section>
        )}
        {paso === 4 && exito && (
          <section aria-labelledby="t-paso" className="text-center">
            <span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-est-llego-bg text-accion"><CalendarCheck className="h-7 w-7" aria-hidden /></span>
            <h3 id="t-paso" ref={titulo} tabIndex={-1} className="text-xl font-semibold outline-none" role="status">Hora agendada</h3>
            <p className="nums mt-1 text-3xl font-semibold" data-testid="codigo-cita">{exito.id}</p>
            <p className="mt-2 text-base">{exito.resumen}</p>
            {exito.espera_cerrada_id !== null && <p className="mt-3 flex items-center justify-center gap-2 rounded-control bg-est-llego-bg p-3 text-sm font-semibold text-est-llego-fg"><Check className="h-4 w-4" aria-hidden />Se cerró su espera de {ficha?.espera.find(e => e.id === exito.espera_cerrada_id)?.especialidad || espNombre}.</p>}
          </section>
        )}
      </div>
      <Pie paso={paso} paciente={paciente} sel={sel} esp={esp} enviando={enviando} hayConflictoEspera={conflicto?.codigo === 'hay_espera'} confirmar={confirmar} onSeguir={onSeguir}
        onSiguiente={() => setPaso(p => (Math.min(3, p + 1) as 1 | 2 | 3))} onAtras={() => { setConflicto(null); setPaso(p => (Math.max(1, p - 1) as 1 | 2 | 3)) }}
        onAgendar={() => enviar()} onVer={() => exito && go('hoy', { dia: exito.inicio.slice(0, 10), cita: exito.id })} onOtra={onOtra} />
    </div>
  )
}

function Indicador({ paso }: { paso: 1 | 2 | 3 | 4 }) {
  return (
    <ol className="mb-4 flex items-center gap-2" aria-label="Pasos para agendar">
      {PASOS.map((p, i) => {
        const n = i + 1, hecho = n < paso, actual = n === paso
        return (
          <li key={p} aria-current={actual ? 'step' : undefined} className="flex min-w-0 flex-1 items-center gap-2">
            <span className={cx('nums flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold', actual ? 'bg-petroleo text-white' : hecho ? 'bg-accion text-white' : 'bg-linea text-tinta')}>{hecho ? <Check className="h-4 w-4" aria-hidden /> : n}</span>
            <span className={cx('text-sm leading-tight', actual ? 'font-semibold text-tinta' : 'text-tinta-2')}><span className="sr-only">Paso {n} de 3: </span>{p}</span>
          </li>
        )
      })}
    </ol>
  )
}

function HoraBtn({ h, activa, onClick, etiqueta }: { h: Hora; activa: boolean; onClick: () => void; etiqueta?: string }) {
  return (
    <button type="button" aria-pressed={activa} onClick={onClick}
      className={cx('flex min-h-[44px] w-full items-start gap-3 rounded-control border p-3 text-left text-base', activa ? 'border-petroleo bg-petroleo text-white' : 'border-borde-control bg-superficie hover:bg-fondo')}>
      <span className="mt-0.5 shrink-0">{activa ? <Check className="h-5 w-5" aria-hidden /> : <Clock className="h-5 w-5" aria-hidden />}</span>
      <span>
        {etiqueta && <span className={cx('block text-xs font-semibold', activa ? 'text-white' : 'text-tinta-2')}>{etiqueta}</span>}
        <span className="font-semibold">{diaLargo(h.inicio)}, {h.inicio.slice(11, 16)}</span>
        <span className="block text-sm">{h.box ? `Box ${h.box} · ` : ''}{h.profesional_id}</span>
      </span>
    </button>
  )
}

function PasoQuien({ paciente, ficha, cargando, errorFicha, onElegir, onLimpiar, onSiguiente }: {
  paciente: string | null; ficha: Ficha | null; cargando: boolean; errorFicha: ApiError | null; onElegir: (id: string) => void; onLimpiar: () => void; onSiguiente: () => void
}) {
  const { ahora } = useApp()
  const [texto, setTexto] = useState('')
  const dq = useDebounced(texto.trim(), 200)
  const [res, setRes] = useState<{ q: string; ids: string[] } | null>(null)
  const [activo, setActivo] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const sigue = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (!paciente) input.current?.focus() }, [paciente])
  useEffect(() => { if (ficha) sigue.current?.focus() }, [ficha])
  useEffect(() => {
    if (dq.length < 2) { setRes(null); return }
    let vivo = true
    api<{ resultados: { tipo: string; id: string }[] }>(`/buscar?q=${encodeURIComponent(dq)}`).then(r => vivo && (setRes({ q: dq, ids: r.resultados.filter(x => x.tipo === 'persona').map(x => x.id) }), setActivo(0))).catch(() => vivo && setRes({ q: dq, ids: [] }))
    return () => { vivo = false }
  }, [dq])
  const elegir = (id: string) => { onElegir(id); setTexto(''); setRes(null) }
  const onKey = (e: React.KeyboardEvent) => {
    const n = res?.ids.length || 0
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); setActivo(a => (a + 1) % n) }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); setActivo(a => (a - 1 + n) % n) }
    else if (e.key === 'Enter') {
      e.preventDefault()
      if (n && res!.q === texto.trim()) elegir(res!.ids[activo])
      else if (/^PAC-\d+$/i.test(texto.trim())) elegir(texto.trim().toUpperCase())
    }
  }
  const proximas = ficha ? ficha.citas.filter(c => ['agendada', 'confirmada', 'llego'].includes(c.estado) && c.inicio >= ahora).sort((a, b) => a.inicio.localeCompare(b.inicio)) : []
  const sinResultado = res && res.q === texto.trim() && res.ids.length === 0 && dq.length >= 2
  return (
    <section aria-labelledby="t-paso">
      <h3 id="t-paso" className="mb-3 text-xl font-semibold">¿Quién?</h3>
      {!paciente && (
        <>
          <Field label="Código de la persona" htmlFor="ag-pac" hint="Escribe el código, por ejemplo PAC-014. Elige con las flechas y Enter.">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tinta-2" aria-hidden />
              <TextField ref={input} id="ag-pac" className="pl-9" role="combobox" aria-expanded={!!res?.ids.length} aria-controls="ag-pac-lista" aria-autocomplete="list"
                aria-activedescendant={res?.ids.length ? `ag-pac-${activo}` : undefined} autoComplete="off" placeholder="PAC-014" value={texto} onChange={e => setTexto(e.target.value)} onKeyDown={onKey} />
            </div>
          </Field>
          <ul id="ag-pac-lista" role="listbox" aria-label="Personas encontradas" className="mt-2 space-y-1">
            {res?.q === texto.trim() && res.ids.map((id, i) => (
              <li key={id} id={`ag-pac-${i}`} role="option" aria-selected={i === activo} onClick={() => elegir(id)} onMouseMove={() => setActivo(i)}
                className={cx('nums flex min-h-[44px] w-full cursor-pointer items-center gap-2 rounded-control border px-3 text-left text-base font-semibold', i === activo ? 'border-petroleo bg-fondo' : 'border-linea')}><UserRound className="h-4 w-4" aria-hidden />{id}</li>
            ))}
          </ul>
          {sinResultado && (
            <p role="status" className="mt-3 flex items-start gap-2 rounded-control bg-fondo p-3 text-sm"><SearchX className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />No encontramos a «{texto.trim().toUpperCase()}». Revisa el código. Desde aquí no se crean personas nuevas.</p>
          )}
        </>
      )}
      {paciente && cargando && <LoadingBlock what="los datos de la persona" rows={3} />}
      {paciente && errorFicha && (
        <div role="alert" className="rounded-panel border border-peligro/40 bg-peligro-fondo p-3 text-sm text-peligro">
          <p>{errorFicha.status === 404 ? `No encontramos a ${paciente}. Revisa el código. Desde aquí no se crean personas nuevas.` : errorFicha.message}</p>
          <Button className={cx('mt-2', BTN)} onClick={onLimpiar}>Buscar otra persona</Button>
        </div>
      )}
      {paciente && ficha && (
        <div className="rounded-panel border border-linea p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="nums text-3xl font-semibold" data-testid="persona-elegida">{ficha.paciente_id}</p>
            {ficha.riesgo.marca && <RiskBadge riesgo={{ ...ficha.riesgo, explicacion: ficha.riesgo.frase }} />}
            <button type="button" onClick={onLimpiar} className="ml-auto min-h-[44px] rounded-control px-2 text-sm font-semibold text-accion underline">Cambiar</button>
          </div>
          <p className="mt-1 text-sm text-tinta-2">{ficha.riesgo.frase}</p>
          <dl className="mt-3 space-y-2 text-sm">
            <div><dt className="font-semibold">Próximas citas</dt><dd className="text-tinta-2">{proximas.length === 0 ? 'No tiene citas próximas.' : proximas.slice(0, 4).map(c => `${c.especialidad}, ${fmtDia(c.inicio)} ${c.inicio.slice(11, 16)}`).join(' · ')}</dd></div>
            <div><dt className="font-semibold">Lista de espera</dt><dd className="text-tinta-2">{ficha.espera.filter(e => e.estado === 'vigente').length === 0 ? 'No está esperando ninguna especialidad.' : ficha.espera.filter(e => e.estado === 'vigente').map(e => `Espera ${e.especialidad} desde el ${e.desde_texto} (prioridad ${e.prioridad.toLowerCase()})`).join(' · ')}</dd></div>
          </dl>
          <Button ref={sigue} variant="primary" className={cx('mt-4 w-full', BTN)} onClick={onSiguiente}>Continuar con {ficha.paciente_id}</Button>
        </div>
      )}
      {!paciente && <p className="mt-4 text-sm text-tinta-2"><Hourglass className="mr-1 inline h-4 w-4" aria-hidden />Si la persona espera una especialidad, la dejamos elegida en el paso siguiente.</p>}
    </section>
  )
}

function ConflictoView({ c, sel, paciente, espNombre, seguirIgual, setSeguirIgual, motivo, setMotivo, enviando, onAlternativa, onCambiar, onIgual }: {
  c: Conflicto; sel: Sel; paciente: string; espNombre: string; seguirIgual: boolean; setSeguirIgual: (v: boolean) => void; motivo: string; setMotivo: (v: string) => void
  enviando: boolean; onAlternativa: () => void; onCambiar: () => void; onIgual: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.focus() }, [c])
  const seOcupo = sel.origen === 'sugerida' && (c.codigo === 'conflicto_box' || c.codigo === 'conflicto_profesional')
  if (c.codigo === 'hay_espera') {
    return (
      <div ref={ref} tabIndex={-1} role="alert" className="mt-3 rounded-panel border border-est-agendada-fg/40 bg-est-agendada-bg p-4 text-base text-tinta outline-none">
        <p className="flex items-start gap-2 font-semibold"><Hourglass className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />{c.mensaje || `Hay ${c.espera?.n} personas esperando ${espNombre}. La primera es ${c.espera?.primera}.`}</p>
        <p className="mt-2 text-sm">Antes de dar esta hora a {paciente}, puedes ofrecerla a quien espera: se llama en orden desde Llamadas.</p>
        {!seguirIgual ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" className={BTN} onClick={() => go('llamadas')}>Ofrecer a la lista de espera</Button>
            <Button className={BTN} onClick={() => setSeguirIgual(true)}>Continuar igual</Button>
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            <Field label="Motivo breve (obligatorio)" htmlFor="ag-motivo" hint="Por qué se agenda sin ofrecerla antes a la lista de espera.">
              <TextField id="ag-motivo" autoFocus value={motivo} maxLength={200} onChange={e => setMotivo(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && motivo.trim()) onIgual() }} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" className={BTN} disabled={!motivo.trim()} loading={enviando} onClick={onIgual}>Agendar igual</Button>
              <Button className={BTN} onClick={() => setSeguirIgual(false)}>Volver</Button>
            </div>
            {!motivo.trim() && <p className="text-xs text-tinta-2">Escribe el motivo para poder continuar.</p>}
          </div>
        )}
      </div>
    )
  }
  if (c.codigo === 'cupo_liberado') {
    return (
      <div ref={ref} tabIndex={-1} role="alert" className="mt-3 rounded-panel border border-cupo-borde/60 bg-cupo p-4 text-base text-cupo-fg outline-none">
        <p className="flex items-start gap-2 font-semibold"><CalendarPlus className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />{c.mensaje}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {c.cupo_id !== undefined && <Button variant="primary" className={BTN} onClick={() => go('llamadas', { cupo: c.cupo_id })}>Ir a ofrecerla en Llamadas</Button>}
          <Button className={BTN} onClick={onCambiar}>Elegir otra hora</Button>
        </div>
      </div>
    )
  }
  return (
    <div ref={ref} tabIndex={-1} role="alert" className="mt-3 rounded-panel border border-peligro/40 bg-peligro-fondo p-4 text-base text-tinta outline-none">
      <p className="flex items-start gap-2 font-semibold text-peligro"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden /><span>{seOcupo && 'Mientras agendabas, esa hora se ocupó. '}{c.mensaje}</span></p>
      <div className="mt-3 flex flex-wrap gap-2">
        {c.alternativa && <Button variant="primary" className={BTN} loading={enviando} onClick={onAlternativa}>Usar la hora más cercana ({c.alternativa.slice(0, 10) === sel.inicio.slice(0, 10) ? c.alternativa.slice(11, 16) : `${fechaLarga(c.alternativa)}, ${c.alternativa.slice(11, 16)}`})</Button>}
        <Button className={BTN} onClick={onCambiar}>Elegir otra hora</Button>
      </div>
    </div>
  )
}

function Pie({ paso, paciente, sel, esp, enviando, hayConflictoEspera, confirmar, onSeguir, onSiguiente, onAtras, onAgendar, onVer, onOtra }: {
  paso: 1 | 2 | 3 | 4; paciente: string | null; sel: Sel | null; esp: string; enviando: boolean; hayConflictoEspera: boolean; confirmar: boolean; onSeguir: () => void
  onSiguiente: () => void; onAtras: () => void; onAgendar: () => void; onVer: () => void; onOtra: () => void
}) {
  const seguir = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (confirmar) seguir.current?.focus() }, [confirmar])
  return (
    <div className="sticky bottom-0 -mx-5 -mb-4 mt-6 border-t border-linea bg-superficie px-5 py-3">
      {confirmar ? (
        <div role="alertdialog" aria-label="¿Salir sin agendar?" className="space-y-2">
          <p className="text-sm font-semibold">¿Salir sin agendar? Se pierde la hora que elegiste.</p>
          <div className="flex flex-wrap gap-2">
            <Button ref={seguir} variant="primary" className={BTN} onClick={onSeguir}>Seguir agendando</Button>
            <Button className={BTN} onClick={cerrarAgendar}>Salir sin agendar</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {paso === 1 && <span className="text-sm text-tinta-2">{paciente ? 'Pulsa «Continuar» arriba para elegir la especialidad.' : 'Elige a una persona para continuar.'}</span>}
          {paso === 2 && <>
            <Button className={BTN} onClick={onAtras}>Atrás</Button>
            <Button variant="primary" className={BTN} disabled={!sel || !esp} onClick={onSiguiente}>Continuar</Button>
            {!sel && <span className="text-sm text-tinta-2">Elige una hora para continuar.</span>}
          </>}
          {paso === 3 && <>
            <Button className={BTN} onClick={onAtras}>Cambiar la hora</Button>
            {!hayConflictoEspera && <Button variant="primary" className={BTN} loading={enviando} icon={<CalendarPlus className="h-5 w-5" aria-hidden />} onClick={onAgendar}>Agendar hora</Button>}
          </>}
          {paso === 4 && <>
            <Button variant="primary" className={BTN} icon={<CalendarDays className="h-5 w-5" aria-hidden />} onClick={onVer}>Ver en la agenda</Button>
            <Button className={BTN} onClick={onOtra}>Agendar otra</Button>
          </>}
        </div>
      )}
    </div>
  )
}
