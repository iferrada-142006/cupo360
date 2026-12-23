import { CalendarClock, CircleDashed, ChevronLeft, ChevronRight, Columns3, List, ListChecks, X } from 'lucide-react'
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import AhoraTeToca from '../components/AhoraTeToca'
import HoyQueEsperar from '../components/HoyQueEsperar'
import { Button, DateField, EmptyState, ErrorState, IconButton, LoadingBlock, Panel, Select, SlotBlock, cx } from '../components/kit'
import { useApp, useDevolverFoco, useFetch, useMedia } from '../components/ui'
import { fmtDia } from '../lib/fmt'
import { go, setParams } from '../lib/nav'
import { api } from '../api'
import { Cita, Profesional, addDays, conOptimismo, esPorLlenar, mins, useDiferidas } from './HoyAcciones'
import { Columnas, ICONO_ESTADO, Lista } from './HoyAgenda'

const DetallePanel = lazy(() => import('./HoyOverlays').then(m => ({ default: m.DetallePanel })))
const CancelarDialog = lazy(() => import('./HoyOverlays').then(m => ({ default: m.CancelarDialog })))
const NoAsistioDialog = lazy(() => import('./HoyOverlays').then(m => ({ default: m.NoAsistioDialog })))
const BotonesAccion = lazy(() => import('./HoyOverlays').then(m => ({ default: m.BotonesAccion })))

const GRUPOS: { id: string; label: string; test: (c: Cita) => boolean; icono: typeof CircleDashed }[] = [
  { id: 'agendada', label: 'Agendadas', test: c => c.estado === 'agendada', icono: ICONO_ESTADO.agendada },
  { id: 'confirmada', label: 'Confirmadas', test: c => c.estado === 'confirmada', icono: ICONO_ESTADO.confirmada },
  { id: 'llego', label: 'En sala', test: c => c.estado === 'llego', icono: ICONO_ESTADO.llego },
  { id: 'atendida', label: 'Atendidas', test: c => c.estado === 'atendida', icono: ICONO_ESTADO.atendida },
  { id: 'no_asistio', label: 'No asistieron', test: c => c.estado === 'no_asistio', icono: ICONO_ESTADO.no_asistio },
  { id: 'por_llenar', label: 'Por llenar', test: esPorLlenar, icono: CircleDashed },
  { id: 'cancelada', label: 'Canceladas', test: c => c.estado === 'cancelada' && !esPorLlenar(c), icono: ICONO_ESTADO.cancelada },
]

export default function Hoy({ params }: { params: URLSearchParams }) {
  const { ahora, puedeOperar, refresh, toast } = useApp()
  const hoy = ahora.slice(0, 10)
  const fecha = params.get('dia') || hoy
  const esHoy = fecha === hoy
  const citaAbierta = params.get('cita')
  const ancho = useMedia('(min-width: 1180px)')
  const [vistaSel, setVista] = useState<'columnas' | 'lista'>('columnas')
  const vista = ancho ? vistaSel : 'lista'
  const [esp, setEsp] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const [cancelar, setCancelar] = useState<Cita | null>(null)
  const [noAsistio, setNoAsistio] = useState<Cita | null>(null)
  const [ofrecer, setOfrecer] = useState<{ cupo: number; persona: string | null } | null>(null)
  const dif = useDiferidas()
  useDevolverFoco(!!citaAbierta)

  const opciones = useFetch<{ especialidades: { codigo: string; nombre: string }[]; profesionales: Profesional[] }>('/agendar/opciones')
  const ag = useFetch<{ items: Cita[] }>(fecha ? `/agenda?fecha=${fecha}` : null)
  const ll = useFetch<{ horas_por_llenar: { cupo_id: number; personas_pueden: number }[] }>('/llamadas?dias=7')
  const personas = useMemo(() => new Map((ll.data?.horas_por_llenar ?? []).map(h => [h.cupo_id, h.personas_pueden])), [ll.data])

  const base = useMemo(() => (ag.data?.items ?? []).map(c => conOptimismo(c, dif.mapa.get(c.id))), [ag.data, dif.mapa])
  const porEsp = useMemo(() => (esp ? base.filter(c => c.especialidad_codigo === esp) : base), [base, esp])
  const gruposAct = GRUPOS.filter(g => sel.includes(g.id))
  const visible = (c: Cita) => !gruposAct.length || gruposAct.some(g => g.test(c))
  const items = useMemo(() => porEsp, [porEsp])
  const profs = (opciones.data?.profesionales ?? []).filter(p => !esp || p.especialidad_codigo === esp)

  // Hallazgo 12: hoy abre en la hora actual; otro día, en la primera cita.
  const hecho = useRef(false)
  useEffect(() => {
    if (hecho.current || !ag.data || !opciones.data || !ahora) return
    hecho.current = true
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const slots = [...document.querySelectorAll<HTMLElement>('[data-agenda] [data-slot]')]
      if (!slots.length) return
      let el: HTMLElement | undefined
      if (esHoy) {
        // Hoy: se queda arriba para que «Ahora te toca» y «Qué esperar» se vean primero; la línea de la hora actual marca dónde vamos.
        // Solo si no hay nada arriba que mirar (sin tareas) se baja a la hora actual.
        if (document.querySelector('[data-tour="ahora"]')?.getAttribute('data-vacio') === '1') {
          const t = Math.floor(mins(ahora) / 30) * 30
          el = [...slots].reverse().find(s => Number(s.dataset.slot) <= t) ?? slots[0]
          window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 150) })
        }
      } else {
        const primera = base.length ? Math.min(...base.map(c => mins(c.inicio))) : null
        el = primera === null ? undefined : slots.find(s => Number(s.dataset.slot) >= Math.floor(primera / 30) * 30)
        if (el && el.getBoundingClientRect().bottom > window.innerHeight - 40) window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 150) })
      }
    }))
  }, [ag.data, opciones.data, ahora]) // eslint-disable-line react-hooks/exhaustive-deps

  const onAccion = (c: Cita, a: string) => {
    if (a === 'cancelar') setCancelar(c)
    else if (a === 'no_asistio') setNoAsistio(c)
    else if (a === 'llego' || a === 'atendida') dif.iniciar(c.id, a, c.paciente_id)
    else if (a === 'ver') setParams({ cita: c.id })
    else if (a === 'confirmar') {
      api(`/citas/${c.id}/transicion`, { method: 'POST', body: { estado: 'confirmada' } })
        .then(() => toast(`Confirmaste la cita de ${c.paciente_id}.`)).catch(e => toast((e as Error).message, 'err')).finally(refresh)
    }
  }
  const acciones = (c: Cita) => (puedeOperar ? <Suspense fallback={null}><div className={cx('flex flex-wrap gap-2', c.acciones_ui.principal?.accion === 'ver' && 'max-md:hidden')}><BotonesAccion c={c} onAccion={onAccion} /></div></Suspense> : null)
  const cerrarDetalle = () => setParams({ cita: null })
  const alLiberar = async (cupo: number) => {
    let persona: string | null = null
    try { const r = await api<{ candidatos: { paciente_id: string; elegible: boolean }[] }>(`/cupos/${cupo}`); persona = r.candidatos.find(x => x.elegible)?.paciente_id ?? null } catch { /* sin candidata */ }
    setOfrecer({ cupo, persona })
  }
  const irDia = (d: string) => go('hoy', { dia: d === hoy ? null : d, cita: citaAbierta })
  const n = (g: typeof GRUPOS[number]) => porEsp.filter(g.test).length
  const lista = items.filter(visible)

  return (
    <div>
      <AhoraTeToca />
      <HoyQueEsperar fecha={fecha} />
      {!puedeOperar && <p className="mb-3 text-sm text-tinta-2">Perfil de solo lectura: puedes ver la agenda, pero no cambiarla.</p>}
      {ofrecer && (
        <Panel className="mb-3 flex flex-wrap items-center gap-3 border-cupo-borde/60 bg-cupo p-3 text-cupo-fg" role="status">
          <SlotBlock estado="disponible" className="h-6 w-9 shrink-0 !bg-cupo" aria-hidden />
          <span className="min-w-0 flex-1 text-base"><strong>Cita cancelada. La hora quedó libre.</strong></span>
          <span className="flex flex-wrap gap-2">
            {puedeOperar && <a href={`#/llamadas?cupo=${ofrecer.cupo}`} className="inline-flex h-11 items-center rounded-control border border-accion bg-accion px-4 text-sm font-semibold text-white hover:bg-accion-hover">{ofrecer.persona ? `Ofrecer ahora a ${ofrecer.persona}` : 'Ofrecer ahora'}</a>}
            <Button variant="secondary" className="!h-11" onClick={() => setOfrecer(null)}>Cerrar</Button>
          </span>
        </Panel>
      )}

      <section data-tour="agenda" aria-labelledby="agenda-titulo">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 id="agenda-titulo" className="sr-only">Agenda del {fmtDia(fecha)}</h2>
          <div className="flex items-center gap-1" role="group" aria-label="Día">
            <IconButton label="Día anterior" className="!h-11 !w-11 border border-borde-control" onClick={() => irDia(addDays(fecha, -1))}><ChevronLeft className="h-5 w-5" aria-hidden /></IconButton>
            <DateField aria-label="Día de la agenda" className="!h-11 !w-[10.5rem]" value={fecha} onChange={e => e.target.value && irDia(e.target.value)} />
            <IconButton label="Día siguiente" className="!h-11 !w-11 border border-borde-control" onClick={() => irDia(addDays(fecha, 1))}><ChevronRight className="h-5 w-5" aria-hidden /></IconButton>
            <Button variant="secondary" className="!h-11" disabled={esHoy} onClick={() => irDia(hoy)}>Hoy</Button>
          </div>
          <Select className="w-52 [&_select]:!h-11" value={esp} onChange={e => setEsp(e.target.value)} aria-label="Especialidad">
            <option value="">Todas las especialidades</option>
            {opciones.data?.especialidades.map(e => <option key={e.codigo} value={e.codigo}>{e.nombre}</option>)}
          </Select>
        <div className="contents" role="group" aria-label="Filtrar por estado (cada número cuenta las citas de ese estado)">
          {GRUPOS.filter(g => n(g) > 0 || sel.includes(g.id)).map(g => {
            const on = sel.includes(g.id), I = g.icono
            return (
              <button key={g.id} type="button" aria-pressed={on} onClick={() => setSel(s => (on ? s.filter(x => x !== g.id) : [...s, g.id]))}
                className={cx('inline-flex h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold', on ? 'border-petroleo bg-petroleo text-white' : g.id === 'por_llenar' && n(g) ? 'border-cupo-borde bg-cupo text-cupo-fg' : 'border-borde-control bg-superficie text-tinta hover:bg-fondo')}>
                <I className="h-4 w-4" aria-hidden />{g.label}<span className={cx('nums rounded-full px-1.5 text-xs', on ? 'bg-white/20' : 'bg-linea text-tinta')}>{n(g)}</span>
              </button>
            )
          })}
          {sel.length > 0 && <Button variant="ghost" className="!h-11" icon={<X className="h-4 w-4" aria-hidden />} onClick={() => setSel([])}>Quitar filtros</Button>}
          <span className="sr-only" aria-live="polite">{lista.length} citas mostradas</span>
        </div>

          {ancho && (
            <div role="group" aria-label="Vista de la agenda" className="ml-auto inline-flex shrink-0 rounded-control border border-borde-control bg-superficie">
              {([['columnas', 'Por profesional', Columns3], ['lista', 'Lista', List]] as const).map(([id, label, I]) => (
                <button key={id} type="button" aria-pressed={vistaSel === id} onClick={() => setVista(id)}
                  className={cx('inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-sm font-semibold', vistaSel === id ? 'bg-petroleo text-white' : 'text-tinta-2 hover:bg-fondo')}><I className="h-4 w-4" aria-hidden />{label}</button>
              ))}
            </div>
          )}
        </div>
        <Panel as="div" data-agenda className="min-w-0">
          {(ag.loading || opciones.loading) && !ag.data ? <LoadingBlock what="la agenda" rows={6} />
            : ag.error && !ag.data ? <ErrorState msg={ag.error} onRetry={refresh} />
            : !ag.data ? null
            : items.length === 0 && !profs.length ? <EmptyState icon={<CalendarClock className="h-6 w-6" aria-hidden />} title="No hay citas este día">Cambia de día o de especialidad.</EmptyState>
            : vista === 'columnas'
              ? <Columnas fecha={fecha} ahora={ahora} esHoy={esHoy} items={items} profs={profs} personas={personas} puedeOperar={puedeOperar} visible={visible} filtrando={gruposAct.length > 0} onAccion={onAccion} />
              : lista.length === 0
                ? <EmptyState icon={<ListChecks className="h-6 w-6" aria-hidden />} title="Ninguna cita coincide con los filtros" action={<Button variant="secondary" onClick={() => setSel([])}>Quitar filtros</Button>} />
                : <Lista ahora={ahora} esHoy={esHoy} items={lista} personas={personas} puedeOperar={puedeOperar} acciones={acciones} />}
        </Panel>
      </section>

      <Suspense fallback={null}>
        {citaAbierta && <DetallePanel key={citaAbierta} id={citaAbierta} onClose={cerrarDetalle} puedeOperar={puedeOperar} onAccion={onAccion} diferida={dif.mapa.get(citaAbierta)} />}
        {cancelar && <CancelarDialog cita={cancelar} onClose={() => setCancelar(null)} onLibera={alLiberar} />}
        {noAsistio && <NoAsistioDialog cita={noAsistio} onClose={() => setNoAsistio(null)} />}
      </Suspense>

      {dif.lista.length > 0 && (
        <div className="pointer-events-none fixed inset-x-3 bottom-20 z-[75] flex flex-col items-start gap-2 md:bottom-5 md:left-[17rem] md:inset-x-auto">
          {dif.lista.map(d => {
            const seg = Math.max(0, Math.ceil((d.hasta - dif.ahora) / 1000))
            return (
              <div key={d.id} role="status" className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-panel border border-linea bg-superficie p-3 shadow-flota">
                <p className="min-w-0 flex-1 text-base text-tinta"><strong>{d.accion === 'llego' ? 'Llegó' : 'Atendida'}: {d.persona}.</strong> <span className="nums text-tinta-2">Se guarda en {seg} s.</span></p>
                <Button variant="secondary" className="!h-11" onClick={() => dif.deshacer(d.id)}>Deshacer</Button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
