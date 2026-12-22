import { useMemo, useState } from 'react'
import { History } from 'lucide-react'
import { go } from '../App'
import { useApp, useDebounced, useFetch } from '../components/ui'
import { Button, EmptyState, ErrorState, Field, LoadingBlock, Panel, PageHeader, Permanente, SearchField, Select, SlotBlock, StatusBadge, Tabs, CupoEstado, cx } from '../components/kit'
import { eventoLabel, fmtFecha, fmtLargo, RESPUESTA_LABEL, estadoLabel } from '../lib/fmt'

type O = { id: number; cupo_id: number; paciente_id: string; estado: string; respuesta: string | null; generada_en: string; respondida_en: string | null; actor: string; prioridad: string; fecha_ingreso: string; posicion_cola: number; cupo_inicio: string; cita_origen_id: string; estado_cupo: string }
type E = { id: number; cupo_id: number; tipo: string; detalle: string; ocurrido_en: string; actor: string }

export default function Historial() {
  const [tab, setTab] = useState<'ofertas' | 'eventos'>('ofertas')
  const [pac, setPac] = useState('')
  const [estado, setEstado] = useState('')
  const dp = useDebounced(pac)
  const { data, error, loading } = useFetch<{ items: O[] }>(`/ofertas?${dp ? `paciente_id=${encodeURIComponent(dp)}&` : ''}${estado ? `estado=${estado}` : ''}`)
  const ev = useFetch<{ items: E[] }>('/eventos?limit=60')
  const { actorNombre } = useApp()
  const porCupo = useMemo(() => {
    const m = new Map<number, O[]>()
    ;[...(data?.items ?? [])].sort((a, b) => a.generada_en.localeCompare(b.generada_en)).forEach(o => m.set(o.cupo_id, [...(m.get(o.cupo_id) || []), o]))
    return [...m.entries()].sort((a, b) => b[1][b[1].length - 1].generada_en.localeCompare(a[1][a[1].length - 1].generada_en))
  }, [data])
  return (
    <div>
      <PageHeader sub={<Permanente>Registro permanente. No se puede editar ni borrar: solo se agregan nuevos eventos.</Permanente>} />
      <Panel>
        <div className="px-3"><Tabs label="Historial" value={tab} onChange={setTab} tabs={[{ id: 'ofertas', label: 'Ofertas por cupo' }, { id: 'eventos', label: 'Registro de eventos' }]} /></div>
        {tab === 'ofertas' && (
          <div className="p-4">
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <Field label="Paciente" htmlFor="p" className="w-44 max-md:w-full"><SearchField id="p" label="Buscar paciente" value={pac} onChange={setPac} placeholder="PAC-022" /></Field>
              <Field label="Estado de la oferta" htmlFor="e" className="w-48 max-md:w-full"><Select id="e" value={estado} onChange={e => setEstado(e.target.value)}><option value="">Todos</option>{['pendiente', 'aceptada', 'rechazada', 'no_contesta', 'expirada', 'invalidada'].map(x => <option key={x} value={x}>{estadoLabel(x)}</option>)}</Select></Field>
            </div>
            {loading && !data && <LoadingBlock what="ofertas" rows={3} />}
            {error && <ErrorState msg={error} />}
            {data && porCupo.length === 0 && <EmptyState icon={<History className="h-6 w-6" aria-hidden />} title="Todavía no hay ofertas" action={<Button variant="primary" onClick={() => go('agenda')}>Ir a la agenda</Button>}>Cancele una cita con anticipación y ofrezca el cupo desde «Recuperación de cupos».</EmptyState>}
            <ul className="space-y-4">
              {porCupo.map(([cupo, os]) => (
                <li key={cupo}>
                  <div className="rounded-panel border border-linea">
                    <div className="flex flex-wrap items-center gap-3 border-b border-linea bg-fondo px-3 py-2 rounded-t-panel">
                      <SlotBlock estado={os[0].estado_cupo as CupoEstado} className="h-6 w-10 !border" aria-hidden />
                      <div className="min-w-0 flex-1"><strong className="nums">Cupo del {fmtLargo(os[0].cupo_inicio)}</strong><span className="text-sm text-tinta-2"> · liberado por {os[0].cita_origen_id}</span></div>
                      <StatusBadge estado={os[0].estado_cupo} />
                      <Button size="sm" variant="secondary" onClick={() => go('recuperacion', { cupo })}>Ver cupo</Button>
                    </div>
                    <ol className="space-y-3 p-4 pl-8">
                      {os.map(o => (
                        <li key={o.id} className="relative border-l-2 border-linea pl-4">
                          <span aria-hidden className={cx('absolute -left-[7px] top-1 h-3 w-3 rounded-full border-2 border-superficie', o.estado === 'aceptada' ? 'bg-accion' : o.estado === 'pendiente' ? 'bg-cupo-borde' : 'bg-borde-control')} />
                          <div className="flex flex-wrap items-center gap-2"><strong className="nums">{o.paciente_id}</strong><StatusBadge estado={o.estado} /><span className="text-xs text-tinta-2">Oferta #{o.id}</span></div>
                          <p className="nums text-sm text-tinta-2">Ofrecida {fmtLargo(o.generada_en)} · {o.prioridad}, ingreso {fmtFecha(o.fecha_ingreso)}, posición {o.posicion_cola}{o.respuesta && o.respondida_en ? ` · ${RESPUESTA_LABEL[o.respuesta] || o.respuesta}, ${fmtLargo(o.respondida_en)}` : ''}</p>
                        </li>
                      ))}
                    </ol>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
        {tab === 'eventos' && (
          <div className="p-4">
            <p className="mb-3 text-sm text-tinta-2">Los últimos 60 eventos, del más reciente al más antiguo.</p>
            {ev.loading && !ev.data && <LoadingBlock what="eventos" rows={3} />}
            {ev.error && <ErrorState msg={ev.error} />}
            {ev.data && ev.data.items.length === 0 && <EmptyState title="Sin eventos todavía" />}
            <ol className="space-y-3 border-l-2 border-linea pl-4">
              {ev.data?.items.map(e => (
                <li key={e.id} className="relative"><span aria-hidden className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-superficie bg-accion" />
                  <p className="text-sm"><strong>{eventoLabel(e.tipo)}</strong> <span className="text-tinta-2">· cupo {e.cupo_id}</span></p>
                  <p className="nums text-xs text-tinta-2">{fmtLargo(e.ocurrido_en)} · {actorNombre(e.actor)}</p>
                  <p className="text-sm text-tinta-2">{e.detalle}</p></li>
              ))}
            </ol>
          </div>
        )}
      </Panel>
    </div>
  )
}
