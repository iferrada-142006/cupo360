import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, CalendarCheck, CalendarDays, ChevronRight, CircleCheck, CircleDashed, Lock, PhoneCall, TriangleAlert, WifiOff } from 'lucide-react'
import { api, getSesion } from '../api'
import { go, setParams } from '../lib/nav'
import { useAction, useApp, useFetch, useIsMobile } from '../components/ui'
import { Button, EmptyState, ErrorState, LoadingBlock, Panel, cx } from '../components/kit'
import { Grupo, Hora, LlamadasData, RespConfirmacion, RespOferta, claveGrupo, claveHora, hhmm } from './LlamadaTipos'
import LlamadaHora, { EstadoHora } from './LlamadaHora'
import LlamadaConfirmar from './LlamadaConfirmar'
import LlamadaNoVendra from './LlamadaNoVendra'

type Panel_ =
  | { tipo: 'aceptada'; paciente: string; cita: string; dia: string; titulo: string }
  | { tipo: 'ofrecer'; cupoId: number; paciente: string }
type Item = { clave: string; hora?: Hora; grupo?: Grupo }

const useOnline = () => {
  const [on, setOn] = useState(() => navigator.onLine)
  useEffect(() => {
    const a = () => setOn(true), b = () => setOn(false)
    window.addEventListener('online', a); window.addEventListener('offline', b)
    return () => { window.removeEventListener('online', a); window.removeEventListener('offline', b) }
  }, [])
  return on
}
/** Citas cuya confirmación ya registraste (el servidor no deja marca de «vendrá», así que se recuerda en este navegador). */
const claveOk = () => `cupo360.llamadas.vendra.${getSesion()}`
const leerOk = (): string[] => { try { return JSON.parse(sessionStorage.getItem(claveOk()) || '[]') } catch { return [] } }

export default function Llamadas({ params }: { params: URLSearchParams }) {
  const { puedeOperar, ahora } = useApp()
  const mobile = useIsMobile()
  const online = useOnline()
  const { busy, run } = useAction()
  const [dias, setDias] = useState(2)
  const { data, error, loading } = useFetch<LlamadasData>(`/llamadas?dias=${dias}`)
  const { refresh } = useApp()
  const [panel, setPanel] = useState<Panel_ | null>(null)
  const [aviso, setAviso] = useState<{ cupo: number; texto: string } | null>(null)
  const [cancelando, setCancelando] = useState<Grupo | null>(null)
  const [ok, setOk] = useState<string[]>(leerOk)
  const detalle = useRef<HTMLDivElement>(null)
  const moverFoco = useRef(false)

  const horas = data?.horas_por_llenar ?? []
  const grupos = useMemo(() => (data?.por_confirmar ?? [])
    .map(g => ({ ...g, citas: g.citas.filter(c => !ok.includes(c.cita_id)) })).filter(g => g.citas.length), [data, ok])
  const items: Item[] = useMemo(() => [...horas.map(h => ({ clave: claveHora(h), hora: h })), ...grupos.map(g => ({ clave: claveGrupo(g), grupo: g }))], [horas, grupos])

  const pCupo = params.get('cupo'), pPersona = params.get('persona')
  const elegido = pCupo ? items.find(i => i.hora && String(i.hora.cupo_id) === pCupo) : pPersona ? items.find(i => i.grupo && i.grupo.paciente_id === pPersona) : undefined
  const activo = panel ? undefined : elegido ?? (mobile ? undefined : items[0])
  const detalleAbierto = !!panel || !!elegido

  const elegir = useCallback((clave: string | undefined, foco = false) => {
    setPanel(null); setAviso(null); moverFoco.current = foco || mobile
    if (!clave) return setParams({ cupo: null, persona: null })
    clave.startsWith('c:') ? setParams({ cupo: clave.slice(2), persona: null }) : setParams({ persona: clave.slice(2), cupo: null })
  }, [mobile])
  /** Siguiente de la cola después de la actual (o la primera). */
  const siguienteDe = (clave: string | undefined) => {
    const i = items.findIndex(x => x.clave === clave)
    const otros = items.filter((x, j) => x.clave !== clave && (i < 0 || j > i))
    return (otros[0] ?? items.find(x => x.clave !== clave))?.clave
  }
  const seguir = (clave?: string) => { const s = siguienteDe(clave); elegir(mobile && !s ? undefined : s, true) }

  useEffect(() => {
    if (!moverFoco.current) return
    moverFoco.current = false
    const el = detalle.current
    if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: mobile ? 'start' : 'nearest' }) }
  }, [pCupo, pPersona, panel, aviso, mobile])

  /* ───────── Acciones ───────── */
  const ofrecer = async (cupoId: number) => { await run(() => api(`/cupos/${cupoId}/recuperacion`, { method: 'POST' })); moverFoco.current = false }
  const responderOferta = async (h: Hora, resp: 'acepta' | 'rechaza' | 'no_contesta') => {
    if (!h.oferta_pendiente) return
    const quien = h.oferta_pendiente.paciente_id
    const r = await run(() => api<RespOferta>(`/ofertas/${h.oferta_pendiente!.id}/respuesta`, { method: 'POST', body: { respuesta: resp } }))
    if (!r) return
    moverFoco.current = true
    if (resp === 'acepta' && r.cita_nueva_id) { setAviso(null); setPanel({ tipo: 'aceptada', paciente: quien, cita: r.cita_nueva_id, dia: h.inicio.slice(0, 10), titulo: h.titulo }); return }
    const verbo = resp === 'rechaza' ? 'rechazó la hora' : 'no contestó (el intento quedó anotado)'
    setAviso({ cupo: h.cupo_id, texto: r.siguiente_paciente ? `${quien} ${verbo}. Ahora llama a ${r.siguiente_paciente}.` : `${quien} ${verbo}. No queda nadie a quien ofrecérsela: nadie más puede tomar esta hora.` })
  }
  const marcarOk = (ids: string[]) => { const n = [...ok, ...ids]; setOk(n); sessionStorage.setItem(claveOk(), JSON.stringify(n)) }
  const confirmar = async (g: Grupo, resultado: 'vendra' | 'no_contesta') => {
    const ids = g.citas.map(c => c.cita_id)
    const r = await run(() => api<RespConfirmacion>('/llamadas/confirmacion', { method: 'POST', body: { cita_ids: ids, resultado } }),
      resultado === 'vendra' ? (ids.length > 1 ? `Listo: ${g.paciente_id} vendrá. Quedaron confirmadas sus ${ids.length} horas.` : `Listo: ${g.paciente_id} vendrá. Hora confirmada.`) : `Intento anotado: ${g.paciente_id} no contestó. Sigue en la cola para reintentar.`)
    if (!r) return
    if (resultado === 'vendra') marcarOk(ids)
    seguir(claveGrupo(g))
  }
  const noVendra = async (g: Grupo, ids: string[], motivo: string) => {
    const r = await run(() => api<RespConfirmacion>('/llamadas/confirmacion', { method: 'POST', body: { cita_ids: ids, resultado: 'no_vendra', motivo } }),
      `Listo: ${g.paciente_id} no vendrá. ${ids.length > 1 ? 'Se cancelaron sus horas.' : 'Se canceló la hora.'}`)
    if (!r) return
    setCancelando(null)
    if (r.ofrecer_ahora) { moverFoco.current = true; setPanel({ tipo: 'ofrecer', cupoId: r.ofrecer_ahora.cupo_id, paciente: r.ofrecer_ahora.paciente_id }) }
    else seguir(claveGrupo(g))
  }
  const ofrecerAhora = async (p: Extract<Panel_, { tipo: 'ofrecer' }>) => {
    setPanel(null); moverFoco.current = true
    setParams({ cupo: p.cupoId, persona: null })
    await ofrecer(p.cupoId)
  }

  /* ───────── Caso guiado ───────── */
  const guia = params.get('guia') === '1'
  const h52 = horas.find(h => h.cita_origen_id === 'CIT-0052')
  const paso = panel?.tipo === 'aceptada' || (!h52 && !!data) ? 4 : !h52 ? 0 : !h52.oferta_pendiente ? 1 : h52.intentos.length ? 3 : 2

  /* ───────── Render ───────── */
  const cuerpo = () => {
    if (error && !data) return <ErrorState msg={error} onRetry={refresh} />
    if (!data) return <LoadingBlock rows={6} what="llamadas" />
    if (!items.length && !panel) return (
      <Panel><EmptyState icon={<PhoneCall className="h-6 w-6" aria-hidden />} title="No hay llamadas pendientes"
        action={<Button variant="primary" onClick={() => go('hoy')}>Ir a Hoy</Button>}>
        Cuando se cancele una cita o falte confirmar una hora cercana, aparecerá aquí. Mientras tanto, sigue con las tareas de Hoy.
      </EmptyState></Panel>
    )
    return (
      <div className="grid items-start gap-4 md:grid-cols-[minmax(280px,340px)_minmax(0,1fr)] lg:grid-cols-[minmax(320px,400px)_minmax(0,1fr)]">
        <div className={cx(mobile && detalleAbierto && 'hidden')}>{cola()}</div>
        {(!mobile || detalleAbierto) && (
          <div ref={detalle} tabIndex={-1} className="min-w-0 outline-none" aria-label="Llamada activa">
            {mobile && <Button variant="secondary" className="mb-3" icon={<ArrowLeft className="h-4 w-4" aria-hidden />} onClick={() => elegir(undefined)}>Volver a la lista</Button>}
            {!puedeOperar && <p className="mb-3 flex items-start gap-2 rounded-control border border-linea bg-fondo p-3 text-base text-tinta"><Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Estás viendo esto como jefa del centro: es solo lectura. Las llamadas y sus resultados los registra la secretaria de admisión.</p>}
            {detalleActivo()}
          </div>
        )}
      </div>
    )
  }

  const detalleActivo = () => {
    if (panel?.tipo === 'aceptada') return (
      <Panel className="space-y-4 p-4 md:p-5" aria-labelledby="ll-titulo">
        <CircleCheck className="h-8 w-8 text-accion" aria-hidden />
        <h2 id="ll-titulo" className="text-xl font-semibold text-tinta">{panel.paciente} aceptó la hora</h2>
        <p className="text-base text-tinta">Se creó la cita <span className="nums font-semibold">{panel.cita}</span> ({panel.titulo}). Su espera quedó cerrada y la hora se recuperó.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<CalendarDays className="h-4 w-4" aria-hidden />} onClick={() => go('hoy', { dia: panel.dia, cita: panel.cita })}>Ver en la agenda</Button>
          <Button onClick={() => seguir(undefined)} icon={<ChevronRight className="h-4 w-4" aria-hidden />}>{items.length ? 'Seguir con la siguiente llamada' : 'Terminar'}</Button>
        </div>
      </Panel>
    )
    if (panel?.tipo === 'ofrecer') return (
      <Panel className="space-y-4 p-4 md:p-5" aria-labelledby="ll-titulo">
        <h2 id="ll-titulo" className="text-xl font-semibold text-tinta">La hora quedó libre</h2>
        <p className="text-base text-tinta">Hay una persona esperando que puede tomarla: <span className="nums font-semibold">{panel.paciente}</span>. Ofrécesela ahora, sin salir de esta pantalla.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" className="!h-12 text-base" loading={busy} icon={<PhoneCall className="h-5 w-5" aria-hidden />} onClick={() => ofrecerAhora(panel)}>Ofrecer la hora a {panel.paciente}</Button>
          <Button disabled={busy} onClick={() => seguir(undefined)}>Más tarde</Button>
        </div>
      </Panel>
    )
    if (activo?.hora) return <LlamadaHora key={activo.clave} h={activo.hora} puedeOperar={puedeOperar} busy={busy} pasoGuia={guia && activo.hora.cita_origen_id === 'CIT-0052' ? paso : undefined}
      aviso={aviso?.cupo === activo.hora.cupo_id ? aviso.texto : null} onOfrecer={() => ofrecer(activo.hora!.cupo_id)} onResponder={r => responderOferta(activo.hora!, r)} />
    if (activo?.grupo) return <LlamadaConfirmar key={activo.clave} g={activo.grupo} ahora={data?.ahora || ahora} puedeOperar={puedeOperar} busy={busy}
      onResultado={r => confirmar(activo.grupo!, r)} onNoVendra={() => setCancelando(activo.grupo!)} />
    return null
  }

  const cola = () => {
    const mas = data?.por_confirmar_mas_dias ?? 0
    return (
      <nav aria-label="Cola de llamadas" className="space-y-4" onKeyDown={moverConFlechas}>
        <section aria-labelledby="g-horas">
          <h2 id="g-horas" className="mb-2 flex items-center gap-2 text-base font-semibold text-tinta"><CircleDashed className="h-5 w-5 text-cupo-fg" aria-hidden />Horas por llenar <span className="nums rounded-full bg-cupo px-2 text-sm text-cupo-fg">{horas.length}</span></h2>
          {horas.length ? <Panel as="div" className="overflow-hidden"><ul className="divide-y divide-linea">
            {horas.map(h => <Fila key={h.cupo_id} activa={activo?.clave === claveHora(h)} onClick={() => elegir(claveHora(h))}>
              <span className="block text-base font-semibold text-tinta">{h.especialidad}, {h.cuando}</span>
              <span className="mt-0.5 block text-sm text-tinta-2">{h.plazo}</span>
              <span className="mt-1 flex flex-wrap items-center gap-2 text-sm"><span className="nums font-semibold text-tinta">{h.oferta_pendiente?.paciente_id ?? h.persona ?? 'Nadie puede'}</span>{h.oferta_pendiente ? <EstadoHora estado="en_oferta" /> : h.estado === 'sin_candidatos' ? <EstadoHora estado="sin_candidatos" /> : null}</span>
            </Fila>)}
          </ul></Panel> : <p className="rounded-control border border-dashed border-linea p-3 text-base text-tinta-2">No hay horas por llenar ahora.</p>}
        </section>
        <section aria-labelledby="g-conf">
          <h2 id="g-conf" className="mb-2 flex items-center gap-2 text-base font-semibold text-tinta"><CalendarCheck className="h-5 w-5 text-est-confirmada-fg" aria-hidden />Citas por confirmar <span className="nums rounded-full bg-est-confirmada-bg px-2 text-sm text-est-confirmada-fg">{grupos.reduce((n, g) => n + g.citas.length, 0)}</span></h2>
          <p className="mb-2 text-sm text-tinta-2">{dias === 2 ? 'Hoy y mañana. ' : `Próximos ${dias} días. `}Primero quienes suelen faltar, luego la hora más cercana.</p>
          {grupos.length ? <Panel as="div" className="overflow-hidden"><ul className="divide-y divide-linea">
            {grupos.map(g => <Fila key={g.paciente_id} activa={activo?.clave === claveGrupo(g)} onClick={() => elegir(claveGrupo(g))}>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="nums text-base font-semibold text-tinta">{g.paciente_id}</span>
                {g.marca_riesgo && <span className="inline-flex items-center gap-1 rounded-tag bg-est-riesgo-bg px-1.5 py-0.5 text-xs font-semibold text-est-riesgo-fg"><TriangleAlert className="h-3.5 w-3.5" aria-hidden />Riesgo de inasistencia</span>}</span>
              <span className="mt-0.5 block text-sm text-tinta">{g.citas.length > 1 ? `${g.citas.length} horas: ${g.citas.map(c => c.cuando).join(' y ')}` : `${g.citas[0].cuando} · ${g.citas[0].especialidad}`}</span>
              {g.citas.some(c => c.ultimo_intento) && <span className="mt-0.5 block text-sm font-semibold text-est-agendada-fg">{(() => { const c = g.citas.find(x => x.ultimo_intento)!; return `Último intento ${hhmm(c.ultimo_intento!.en)}: ${c.ultimo_intento!.resultado === 'no_contesta' ? 'no contestó' : c.ultimo_intento!.resultado.replace(/_/g, ' ')}` })()}</span>}
            </Fila>)}
          </ul></Panel> : <p className="rounded-control border border-dashed border-linea p-3 text-base text-tinta-2">No hay citas por confirmar {dias === 2 ? 'hoy ni mañana' : `en los próximos ${dias} días`}.</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            {mas > 0 && dias < 14 && <Button onClick={() => setDias(dias === 2 ? 7 : 14)} disabled={loading}>Ver más días ({mas} {mas === 1 ? 'hora más' : 'horas más'})</Button>}
            {dias > 2 && <Button variant="ghost" onClick={() => setDias(2)}>Ver solo hoy y mañana</Button>}
          </div>
        </section>
      </nav>
    )
  }
  const moverConFlechas = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const filas = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-fila]'))
    const i = filas.indexOf(document.activeElement as HTMLButtonElement)
    if (i < 0) return
    e.preventDefault()
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? filas.length - 1 : e.key === 'ArrowDown' ? Math.min(i + 1, filas.length - 1) : Math.max(i - 1, 0)
    filas[n].focus()
  }

  return (
    <div className="space-y-4">
      {!online && <p role="alert" className="flex items-center gap-2 rounded-control border border-peligro/40 bg-peligro-fondo p-3 text-base text-peligro"><WifiOff className="h-5 w-5 shrink-0" aria-hidden />Sin conexión. Los resultados que marques no se guardarán hasta que vuelva internet.</p>}
      {guia && <GuiaCaso paso={paso} />}
      {!(mobile && detalleAbierto) && <p className="max-w-3xl text-base text-tinta-2">Una sola lista: primero las horas que hay que llenar y después las citas que falta confirmar. Llama, y registra aquí lo que te respondieron.</p>}
      {cuerpo()}
      <LlamadaNoVendra g={cancelando} busy={busy} onClose={() => setCancelando(null)} onConfirm={(ids, motivo) => cancelando && noVendra(cancelando, ids, motivo)} />
    </div>
  )
}

function Fila({ activa, onClick, children }: { activa: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <li>
      <button type="button" data-fila aria-current={activa ? 'true' : undefined} onClick={onClick}
        className={cx('flex min-h-[44px] w-full items-center gap-2 border-l-4 px-3 py-3 text-left transition-colors hover:bg-fondo', activa ? 'border-accion bg-est-llego-bg/60' : 'border-transparent')}>
        <span className="min-w-0 flex-1">{children}</span>
        <ChevronRight className="h-4 w-4 shrink-0 text-tinta-2" aria-hidden />
      </button>
    </li>
  )
}

function GuiaCaso({ paso }: { paso: number }) {
  const pasos = ['Ofrece la hora de Cardiología (CIT-0052) a PAC-022.', 'Marca «Rechazó»: aparece de inmediato PAC-014.', 'Marca «Aceptó»: se crea la cita y se cierra su espera.', 'Revisa el efecto en Hoy y en Resumen.']
  return (
    <section aria-label="Caso guiado" className="rounded-panel border border-accion/40 bg-est-llego-bg p-3 md:p-4">
      <p className="text-base font-semibold text-tinta">Caso guiado: una hora liberada, en 4 pasos</p>
      <ol className="mt-2 grid gap-1 text-base text-tinta md:grid-cols-2">
        {pasos.map((p, i) => (
          <li key={p} aria-current={paso === i + 1 ? 'step' : undefined} className={cx('flex items-start gap-2 rounded-control px-2 py-1', paso === i + 1 && 'bg-superficie font-semibold ring-1 ring-accion')}>
            <span className="nums mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-petroleo text-sm text-white">{i + 1}</span>{p}
          </li>
        ))}
      </ol>
      {paso === 4 && <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" onClick={() => go('resumen')}>Ver Resumen</Button><Button size="sm" onClick={() => go('hoy')}>Ir a Hoy</Button></div>}
    </section>
  )
}
