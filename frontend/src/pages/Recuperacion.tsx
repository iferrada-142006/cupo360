import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, CalendarSearch, CheckCheck, ChevronDown, CircleDashed, PhoneCall, PhoneOff, ThumbsDown, ThumbsUp, UserRoundX } from 'lucide-react'
import { api } from '../api'
import { go } from '../App'
import { useAction, useApp, useFetch, useIsMobile } from '../components/ui'
import { Button, EmptyState, ErrorState, LoadingBlock, Panel, Permanente, SlotBlock, StatusBadge, Tabs, CupoEstado, cx } from '../components/kit'
import { eventoLabel, fmtDiaMes, fmtDur, fmtFecha, fmtLargo, plural, RESPUESTA_LABEL } from '../lib/fmt'

type Cupo = { id: number; cita_origen_id: string; especialidad_oficial: string; especialidad_codigo: string; profesional_id: string; box: string; centro_id: string; inicio: string; fin: string; liberado_en: string; minutos_disponibles: number; estado: string; cita_reemplazo_id: string | null; n_ofertas: number; oferta_pendiente: { id: number; paciente_id: string } | null }
type Cand = { id: number; paciente_id: string; centro_id: string; prioridad: string; fecha_ingreso: string; fecha_ingreso_fmt: string; estado: string; elegible: boolean; motivo: string; motivo_codigo: string; posicion_cola: number | null; posicion_candidatos: number | null }
type Oferta = { id: number; paciente_id: string; estado: string; respuesta: string | null; generada_en: string; respondida_en: string | null; actor: string; prioridad: string; fecha_ingreso: string; posicion_cola: number; explicacion: string }
type Detalle = Cupo & { ofertas: Oferta[]; candidatos: Cand[]; eventos: { tipo: string; detalle: string; ocurrido_en: string; actor: string }[]; nota_orden: string }
type Pestana = 'pendientes' | 'recuperados' | 'expirados' | 'todos'
const FILTRO: Record<Pestana, string> = { pendientes: 'disponible,en_oferta,sin_candidatos', recuperados: 'recuperado', expirados: 'expirado', todos: '' }

export default function Recuperacion({ params }: { params: URLSearchParams }) {
  const { puedeOperar } = useApp()
  const mobile = useIsMobile()
  const [sel, setSel] = useState<number | null>(params.get('cupo') ? Number(params.get('cupo')) : null)
  const [tab, setTab] = useState<Pestana>('pendientes')
  const lista = useFetch<{ items: Cupo[] }>(`/cupos${FILTRO[tab] ? `?estado=${FILTRO[tab]}` : ''}`)
  const pend = useFetch<{ items: Cupo[] }>('/cupos?estado=disponible,en_oferta,sin_candidatos')
  useEffect(() => { const c = params.get('cupo'); if (c) setSel(Number(c)) }, [params])
  const elegir = (id: number | null) => { setSel(id); id ? go('recuperacion', { cupo: id }) : go('recuperacion') }
  const siguiente = (actual: number) => pend.data?.items.find(c => c.id !== actual) || null

  const panelLista = (
    <Panel className="self-start overflow-hidden" aria-label="Cupos">
      <Tabs label="Estado de los cupos" value={tab} onChange={setTab} tabs={[
        { id: 'pendientes', label: 'Pendientes', count: pend.data?.items.length }, { id: 'recuperados', label: 'Recuperados' },
        { id: 'expirados', label: 'Expirados' }, { id: 'todos', label: 'Todos' }]} />
      {lista.loading && !lista.data && <LoadingBlock rows={3} what="cupos" />}
      {lista.error && <ErrorState msg={lista.error} />}
      {lista.data && lista.data.items.length === 0 && (
        tab === 'pendientes'
          ? <EmptyState icon={<CircleDashed className="h-6 w-6" aria-hidden />} title="No hay cupos por recuperar" action={<Button variant="primary" onClick={() => go('agenda')}>Ir a la agenda</Button>}>Cuando se cancele una cita con 60 minutos o más de anticipación, aparecerá aquí.</EmptyState>
          : <EmptyState title="No hay cupos en esta pestaña" />
      )}
      <ul>
        {lista.data?.items.map(c => (
          <li key={c.id} className="border-b border-linea last:border-b-0">
            <button onClick={() => elegir(c.id)} aria-current={sel === c.id ? 'true' : undefined}
              className={cx('flex w-full items-stretch gap-3 p-3 text-left transition-colors hover:bg-fondo max-md:min-h-[44px]', sel === c.id && 'bg-est-llego-bg/60 shadow-[inset_3px_0_0_var(--accion)]')}>
              <SlotBlock estado={c.estado as CupoEstado} className="w-10 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2"><strong className="nums text-sm">{fmtLargo(c.inicio)}</strong><StatusBadge estado={c.estado} /></span>
                <span className="block text-sm">{c.especialidad_oficial}</span>
                <span className="block text-xs text-tinta-2">{c.profesional_id}, box {c.box} · de {c.cita_origen_id}</span>
                <span className="block text-xs text-tinta-2">{c.estado === 'expirado' ? 'Ya comenzó' : c.estado === 'recuperado' ? `Reemplazo ${c.cita_reemplazo_id}` : `Comienza en ${fmtDur(c.minutos_disponibles)}`}{c.oferta_pendiente && ` · llamando a ${c.oferta_pendiente.paciente_id}`}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  )

  if (mobile) {
    return sel
      ? <div><Button variant="ghost" className="mb-2 -ml-2" icon={<ArrowLeft className="h-4 w-4" aria-hidden />} onClick={() => elegir(null)}>Volver a los cupos</Button><DetalleCupo id={sel} puedeOperar={puedeOperar} siguiente={siguiente} onIr={elegir} mobile /></div>
      : panelLista
  }
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[24rem_minmax(0,1fr)]">
      {panelLista}
      {sel ? <DetalleCupo id={sel} puedeOperar={puedeOperar} siguiente={siguiente} onIr={elegir} /> : <Panel><EmptyState icon={<PhoneCall className="h-6 w-6" aria-hidden />} title="Elija un cupo de la lista">Verá a quién ofrecérselo primero, y por qué.</EmptyState></Panel>}
    </div>
  )
}

function DetalleCupo({ id, puedeOperar, siguiente, onIr, mobile }: { id: number; puedeOperar: boolean; siguiente: (actual: number) => Cupo | null; onIr: (id: number) => void; mobile?: boolean }) {
  const { data, error } = useFetch<Detalle>(`/cupos/${id}`)
  const { busy, run } = useAction()
  const [verExcluidos, setVerExcluidos] = useState(false)
  const [resultado, setResultado] = useState<{ tipo: 'acepta' | 'rechaza' | 'no_contesta'; texto: string } | null>(null)
  useEffect(() => { setResultado(null); setVerExcluidos(false) }, [id])
  const d = data && data.id === id ? data : null
  const pend = d?.ofertas.find(o => o.estado === 'pendiente')
  const elegibles = useMemo(() => d?.candidatos.filter(c => c.elegible) ?? [], [d])
  const excluidos = useMemo(() => d?.candidatos.filter(c => !c.elegible && c.motivo_codigo !== 'oferta_pendiente') ?? [], [d])
  const cola = elegibles.filter(c => !pend || c.paciente_id !== pend.paciente_id)
  if (error) return <Panel><ErrorState msg={error} /></Panel>
  if (!d) return <Panel><LoadingBlock rows={5} what="el cupo" /></Panel>

  const iniciar = () => run(() => api(`/cupos/${id}/recuperacion`, { method: 'POST' }), (r: any) => r.oferta_id ? `Cupo ofrecido a ${r.paciente_id || 'la primera persona de la fila'}.` : 'No hay candidatos elegibles para este cupo.')
  const responder = async (resp: 'acepta' | 'rechaza' | 'no_contesta') => {
    const r: any = await run(() => api(`/ofertas/${pend!.id}/respuesta`, { method: 'POST', body: { respuesta: resp } }), (r: any) =>
      resp === 'acepta' ? `Aceptada. Se creó la cita ${r.cita_nueva_id}; la cita ${r.cita_original_id} permanece cancelada.` :
      r.siguiente_oferta_id ? `Respuesta registrada. Ahora corresponde llamar a ${r.siguiente_paciente}.` : 'Respuesta registrada. No quedan candidatos elegibles.')
    if (r) setResultado({ tipo: resp, texto: resp === 'acepta' ? `Cupo recuperado. Nueva cita ${r.cita_nueva_id}, confirmada, vinculada a ${r.cita_original_id} y a la oferta #${r.oferta_id}.` : resp === 'rechaza' ? 'Rechazo registrado. La oferta queda en el historial.' : 'Sin respuesta registrada. La oferta queda en el historial.' })
  }
  const sig = d.estado === 'recuperado' ? siguiente(d.id) : null
  const fechaAg = d.inicio.slice(0, 10)
  const botones = pend && puedeOperar && (
    <div className={cx('grid gap-2', mobile ? 'grid-cols-3' : 'grid-cols-3 sm:max-w-xl')} role="group" aria-label={`Respuesta de ${pend.paciente_id}`}>
      <Button variant="primary" loading={busy} icon={<ThumbsUp className="h-4 w-4" aria-hidden />} onClick={() => responder('acepta')}>Aceptó</Button>
      <Button variant="danger-outline" disabled={busy} icon={<ThumbsDown className="h-4 w-4" aria-hidden />} onClick={() => responder('rechaza')}>Rechazó</Button>
      <Button variant="secondary" disabled={busy} icon={<PhoneOff className="h-4 w-4" aria-hidden />} onClick={() => responder('no_contesta')}>No contestó</Button>
    </div>
  )

  return (
    <section aria-label={`Cupo ${d.id}`} className={cx('space-y-4', mobile && pend && puedeOperar && 'pb-24')}>
      <Panel className="p-4">
        <div className="flex flex-wrap items-start gap-4">
          <SlotBlock estado={d.estado as CupoEstado} animate={d.estado === 'recuperado' && resultado?.tipo === 'acepta'} className="hidden h-14 w-20 shrink-0 sm:block" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-semibold">{d.especialidad_oficial}, {fmtLargo(d.inicio)}</h2>
            <p className="text-sm text-tinta-2"><span className="nums">Hasta las {d.fin.slice(11, 16)}</span> · {d.profesional_id}, box {d.box} · {d.centro_id}. Liberado el {fmtLargo(d.liberado_en)} al cancelar {d.cita_origen_id}.</p>
            <p className="mt-1 text-sm font-semibold">{d.estado === 'expirado' ? 'El cupo ya comenzó.' : d.estado === 'recuperado' ? '' : `Comienza en ${fmtDur(d.minutos_disponibles)}`}</p>
          </div>
          <StatusBadge estado={d.estado} />
        </div>
      </Panel>

      {resultado && resultado.tipo !== 'acepta' && <p role="status" className="animate-pop-in rounded-panel border border-accion/40 bg-est-llego-bg p-3 text-sm text-est-llego-fg"><strong>{resultado.texto}</strong></p>}

      {d.estado === 'recuperado' && (
        <Panel className="animate-pop-in border-accion/50 bg-est-llego-bg p-4">
          <p className="flex items-center gap-2 text-base font-semibold text-est-llego-fg"><CheckCheck className="h-5 w-5" aria-hidden />Cupo recuperado con la cita {d.cita_reemplazo_id}</p>
          <p className="mt-1 text-sm">La cita original {d.cita_origen_id} permanece cancelada.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" icon={<CalendarSearch className="h-4 w-4" aria-hidden />} onClick={() => go('agenda', { fecha: fechaAg, q: d.cita_reemplazo_id || '' })}>Ver reemplazo en la agenda</Button>
            <Button variant="secondary" onClick={() => go('agenda', { fecha: fechaAg, q: d.cita_origen_id })}>Ver la original cancelada</Button>
            {sig && <Button variant="primary" icon={<ArrowRight className="h-4 w-4" aria-hidden />} onClick={() => onIr(sig.id)}>Siguiente cupo pendiente</Button>}
          </div>
        </Panel>
      )}
      {d.estado === 'expirado' && <Panel className="bg-fondo p-4 text-sm">El cupo comenzó sin ser recuperado. No se inventa una respuesta de la persona: el registro permanente más abajo muestra lo ocurrido.</Panel>}

      {pend && (
        <Panel key={pend.id} className="animate-next-up border-2 border-accion p-4">
          <p className="text-xs font-semibold text-accion">Ofrecer ahora a</p>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="nums text-3xl font-semibold text-tinta">{pend.paciente_id}</span>
            <span className="text-sm font-semibold">Prioridad {pend.prioridad.toLowerCase()}</span>
            <span className="text-sm text-tinta-2">En espera desde el {fmtDiaMes(pend.fecha_ingreso)}</span>
          </div>
          <p className="mt-3 text-sm"><strong>Por qué va primero:</strong> {pend.explicacion}</p>
          <p className="mt-1 text-xs text-tinta-2">Oferta #{pend.id} generada el {fmtLargo(pend.generada_en)} por {pend.actor}. Posición {pend.posicion_cola} del orden general de espera.</p>
          {puedeOperar ? (!mobile && <div className="mt-4">{botones}</div>) : <p className="mt-3 text-sm text-tinta-2">Perfil de solo lectura: cambie a «Secretaria de admisión» para registrar la respuesta.</p>}
        </Panel>
      )}
      {!pend && (d.estado === 'disponible' || d.estado === 'sin_candidatos') && (
        <Panel className="border-2 border-dashed border-cupo-borde/70 p-4">
          {elegibles[0] ? (
            <>
              <p className="text-xs font-semibold text-cupo-fg">Primera persona de la fila</p>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-4"><span className="nums text-3xl font-semibold">{elegibles[0].paciente_id}</span><span className="text-sm font-semibold">Prioridad {elegibles[0].prioridad.toLowerCase()}</span><span className="text-sm text-tinta-2">En espera desde el {fmtDiaMes(elegibles[0].fecha_ingreso)}</span></div>
              <p className="mt-3 text-sm"><strong>Por qué va primero:</strong> prioridad {elegibles[0].prioridad.toLowerCase()} y el ingreso más antiguo entre quienes pueden tomar este cupo. {elegibles[0].motivo}</p>
            </>
          ) : <p className="flex items-center gap-2 text-sm"><UserRoundX className="h-5 w-5 text-tinta-2" aria-hidden />{d.estado === 'sin_candidatos' ? 'No quedan candidatos elegibles. Puede reintentar si ingresan nuevas personas a la lista de espera.' : 'Por ahora no hay candidatos elegibles para este cupo.'}</p>}
          {puedeOperar && <Button className="mt-4" variant="primary" loading={busy} icon={<PhoneCall className="h-4 w-4" aria-hidden />} onClick={iniciar}>{d.estado === 'sin_candidatos' ? 'Reintentar recuperación' : elegibles[0] ? `Ofrecer cupo a ${elegibles[0].paciente_id}` : 'Iniciar recuperación'}</Button>}
        </Panel>
      )}

      <div className={cx('grid gap-4', d.estado !== 'recuperado' && d.estado !== 'expirado' && 'xl:grid-cols-2')}>
        {d.estado !== 'recuperado' && d.estado !== 'expirado' && <Panel className="p-4">
          <h3 className="text-base font-semibold">Después siguen</h3>
          <p className="mb-2 text-xs text-tinta-2">Orden para este cupo: prioridad clínica y luego ingreso más antiguo. Puede diferir del orden general de la lista de espera, porque aquí también se excluye por centro, choque de horario y ofertas previas.</p>
          {cola.length === 0 ? <p className="text-sm text-tinta-2">No hay más personas elegibles.</p> : (
            <ol className="divide-y divide-linea">
              {cola.slice(0, 8).map((c, i) => (
                <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="nums flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-fondo text-xs font-semibold">{(pend ? 2 : 1) + i}</span>
                  <strong className="nums">{c.paciente_id}</strong><span>{c.prioridad}</span><span className="ml-auto text-xs text-tinta-2">desde {fmtFecha(c.fecha_ingreso)}</span>
                </li>
              ))}
            </ol>
          )}
          {cola.length > 8 && <p className="mt-2 text-xs text-tinta-2">y {cola.length - 8} más.</p>}
          {excluidos.length > 0 && (
            <div className="mt-3 border-t border-linea pt-3">
              <button type="button" aria-expanded={verExcluidos} onClick={() => setVerExcluidos(v => !v)} className="flex min-h-9 items-center gap-1 text-sm font-semibold text-accion">
                <ChevronDown className={cx('h-4 w-4 transition-transform', verExcluidos && 'rotate-180')} aria-hidden />{plural(excluidos.length, 'persona excluida', 'personas excluidas')} y su motivo
              </button>
              {verExcluidos && <ul className="mt-2 space-y-2">{excluidos.map(c => <li key={c.id} className="rounded-control bg-fondo p-2 text-sm"><strong className="nums">{c.paciente_id}</strong> · {c.prioridad}<p className="text-xs text-tinta-2">{c.motivo}</p></li>)}</ul>}
            </div>
          )}
        </Panel>}

        <Panel className="p-4">
          <h3 className="text-base font-semibold">Ofertas de este cupo</h3>
          <div className="mb-2"><Permanente>Registro permanente: no se puede editar ni borrar.</Permanente></div>
          {d.ofertas.length === 0 ? <p className="text-sm text-tinta-2">Todavía no se ofrece a nadie.</p> : (
            <ol className="space-y-3 border-l-2 border-linea pl-4">
              {d.ofertas.map(o => (
                <li key={o.id} className="relative animate-fade-in">
                  <span aria-hidden className={cx('absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-superficie', o.estado === 'aceptada' ? 'bg-accion' : o.estado === 'pendiente' ? 'bg-cupo-borde' : 'bg-borde-control')} />
                  <div className="flex flex-wrap items-center justify-between gap-2"><strong className="nums text-sm">{o.paciente_id}</strong><StatusBadge estado={o.estado} /></div>
                  <p className="nums text-xs text-tinta-2">Oferta #{o.id} · {o.prioridad}, ingreso {fmtFecha(o.fecha_ingreso)} · ofrecida {fmtLargo(o.generada_en)}</p>
                  {o.respondida_en && o.respuesta && <p className="nums text-xs text-tinta-2">{RESPUESTA_LABEL[o.respuesta] || o.respuesta}, {fmtLargo(o.respondida_en)}</p>}
                </li>
              ))}
            </ol>
          )}
          <details className="mt-4 border-t border-linea pt-3">
            <summary className="flex min-h-9 cursor-pointer items-center text-sm font-semibold text-accion">Registro de eventos del cupo</summary>
            <ol className="mt-2 max-h-64 space-y-2 overflow-y-auto scroll-thin">
              {d.eventos.map((e, i) => <li key={i} className="text-xs"><strong>{eventoLabel(e.tipo)}</strong> <span className="nums text-tinta-2">{fmtLargo(e.ocurrido_en)} · {e.actor}</span><p className="text-tinta-2">{e.detalle}</p></li>)}
            </ol>
          </details>
        </Panel>
      </div>

      {mobile && botones && <div className="fixed inset-x-0 bottom-0 z-30 border-t border-linea bg-superficie p-3 shadow-flota">{botones}</div>}
    </section>
  )
}
