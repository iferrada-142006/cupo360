import { useState } from 'react'
import { api } from '../api'
import { ErrorState, LoadingBlock, RiskBadge, StatusBadge, cx } from '../components/kit'
import { ConfirmDialog, SidePanel } from '../components/overlays'
import { useAction, useApp, useFetch } from '../components/ui'
import { estadoLabel, fmtDur, fmtLargo } from '../lib/fmt'
import { abrirFicha, go } from '../lib/nav'
import { Button } from '../components/kit'
import { Cita, MOTIVOS, cupoTexto, motivoLabel, conOptimismo, Diferida, AccionUI } from './HoyAcciones'

type Detalle = Cita & { eventos: { estado_anterior: string | null; estado_nuevo: string; ocurrido_en: string; actor: string; nota: string | null }[]; reemplazos: string[]; cancelada_en: string | null; especialidad_codigo: string }

export type OnAccion = (c: Cita, a: string) => void

export function BotonesAccion({ c, onAccion, className }: { c: Cita; onAccion: OnAccion; className?: string }) {
  const { principal, secundaria, tambien } = c.acciones_ui
  const b = (a: AccionUI | null | undefined, v: 'primary' | 'secondary' | 'danger-outline' | 'ghost') =>
    a ? <Button key={a.accion} variant={v} className={cx('!h-11', className)} onClick={() => onAccion(c, a.accion)}>{a.etiqueta}</Button> : null
  return (
    <>
      {b(principal, principal?.accion === 'ver' ? 'secondary' : 'primary')}
      {b(tambien, 'secondary')}
      {b(secundaria, secundaria?.accion === 'cancelar' ? 'danger-outline' : 'secondary')}
    </>
  )
}

const CUPO_FRASE: Record<string, string> = {
  disponible: 'La hora quedó libre y todavía no se ofrece a nadie.', en_oferta: 'Se está ofreciendo a una persona de la lista de espera.',
  sin_candidatos: 'Ninguna persona de la lista de espera pudo tomarla.', expirado: 'Se pasó la hora sin que nadie la tomara.', recuperado: 'La hora se llenó con otra persona.',
}

/* ───────── Detalle de cita (panel lateral; la URL lleva ?cita=ID) ───────── */
export function DetallePanel({ id, onClose, puedeOperar, onAccion, diferida }: { id: string; onClose: () => void; puedeOperar: boolean; onAccion: OnAccion; diferida?: Diferida }) {
  const { data, error } = useFetch<Detalle>(`/citas/${id}`)
  const { actorNombre, refresh } = useApp()
  const d0 = data && data.id === id ? data : null
  const d = d0 ? { ...conOptimismo(d0, diferida), eventos: d0.eventos, reemplazos: d0.reemplazos, cancelada_en: d0.cancelada_en } as Detalle : null
  return (
    <SidePanel open onClose={onClose} title={`Cita ${id}`} subtitle={d ? <span className="nums">{fmtLargo(d.inicio)} · {fmtDur(d.duracion_min)}</span> : undefined}>
      {error && <ErrorState msg={error} onRetry={refresh} />}
      {!d && !error && <LoadingBlock rows={4} what="la cita" />}
      {d && (
        <div className="space-y-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge estado={d.estado} />
            {d.origen === 'reemplazo' && <span className="rounded-tag bg-est-llego-bg px-1.5 py-0.5 text-xs font-semibold text-est-llego-fg">Reemplaza a {d.cita_original_id}</span>}
          </div>
          <dl className="grid grid-cols-[6.5rem_1fr] gap-y-2 text-base">
            <dt className="text-tinta-2">Persona</dt>
            <dd><button type="button" onClick={() => abrirFicha(d.paciente_id)} className="nums font-semibold text-accion underline underline-offset-2 hover:text-accion-hover">{d.paciente_id}</button></dd>
            <dt className="text-tinta-2">Hora</dt><dd className="nums">{fmtLargo(d.inicio)}</dd>
            <dt className="text-tinta-2">Profesional</dt><dd>{d.profesional_id}, box {d.box}</dd>
            <dt className="text-tinta-2">Especialidad</dt><dd>{d.especialidad_oficial}<span className="block text-xs text-tinta-2">Código oficial {d.especialidad_codigo}</span></dd>
          </dl>
          <section aria-label="Riesgo de inasistencia" className={cx('rounded-control border p-3', d.riesgo.marca ? 'border-est-riesgo-fg/30 bg-est-riesgo-bg' : 'border-linea bg-fondo')}>
            {d.riesgo.marca && <div className="mb-1"><RiskBadge riesgo={{ ...d.riesgo, explicacion: d.riesgo.frase }} /></div>}
            <p className="text-base">{d.riesgo.frase}</p>
          </section>
          {d.estado === 'cancelada' && (
            <section aria-label="Cancelación" className="rounded-control border border-linea p-3 text-base">
              <p><strong>Motivo de la cancelación:</strong> {d.motivo_cancelacion ? motivoLabel(d.motivo_cancelacion) : 'No se registró'}.</p>
              {d.cancelada_en && <p className="text-tinta-2">Se canceló el {fmtLargo(d.cancelada_en)}.</p>}
            </section>
          )}
          {d.cupo && (
            <section aria-label="Hora liberada" className="rounded-control border border-cupo-borde/60 bg-cupo p-3 text-base text-cupo-fg">
              <p className="font-semibold">{cupoTexto(d.cupo.estado)}</p>
              <p>{CUPO_FRASE[d.cupo.estado]}{d.cupo.cita_reemplazo_id && <> La tomó la cita <strong className="nums">{d.cupo.cita_reemplazo_id}</strong>.</>}</p>
              {puedeOperar && d.cupo.estado !== 'recuperado' && d.cupo.estado !== 'expirado' && <Button variant="primary" className="mt-2 !h-11" onClick={() => go('llamadas', { cupo: d.cupo!.id })}>Ofrecer esta hora</Button>}
            </section>
          )}
          {puedeOperar && (
            <section aria-label="Acciones">
              <h3 className="mb-2 text-base font-semibold">Qué puedes hacer</h3>
              <div className="flex flex-wrap gap-2">{d.acciones_ui.principal?.accion === 'ver' && !d.acciones_ui.secundaria ? <p className="text-tinta-2">Esta cita ya no admite cambios.</p> : <BotonesAccion c={d} onAccion={onAccion} />}</div>
            </section>
          )}
          <section aria-label="Historial">
            <h3 className="mb-2 text-base font-semibold">Historial de la cita</h3>
            <ol className="space-y-3 border-l-2 border-linea pl-4">
              {d.eventos.map((e, i) => {
                const nota = e.nota && !/importado|Motivo:|\|/.test(e.nota) ? e.nota : null
                const t = e.estado_anterior === null
                  ? (e.actor === 'importacion' ? `Ya figuraba ${estadoLabel(e.estado_nuevo).toLowerCase()} en la agenda inicial` : `Se agendó como ${estadoLabel(e.estado_nuevo).toLowerCase()}`)
                  : `Pasó de ${estadoLabel(e.estado_anterior).toLowerCase()} a ${estadoLabel(e.estado_nuevo).toLowerCase()}`
                return (
                  <li key={i} className="relative">
                    <span aria-hidden className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-superficie bg-accion" />
                    <p className="font-semibold">{t}</p>
                    <p className="nums text-xs text-tinta-2">{fmtLargo(e.ocurrido_en)} · {actorNombre(e.actor)}</p>
                    {nota && <p className="mt-0.5 text-xs text-tinta-2">{nota}</p>}
                  </li>
                )
              })}
            </ol>
          </section>
        </div>
      )}
    </SidePanel>
  )
}

/* ───────── Cancelar: motivo + una sola frase con la consecuencia real ───────── */
export function CancelarDialog({ cita, onClose, onLibera }: { cita: Cita; onClose: () => void; onLibera: (cupoId: number, cita: string) => void }) {
  const { data, error } = useFetch<{ frase: string; libera_cupo: boolean }>(`/citas/${cita.id}/si-cancela`)
  const { busy, run } = useAction()
  const [motivo, setMotivo] = useState('')
  const [intento, setIntento] = useState(false)
  const ok = async () => {
    if (!motivo) { setIntento(true); return }
    const r = await run(() => api<{ libera_cupo: boolean; cupo_id: number | null }>(`/citas/${cita.id}/transicion`, { method: 'POST', body: { estado: 'cancelada', motivo } }), r => (r.libera_cupo ? 'Cita cancelada. La hora quedó libre.' : 'Cita cancelada.'))
    if (r) { if (r.libera_cupo && r.cupo_id) onLibera(r.cupo_id, cita.id); onClose() }
  }
  return (
    <ConfirmDialog open onClose={onClose} title={`Cancelar la cita de ${cita.paciente_id}`} busy={busy} danger confirmLabel="Cancelar la cita" cancelLabel="No cancelar" onConfirm={ok}>
      <p className="nums text-base text-tinta-2">{fmtLargo(cita.inicio)} · {cita.profesional_id}, box {cita.box}</p>
      <div className="mt-3 min-h-[3.5rem] rounded-control border border-linea bg-fondo p-3 text-base" role="status">
        {error ? error : data ? <strong>{data.frase}</strong> : 'Calculando qué pasa con la hora…'}
      </div>
      <fieldset className="mt-4">
        <legend className="mb-1 text-base font-semibold">¿Por qué se cancela?</legend>
        <div className="grid grid-cols-2 gap-2">
          {MOTIVOS.map(m => (
            <label key={m.id} className={cx('flex min-h-[44px] cursor-pointer items-center gap-2 rounded-control border px-3 text-base', motivo === m.id ? 'border-petroleo bg-est-llego-bg font-semibold' : 'border-borde-control')}>
              <input type="radio" name="motivo" value={m.id} checked={motivo === m.id} onChange={() => setMotivo(m.id)} className="h-4 w-4 accent-[var(--accion)]" />{m.label}
            </label>
          ))}
        </div>
      </fieldset>
      {!motivo && <p role={intento ? 'alert' : undefined} className={cx('mt-2 text-sm', intento ? 'font-semibold text-peligro' : 'text-tinta-2')}>Elige un motivo para poder cancelar.</p>}
    </ConfirmDialog>
  )
}

export function NoAsistioDialog({ cita, onClose }: { cita: Cita; onClose: () => void }) {
  const { busy, run } = useAction()
  const ok = async () => { const r = await run(() => api(`/citas/${cita.id}/transicion`, { method: 'POST', body: { estado: 'no_asistio' } }), 'Quedó registrado que no asistió.'); if (r) onClose() }
  return (
    <ConfirmDialog open onClose={onClose} title={`¿${cita.paciente_id} no asistió?`} busy={busy} danger confirmLabel="Sí, no asistió" cancelLabel="Volver" onConfirm={ok}>
      <p className="nums text-base text-tinta-2">{fmtLargo(cita.inicio)} · {cita.profesional_id}, box {cita.box}</p>
      <p className="mt-3 text-base">Quedará anotado en su historial de inasistencias. Esta hora ya pasó, por lo que no se puede ofrecer a otra persona.</p>
    </ConfirmDialog>
  )
}
