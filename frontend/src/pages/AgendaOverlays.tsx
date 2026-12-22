import * as Menu from '@radix-ui/react-dropdown-menu'
import { MoreHorizontal } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api'
import { go } from '../App'
import { useAction, useApp, useFetch } from '../components/ui'
import { Button, ErrorState, Field, IconButton, LoadingBlock, RiskBadge, StatusBadge, TextField, cx } from '../components/kit'
import { ConfirmDialog, SidePanel } from '../components/overlays'
import { estadoLabel, fmtDur, fmtLargo } from '../lib/fmt'
import type { Cita, Detalle } from './Agenda'

export function MasAcciones({ id, etiqueta, onSelect }: { id: string; etiqueta: string; onSelect: () => void }) {
  return (
    <Menu.Root>
      <Menu.Trigger asChild><IconButton label={`Más acciones de ${id}`} size="sm"><MoreHorizontal className="h-4 w-4" aria-hidden /></IconButton></Menu.Trigger>
      <Menu.Portal><Menu.Content align="end" className="z-[70] min-w-48 rounded-panel border border-linea bg-superficie p-1 shadow-flota animate-fade-in">
        <Menu.Item onSelect={onSelect} className="flex min-h-10 cursor-pointer items-center rounded-control px-3 text-sm font-semibold text-est-noasistio-fg outline-none data-[highlighted]:bg-est-noasistio-bg">{etiqueta}</Menu.Item>
      </Menu.Content></Menu.Portal>
    </Menu.Root>
  )
}

const OK_MSG: Record<string, string> = { confirmada: 'Cita confirmada.', llego: 'Llegada registrada.', atendida: 'Atención registrada.', no_asistio: 'Inasistencia registrada.' }

/* ───────── Confirmación de acción (cancelar, llegada, etc.) ───────── */
export function ConfirmarAccion({ cita, accion, onClose, onCupo }: { cita: Cita; accion: string; onClose: () => void; onCupo: (cupo: number, cita: string) => void }) {
  const { data } = useFetch<Detalle>(`/citas/${cita.id}`)
  const { busy, run } = useAction()
  const [nota, setNota] = useState('')
  const etiqueta = cita.acciones.find(a => a.estado === accion)?.etiqueta || estadoLabel(accion)
  const aviso = accion === 'cancelada' ? data?.si_cancela_ahora : null
  const ok = async () => {
    const r = await run(() => api<{ libera_cupo: boolean; cupo_id: number | null; motivo?: string }>(`/citas/${cita.id}/transicion`, { method: 'POST', body: { estado: accion, nota: nota || null } }),
      r => accion === 'cancelada' ? (r.libera_cupo ? 'Cita cancelada. Cupo liberado.' : 'Cita cancelada. Faltaban menos de 60 minutos, por lo que el cupo no se ofrece.') : OK_MSG[accion] || `${etiqueta}: registrado.`)
    if (r) { if (r.cupo_id) onCupo(r.cupo_id, cita.id); onClose() }
  }
  return (
    <ConfirmDialog open onClose={onClose} title={accion === 'cancelada' ? `¿Cancelar la cita ${cita.id}?` : `${etiqueta}: ${cita.id}`} busy={busy} danger={accion === 'cancelada' || accion === 'no_asistio'}
      confirmLabel={accion === 'cancelada' ? 'Cancelar la cita' : etiqueta} onConfirm={ok}>
      <p className="nums text-tinta-2"><strong className="text-tinta">{cita.paciente_id}</strong> · {fmtLargo(cita.inicio)} · {cita.especialidad_oficial} · {cita.profesional_id}, box {cita.box}</p>
      <p className="mt-2 flex flex-wrap items-center gap-2">Estado: <StatusBadge estado={cita.estado} /> <span aria-hidden>→</span> <StatusBadge estado={accion} /></p>
      {accion === 'cancelada' && (
        <div className={cx('mt-3 rounded-control border p-3', aviso ? (aviso.libera_cupo ? 'border-cupo-borde/60 bg-cupo text-cupo-fg' : 'border-linea bg-fondo') : 'border-linea')}>
          <p className="font-semibold">Si faltan 60 minutos o más, el cupo se ofrecerá a la lista de espera.</p>
          <p className="mt-1">{aviso ? <>{aviso.libera_cupo ? 'Esta cancelación libera el cupo. ' : 'Esta cancelación no libera el cupo. '}<span className="text-xs opacity-90">{aviso.motivo}</span></> : 'Calculando si libera cupo…'}</p>
        </div>
      )}
      {accion === 'no_asistio' && <p className="mt-3 rounded-control border border-linea bg-fondo p-3">Una inasistencia no libera el cupo y cuenta para la marca de riesgo de inasistencia (2 o más en los últimos 90 días).</p>}
      <Field label="Nota (opcional)" htmlFor="nota" className="mt-3"><TextField id="nota" maxLength={300} value={nota} onChange={e => setNota(e.target.value)} /></Field>
    </ConfirmDialog>
  )
}

/* ───────── Detalle de cita (panel lateral) ───────── */
export function DetallePanel({ id, onClose, puedeOperar, onAccion, onVer }: { id: string | null; onClose: () => void; puedeOperar: boolean; onAccion: (c: Cita, a: string) => void; onVer: (id: string) => void }) {
  const { data, error } = useFetch<Detalle>(id ? `/citas/${id}` : null)
  const { actorNombre } = useApp()
  const d = data && data.id === id ? data : null
  return (
    <SidePanel open={!!id} onClose={onClose} title={id ?? ''} subtitle={d ? <span className="nums">{fmtLargo(d.inicio)} · {fmtDur(d.duracion_min)}</span> : undefined}>
      {error && <ErrorState msg={error} />}
      {!d && !error && <LoadingBlock rows={4} what="la cita" />}
      {d && (
        <div className="space-y-5 text-sm">
          <div className="flex flex-wrap items-center gap-2"><StatusBadge estado={d.estado} />{d.origen === 'reemplazo' && <span className="rounded-tag bg-est-llego-bg px-1.5 py-0.5 text-xs font-semibold text-est-llego-fg">Cita de reemplazo</span>}</div>
          <dl className="grid grid-cols-[7rem_1fr] gap-y-2">
            <dt className="text-tinta-2">Paciente</dt><dd className="nums font-semibold">{d.paciente_id}</dd>
            <dt className="text-tinta-2">Profesional</dt><dd>{d.profesional_id}, box {d.box}</dd>
            <dt className="text-tinta-2">Especialidad</dt><dd>{d.especialidad_oficial}<div className="text-xs text-tinta-2">Código {d.especialidad_codigo}, Norma Técnica N°231{d.especialidad_dataset !== d.especialidad_oficial && <>. En el archivo de origen: «{d.especialidad_dataset}»</>}</div></dd>
            <dt className="text-tinta-2">Centro</dt><dd>{d.centro_id}</dd>
          </dl>
          <section aria-label="Riesgo de inasistencia" className={cx('rounded-control border p-3', d.riesgo.marca ? 'border-est-riesgo-fg/30 bg-est-riesgo-bg' : 'border-linea bg-fondo')}>
            <h3 className="mb-1 flex items-center gap-2 text-sm">{d.riesgo.marca ? <RiskBadge riesgo={d.riesgo} /> : 'Riesgo de inasistencia'}</h3>
            <p>{d.riesgo.explicacion}</p>
            <p className="mt-1 text-xs text-tinta-2">Se calcula con las inasistencias de los últimos 90 días. Nunca cambia la prioridad clínica.</p>
          </section>
          {d.origen === 'reemplazo' && <p className="rounded-control bg-est-llego-bg p-3 text-est-llego-fg">Reemplaza a la cita <strong>{d.cita_original_id}</strong> (oferta #{d.oferta_id}), que permanece cancelada.</p>}
          {d.reemplazos.length > 0 && <p className="rounded-control bg-est-llego-bg p-3 text-est-llego-fg">El cupo se recuperó con {d.reemplazos.map((r, i) => <span key={r}>{i > 0 && ', '}<button className="font-semibold underline" onClick={() => onVer(r)}>{r}</button></span>)}. Esta cita original permanece cancelada.</p>}
          {d.estado === 'cancelada' && <p className="text-tinta-2">{d.cancelada_en ? `Cancelada el ${fmtLargo(d.cancelada_en)}.` : 'Es una cancelación histórica sin hora registrada, por eso no se puede saber si liberó un cupo.'}</p>}
          {puedeOperar && d.acciones.length > 0 && (
            <section aria-label="Acciones disponibles">
              <h3 className="mb-2">Acciones disponibles</h3>
              <div className="flex flex-wrap gap-2">
                {d.acciones.map(a => <Button key={a.estado} variant={a.estado === 'cancelada' ? 'danger-outline' : a.estado === 'no_asistio' ? 'secondary' : 'primary'} onClick={() => onAccion(d, a.estado)}>{a.etiqueta}</Button>)}
              </div>
            </section>
          )}
          {puedeOperar && d.cupo && d.cupo.estado !== 'recuperado' && <Button variant="secondary" onClick={() => go('recuperacion', { cupo: d.cupo!.id })}>Ver cupo {d.cupo.id}</Button>}
          <section aria-label="Historial">
            <h3 className="mb-2">Historial de la cita</h3>
            <ol className="space-y-3 border-l-2 border-linea pl-4">
              {d.eventos.map((e, i) => (
                <li key={i} className="relative">
                  <span aria-hidden className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-superficie bg-accion" />
                  <p className="font-semibold">{e.estado_anterior === null ? (e.actor === 'importacion' ? `Cita ${estadoLabel(e.estado_nuevo).toLowerCase()}, cargada desde la agenda inicial` : `Cita creada como ${estadoLabel(e.estado_nuevo).toLowerCase()}`) : `De ${estadoLabel(e.estado_anterior).toLowerCase()} a ${estadoLabel(e.estado_nuevo).toLowerCase()}`}</p>
                  <p className="nums text-xs text-tinta-2">{fmtLargo(e.ocurrido_en)} · {actorNombre(e.actor)}</p>
                  {e.nota && <p className="mt-0.5 text-xs text-tinta-2">{e.nota.startsWith('Estado inicial importado') ? 'Estado inicial tomado del archivo de agenda.' : e.nota}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </SidePanel>
  )
}
