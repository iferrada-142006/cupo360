import { CalendarDays, CalendarPlus, ChevronRight, Hourglass, Lock, PhoneCall, UserX } from 'lucide-react'
import { Button, ErrorState, LoadingBlock, RiskBadge, StatusBadge, cx } from './kit'
import { SidePanel } from './overlays'
import { useApp, useDevolverFoco } from './ui'
import { cerrarFicha, go, setParams, abrirFicha } from '../lib/nav'
import { fmtDia } from '../lib/fmt'
import { Ficha as FichaT, OFERTA_PALABRAS, diaHora, diaLargo, fechaLarga, useGet, useHashQuery } from './AgendarUtil'

type CitaD = {
  id: string; inicio: string; fin: string; profesional_id: string; box: string; paciente_id: string; especialidad_oficial: string; estado: string
  riesgo: { marca: boolean; inasistencias: number; fechas: string[]; frase: string; explicacion: string }; motivo_cancelacion: string | null
}
const BTN = 'min-h-[44px]'
const MOTIVO: Record<string, string> = { enfermedad: 'por enfermedad', trabajo_estudio: 'por trabajo o estudio', transporte: 'por transporte', ya_se_atendio: 'porque ya se atendió', error_agenda: 'por un error de agenda', otro: 'por otro motivo', no_lo_dijo: 'sin indicar el motivo' }
const PRIO_TXT: Record<string, string> = { Alta: 'prioridad alta', Media: 'prioridad media', Baja: 'prioridad baja' }

/** Anfitrión de la ficha (se monta en el shell y lee ?ficha=). */
export default function Ficha() {
  const codigo = (useHashQuery().get('ficha') || '').toUpperCase()
  const open = codigo !== ''
  useDevolverFoco(open)
  const esCita = codigo.startsWith('CIT')
  return (
    <SidePanel open={open} onClose={cerrarFicha} width="md:w-[460px]" title={<span className="nums">{codigo || 'Ficha'}</span>} subtitle={esCita ? 'Cita' : 'Persona'}>
      {open && (esCita ? <FichaCita id={codigo} /> : <FichaPersona id={codigo} />)}
    </SidePanel>
  )
}

function Seccion({ titulo, children, id }: { titulo: string; children: React.ReactNode; id: string }) {
  return <section aria-labelledby={id} className="border-t border-linea pt-4"><h3 id={id} className="mb-2 text-base font-semibold">{titulo}</h3>{children}</section>
}

function FichaPersona({ id }: { id: string }) {
  const { ahora, puedeOperar } = useApp()
  const { data: f, error, loading, retry } = useGet<FichaT>(`/fichas/persona/${id}`, true)
  if (loading) return <LoadingBlock what="la ficha" rows={5} />
  if (error) return error.status === 404
    ? <p role="alert" className="rounded-panel border border-linea bg-fondo p-4 text-base">No encontramos a {id}. Revisa el código en el buscador.</p>
    : <ErrorState msg={error.message} onRetry={retry} />
  if (!f) return null
  const proximas = f.citas.filter(c => ['agendada', 'confirmada', 'llego'].includes(c.estado) && c.inicio >= ahora).sort((a, b) => a.inicio.localeCompare(b.inicio))
  const faltas = f.citas.filter(c => c.estado === 'no_asistio')
  const agendar = () => setParams({ ficha: null, agendar: 1, ap: f.paciente_id })
  return (
    <div className="space-y-4">
      <div>
        <p className="nums text-5xl font-semibold" data-testid="ficha-codigo">{f.paciente_id}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <RiskBadge riesgo={{ ...f.riesgo, explicacion: f.riesgo.frase }} />
        </div>
        <p className="mt-2 text-base">{f.riesgo.frase}</p>
        {f.frase_historial && <p className="mt-1 text-base text-tinta-2">{f.frase_historial}</p>}
      </div>
      {puedeOperar
        ? <Button variant="primary" className={cx('w-full', BTN)} icon={<CalendarPlus className="h-5 w-5" aria-hidden />} onClick={agendar}>Agendar hora para esta persona</Button>
        : <p className="flex items-start gap-2 text-sm text-tinta-2"><Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Tu perfil es de solo lectura: no puede agendar horas.</p>}

      <Seccion id="f-prox" titulo="Próximas citas">
        {proximas.length === 0 ? <p className="text-sm text-tinta-2">No tiene citas próximas.</p> : (
          <ul className="space-y-2">
            {proximas.map(c => (
              <li key={c.id}>
                <button type="button" onClick={() => go('hoy', { dia: c.inicio.slice(0, 10), cita: c.id })}
                  className="flex min-h-[44px] w-full items-center gap-2 rounded-control border border-linea px-3 py-2 text-left hover:bg-fondo">
                  <span className="min-w-0 flex-1"><span className="block text-base font-semibold">{c.especialidad}</span>
                    <span className="block text-sm text-tinta-2">{fmtDia(c.inicio)}, {c.inicio.slice(11, 16)} · box {c.box}</span></span>
                  <StatusBadge estado={c.estado} /><ChevronRight className="h-4 w-4 shrink-0 text-tinta-2" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Seccion>

      <Seccion id="f-esp" titulo="Lista de espera">
        {f.espera.length === 0 ? <p className="text-sm text-tinta-2">No está en ninguna lista de espera.</p> : (
          <ul className="space-y-2">
            {f.espera.map(e => (
              <li key={e.id} className="rounded-control border border-linea p-3 text-base">
                <p className="font-semibold">{e.especialidad}</p>
                <p className="text-sm text-tinta-2">{PRIO_TXT[e.prioridad] || e.prioridad} · desde el {e.desde_texto}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  <span className={cx('inline-flex items-center gap-1 rounded-tag px-1.5 py-0.5 text-xs font-semibold', e.estado === 'vigente' ? 'bg-est-confirmada-bg text-est-confirmada-fg' : 'bg-est-atendida-bg text-est-atendida-fg')}>
                    {e.estado === 'vigente' ? <Hourglass className="h-3.5 w-3.5" aria-hidden /> : <CalendarDays className="h-3.5 w-3.5" aria-hidden />}{e.estado === 'vigente' ? 'Esperando' : 'Ya tiene hora'}</span>
                  {e.cita_asignada_id && <button type="button" className="min-h-[44px] font-semibold text-accion underline" onClick={() => abrirFicha(e.cita_asignada_id!)}>Ver la cita {e.cita_asignada_id}</button>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Seccion>

      <Seccion id="f-falt" titulo="Inasistencias">
        {f.riesgo.fechas.length === 0 && faltas.length === 0 ? <p className="text-sm text-tinta-2">No faltó a ninguna hora en los últimos 90 días.</p> : (
          <ul className="space-y-1 text-base">
            {f.riesgo.fechas.map(d => <li key={d} className="flex items-center gap-2"><UserX className="h-4 w-4 text-est-noasistio-fg" aria-hidden />Faltó el {fechaLarga(d)}</li>)}
            {f.riesgo.fechas.length === 0 && faltas.map(c => <li key={c.id} className="flex items-center gap-2"><UserX className="h-4 w-4 text-est-noasistio-fg" aria-hidden />Faltó el {fechaLarga(c.inicio)} ({c.especialidad})</li>)}
          </ul>
        )}
      </Seccion>

      <Seccion id="f-of" titulo="Horas que se le ofrecieron">
        {f.ofertas.length === 0 ? <p className="text-sm text-tinta-2">Todavía no se le ha ofrecido ninguna hora liberada.</p> : (
          <ul className="space-y-2">
            {f.ofertas.map(o => (
              <li key={o.id} className="rounded-control border border-linea p-3 text-base">
                <p className="flex items-start gap-2"><PhoneCall className="mt-1 h-4 w-4 shrink-0 text-tinta-2" aria-hidden /><span>{o.especialidad}, {diaHora(o.hora)}</span></p>
                <p className="mt-1 text-sm text-tinta-2">Se le ofreció el {fmtDia(o.generada_en)} a las {o.generada_en.slice(11, 16)} · <strong className="text-tinta">{OFERTA_PALABRAS[o.estado] || o.estado}</strong>{o.respondida_en && o.estado !== 'expirada' ? ` (${fmtDia(o.respondida_en)}, ${o.respondida_en.slice(11, 16)})` : ''}</p>
              </li>
            ))}
          </ul>
        )}
      </Seccion>
    </div>
  )
}

function FichaCita({ id }: { id: string }) {
  const { data: c, error, loading, retry } = useGet<CitaD>(`/citas/${id}`, true)
  if (loading) return <LoadingBlock what="la cita" rows={4} />
  if (error) return error.status === 404
    ? <p role="alert" className="rounded-panel border border-linea bg-fondo p-4 text-base">No encontramos la cita {id}. Revisa el código en el buscador.</p>
    : <ErrorState msg={error.message} onRetry={retry} />
  if (!c) return null
  return (
    <div className="space-y-4">
      <div>
        <p className="nums text-5xl font-semibold">{c.id}</p>
        <p className="mt-2"><StatusBadge estado={c.estado} /></p>
      </div>
      <p className="rounded-panel border border-linea bg-fondo p-4 text-base" data-testid="resumen-cita">
        <button type="button" className="nums font-semibold text-accion underline" onClick={() => abrirFicha(c.paciente_id)}>{c.paciente_id}</button>, {c.especialidad_oficial}, {diaHora(c.inicio)}, box {c.box}, {c.profesional_id}.
      </p>
      {c.riesgo.marca && <p><RiskBadge riesgo={c.riesgo} /></p>}
      {c.estado === 'cancelada' && <p className="text-base">{c.motivo_cancelacion ? `Se canceló ${MOTIVO[c.motivo_cancelacion] || c.motivo_cancelacion.replace(/_/g, ' ')}.` : 'Esta cita está cancelada.'}</p>}
      <p className="text-sm text-tinta-2">{diaLargo(c.inicio)}, de {c.inicio.slice(11, 16)} a {c.fin.slice(11, 16)}.</p>
      <Button variant="primary" className={cx('w-full', BTN)} icon={<CalendarDays className="h-5 w-5" aria-hidden />} onClick={() => go('hoy', { dia: c.inicio.slice(0, 10), cita: c.id })}>Ver en la agenda</Button>
    </div>
  )
}
