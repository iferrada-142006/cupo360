import { KeyboardEvent, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Calendar, CalendarCheck, Check, LogIn, Minus, UserX, X, CalendarClock, ChevronLeft, ChevronRight, ChevronsDown, Eye, EyeOff, MoreHorizontal, TriangleAlert, ListChecks, CircleDashed } from 'lucide-react'
import { go } from '../App'
import { useApp, useDebounced, useDevolverFoco, useFetch, useIsMobile } from '../components/ui'
import { Button, DateField, EmptyState, ErrorState, Field, FilterChip, IconButton, LoadingBlock, Panel, PageHeader, RiskBadge, Riesgo, SearchField, SegmentedControl, Select, SlotBlock, StatusBadge, Tooltip, cx, CupoEstado } from '../components/kit'
import { estadoLabel, fmtDia, plural } from '../lib/fmt'

export type Cita = {
  id: string; inicio: string; fin: string; duracion_min: number; profesional_id: string; box: string; centro_id: string; paciente_id: string
  especialidad_codigo: string; especialidad_oficial: string; especialidad_dataset: string; estado: string; origen: string
  cita_original_id: string | null; oferta_id: number | null; cancelada_en: string | null
  riesgo: Riesgo
  acciones: { estado: string; etiqueta: string }[]
  cupo?: { id: number; estado: string; cita_reemplazo_id: string | null } | null; elegibilidad_cupo?: string
}
export type Detalle = Cita & { eventos: { estado_anterior: string | null; estado_nuevo: string; ocurrido_en: string; actor: string; nota: string | null }[]; reemplazos: string[]; si_cancela_ahora?: { libera_cupo: boolean; motivo: string } }

const DetallePanel = lazy(() => import('./AgendaOverlays').then(m => ({ default: m.DetallePanel })))
const ConfirmarAccion = lazy(() => import('./AgendaOverlays').then(m => ({ default: m.ConfirmarAccion })))
const MasAcciones = lazy(() => import('./AgendaOverlays').then(m => ({ default: m.MasAcciones })))

const TERMINALES = ['atendida', 'no_asistio', 'cancelada']
const GRUPOS_ESTADO: { id: string; label: string; estados: string[] }[] = [
  { id: 'atender', label: 'Por atender', estados: ['agendada', 'confirmada'] },
  { id: 'sala', label: 'En sala', estados: ['llego'] },
  { id: 'atendidas', label: 'Atendidas', estados: ['atendida'] },
  { id: 'noasistio', label: 'No asistieron', estados: ['no_asistio'] },
  { id: 'canceladas', label: 'Canceladas', estados: ['cancelada'] },
]
const mins = (iso: string) => +iso.slice(11, 13) * 60 + +iso.slice(14, 16)
const addDays = (d: string, n: number) => { const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n)); return t.toISOString().slice(0, 10) }
const dropCancel = (a: { estado: string }) => a.estado !== 'cancelada' && a.estado !== 'no_asistio'

export default function Agenda({ params }: { params: URLSearchParams }) {
  const { ahora, puedeOperar } = useApp()
  const mobile = useIsMobile()
  const [fecha, setFecha] = useState(params.get('fecha') || '')
  const [esp, setEsp] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const [q, setQ] = useState(params.get('q') || '')
  const [vistaSel, setVista] = useState<'linea' | 'prof' | 'tabla'>('linea')
  const [verTerminadas, setVerTerminadas] = useState(false)
  const [detalle, setDetalle] = useState<string | null>(null)
  const [confirmar, setConfirmar] = useState<{ cita: Cita; accion: string } | null>(null)
  const [banner, setBanner] = useState<{ cupo: number; cita: string } | null>(null)
  const dq = useDebounced(q)
  useDevolverFoco(!!detalle)
  useEffect(() => { if (!fecha && ahora) setFecha(ahora.slice(0, 10)) }, [ahora, fecha])
  const cat = useFetch<{ especialidades: { codigo: string; nombre_oficial: string }[] }>('/catalogos')
  const qs = `/agenda?fecha=${fecha}${esp ? `&especialidad=${esp}` : ''}${dq ? `&q=${encodeURIComponent(dq)}` : ''}`
  const { data, error, loading } = useFetch<{ items: Cita[]; total: number }>(fecha ? qs : null)
  const hoy = ahora.slice(0, 10)
  const esHoy = !!fecha && fecha === hoy
  const vista = mobile ? 'lista' : vistaSel

  const items = data?.items ?? []
  const conteo = (ids: string[]) => items.filter(c => ids.includes(c.estado)).length
  const chipsActivos = GRUPOS_ESTADO.filter(g => sel.includes(g.id))
  const filtradas = useMemo(() => (chipsActivos.length ? items.filter(c => chipsActivos.some(g => g.estados.includes(c.estado))) : items), [items, sel]) // eslint-disable-line react-hooks/exhaustive-deps
  const plegar = (vista === 'tabla' || vista === 'prof' || vista === 'lista') && esHoy && !verTerminadas && chipsActivos.length === 0
  const visibles = plegar ? filtradas.filter(c => !TERMINALES.includes(c.estado)) : filtradas
  const plegadas = filtradas.length - visibles.length
  const abrirAccion = (cita: Cita) => (accion: string) => setConfirmar({ cita, accion })

  const irAhora = () => {
    if (vista === 'linea') document.querySelector<HTMLElement>('[data-timeline-scroll]')?.dispatchEvent(new CustomEvent('ir-ahora'))
    else document.querySelector('[data-ahora-target]')?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  return (
    <div>
      {!puedeOperar && <PageHeader sub="Perfil de solo lectura: las acciones se ocultan. Cambie a «Secretaria de admisión» para operar." />}
      {banner && (
        <Panel className="mb-3 flex flex-wrap items-center gap-3 border-cupo-borde/60 bg-cupo p-3 text-cupo-fg" role="status">
          <SlotBlock estado="disponible" className="h-6 w-9 shrink-0 !bg-cupo" aria-hidden />
          <span className="min-w-0 flex-1 text-sm"><strong>Cita {banner.cita} cancelada. Cupo liberado.</strong> Ya puede ofrecerlo a la lista de espera.</span>
          <span className="flex gap-2"><Button variant="primary" onClick={() => go('recuperacion', { cupo: banner.cupo })}>Ofrecer cupo</Button><Button variant="secondary" onClick={() => setBanner(null)}>Cerrar</Button></span>
        </Panel>
      )}

      <Panel className="mb-3 p-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Fecha" htmlFor="fecha">
            <div className="flex items-center gap-1">
              <IconButton label="Día anterior" disabled={!fecha} onClick={() => setFecha(addDays(fecha, -1))} className="border border-borde-control"><ChevronLeft className="h-4 w-4" aria-hidden /></IconButton>
              <DateField id="fecha" value={fecha} onChange={e => e.target.value && setFecha(e.target.value)} />
              <IconButton label="Día siguiente" disabled={!fecha} onClick={() => setFecha(addDays(fecha, 1))} className="border border-borde-control"><ChevronRight className="h-4 w-4" aria-hidden /></IconButton>
            </div>
          </Field>
          <div className="flex gap-1" role="group" aria-label="Días de la agenda">
            {['2026-12-16', '2026-12-17', '2026-12-18'].map(d => <FilterChip key={d} pressed={fecha === d} onClick={() => setFecha(d)}>{fmtDia(d)}</FilterChip>)}
          </div>
          <Field label="Especialidad" htmlFor="esp" className="min-w-[11rem]">
            <Select id="esp" value={esp} onChange={e => setEsp(e.target.value)}>
              <option value="">Todas</option>
              {cat.data?.especialidades.map(e => <option key={e.codigo} value={e.codigo}>{e.nombre_oficial}</option>)}
            </Select>
          </Field>
          <Field label="Buscar cita o paciente" htmlFor="q" className="w-48 max-md:w-full max-md:flex-1">
            <SearchField id="q" label="Buscar cita o paciente" value={q} onChange={setQ} placeholder="CIT-0068 o PAC-052" />
          </Field>
          {esHoy && vista !== 'lista' && <Button variant="secondary" className="ml-auto" icon={<CalendarClock className="h-4 w-4" aria-hidden />} onClick={irAhora}>Ir a ahora</Button>}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-linea pt-3">
          {GRUPOS_ESTADO.map(g => (
            <FilterChip key={g.id} pressed={sel.includes(g.id)} count={conteo(g.estados)} onClick={() => setSel(s => (s.includes(g.id) ? s.filter(x => x !== g.id) : [...s, g.id]))}>{g.label}</FilterChip>
          ))}
          {sel.length > 0 && <Button size="sm" variant="ghost" onClick={() => setSel([])}>Quitar filtros</Button>}
          <span className="text-xs text-tinta-2 max-lg:basis-full" aria-live="polite">
            {fecha ? <>{plural(filtradas.length, 'cita', 'citas')}{filtradas.length !== items.length && ` de ${items.length}`}{esHoy ? '' : fecha < hoy ? ' · día pasado' : ' · día futuro'}</> : ''}
          </span>
          {!mobile && (
            <div className="ml-auto">
              <SegmentedControl label="Vista de la agenda" value={vistaSel} onChange={setVista} options={[
                { id: 'linea', label: 'Línea de tiempo' }, { id: 'prof', label: 'Por profesional' }, { id: 'tabla', label: 'Tabla' }]} />
            </div>
          )}
        </div>
      </Panel>

      {loading && !data && <Panel><LoadingBlock what="agenda" rows={6} /></Panel>}
      {error && <Panel><ErrorState msg={error} /></Panel>}
      {data && items.length === 0 && <Panel><EmptyState icon={<CalendarClock className="h-6 w-6" aria-hidden />} title="No hay citas con estos filtros">Pruebe con otra fecha, quite la especialidad o borre la búsqueda.</EmptyState></Panel>}
      {data && items.length > 0 && filtradas.length === 0 && <Panel><EmptyState icon={<ListChecks className="h-6 w-6" aria-hidden />} title="Ninguna cita coincide con los estados elegidos" action={<Button variant="secondary" onClick={() => setSel([])}>Quitar filtros de estado</Button>} /></Panel>}

      {filtradas.length > 0 && vista === 'linea' && <Timeline items={filtradas} ahora={ahora} esHoy={esHoy} onOpen={setDetalle} selected={detalle} />}
      {filtradas.length > 0 && (vista === 'prof' || vista === 'tabla') && (
        <Panel>
          {(plegadas > 0 || (esHoy && verTerminadas && chipsActivos.length === 0)) && (
            <div className="flex flex-wrap items-center gap-3 border-b border-linea bg-fondo px-3 py-2 text-sm text-tinta-2 rounded-t-panel">
              {plegadas > 0 ? <span>{plural(plegadas, 'cita terminada plegada', 'citas terminadas plegadas')}.</span> : <span>Mostrando también las citas terminadas.</span>}
              <Button size="sm" variant="secondary" className="ml-auto" icon={plegadas > 0 ? <Eye className="h-4 w-4" aria-hidden /> : <EyeOff className="h-4 w-4" aria-hidden />} onClick={() => setVerTerminadas(v => !v)}>{plegadas > 0 ? 'Mostrar terminadas' : 'Plegar terminadas'}</Button>
            </div>
          )}
          {visibles.length === 0 ? <EmptyState icon={<ChevronsDown className="h-6 w-6" aria-hidden />} title="No quedan citas por atender en este día" action={<Button variant="secondary" onClick={() => setVerTerminadas(true)}>Mostrar terminadas</Button>} /> : <TablaCitas items={visibles} agrupar={vista === 'prof'} ahora={ahora} esHoy={esHoy} puedeOperar={puedeOperar} onDetalle={setDetalle} onAccion={abrirAccion} />}
        </Panel>
      )}
      {filtradas.length > 0 && vista === 'lista' && plegadas > 0 && (
        <Panel className="mb-3 flex flex-wrap items-center gap-3 bg-fondo p-3 text-sm text-tinta-2"><span>{plural(plegadas, 'cita terminada plegada', 'citas terminadas plegadas')}.</span><Button size="sm" variant="secondary" className="ml-auto" onClick={() => setVerTerminadas(true)}>Mostrar terminadas</Button></Panel>
      )}
      {filtradas.length > 0 && vista === 'lista' && verTerminadas && esHoy && chipsActivos.length === 0 && <div className="mb-3"><Button size="sm" variant="secondary" onClick={() => setVerTerminadas(false)}>Plegar terminadas</Button></div>}
      {filtradas.length > 0 && vista === 'lista' && visibles.length > 0 && <ListaMovil items={visibles} puedeOperar={puedeOperar} onDetalle={setDetalle} onAccion={abrirAccion} />}
      {filtradas.length > 0 && vista === 'lista' && visibles.length === 0 && <Panel><EmptyState title="No quedan citas por atender en este día" action={<Button variant="secondary" onClick={() => setVerTerminadas(true)}>Mostrar terminadas</Button>} /></Panel>}

      <Suspense fallback={null}>
      {detalle && <DetallePanel id={detalle} onClose={() => setDetalle(null)} puedeOperar={puedeOperar} onAccion={(c, a) => setConfirmar({ cita: c, accion: a })} onVer={setDetalle} />}
      {confirmar && <ConfirmarAccion {...confirmar} onClose={() => setConfirmar(null)} onCupo={(cupo, cita) => { setBanner({ cupo, cita }); setDetalle(null) }} />}
      </Suspense>
    </div>
  )
}

/* ───────── Línea de tiempo ───────── */
const LABEL_W = 132
const PX_HORA = 168
function estiloBloque(c: Cita): { cls: string; slot?: CupoEstado } {
  if (c.origen === 'reemplazo') return { cls: '', slot: 'recuperado' }
  if (c.estado === 'cancelada' && c.cupo) {
    if (c.cupo.estado === 'disponible' || c.cupo.estado === 'en_oferta' || c.cupo.estado === 'expirado' || c.cupo.estado === 'sin_candidatos') return { cls: '', slot: c.cupo.estado as CupoEstado }
  }
  const pendiente = !TERMINALES.includes(c.estado)
  const tono = c.estado === 'agendada' ? 'est-agendada' : c.estado === 'confirmada' ? 'est-confirmada' : c.estado === 'llego' ? 'est-llego' : c.estado === 'atendida' ? 'est-atendida' : c.estado === 'no_asistio' ? 'est-noasistio' : 'est-cancelada'
  const t = {
    'est-agendada': 'text-est-agendada-fg bg-est-agendada-bg border-est-agendada-fg', 'est-confirmada': 'text-est-confirmada-fg bg-est-confirmada-bg border-est-confirmada-fg',
    'est-llego': 'text-est-llego-fg bg-est-llego-bg border-est-llego-fg', 'est-atendida': 'text-est-atendida-fg bg-est-atendida-bg border-est-atendida-bg',
    'est-noasistio': 'text-est-noasistio-fg bg-est-noasistio-bg border-est-noasistio-bg', 'est-cancelada': 'text-est-cancelada-fg bg-est-cancelada-bg border-est-cancelada-bg',
  }[tono]
  return { cls: cx(t, 'border', pendiente ? 'border-2 bg-superficie font-semibold shadow-sm' : 'border-transparent') }
}
const ICONO_ESTADO: Record<string, typeof Check> = { agendada: Calendar, confirmada: CalendarCheck, llego: LogIn, atendida: Check, no_asistio: UserX, cancelada: X }
void Minus

function Timeline({ items, ahora, esHoy, onOpen, selected }: { items: Cita[]; ahora: string; esHoy: boolean; onOpen: (id: string) => void; selected: string | null }) {
  const scroller = useRef<HTMLDivElement>(null)
  const { h0, h1 } = useMemo(() => {
    const ini = Math.min(...items.map(c => mins(c.inicio))), fin = Math.max(...items.map(c => mins(c.fin)))
    return { h0: Math.floor(ini / 60), h1: Math.max(Math.ceil(fin / 60), Math.floor(ini / 60) + 4) }
  }, [items])
  const total = (h1 - h0) * 60
  const pct = (m: number) => ((m - h0 * 60) / total) * 100
  const filas = useMemo(() => {
    const m = new Map<string, Cita[]>()
    items.forEach(c => { const k = `${c.profesional_id}|${c.box}`; m.set(k, [...(m.get(k) || []), c]) })
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, cs]) => {
      const orden = [...cs].sort((a, b) => a.inicio.localeCompare(b.inicio) || a.id.localeCompare(b.id))
      const lanes: number[] = []
      const conLane = orden.map(c => {
        const ini = mins(c.inicio)
        let l = lanes.findIndex(fin => fin <= ini)
        if (l < 0) { l = lanes.length; lanes.push(0) }
        lanes[l] = mins(c.fin)
        return { c, lane: l }
      })
      return { k, prof: k.split('|')[0], box: k.split('|')[1], esp: cs[0].especialidad_oficial, items: conLane, lanes: lanes.length }
    })
  }, [items])
  const ahoraMin = esHoy ? mins(ahora) : null
  const ahoraVisible = ahoraMin !== null && ahoraMin >= h0 * 60 && ahoraMin <= h1 * 60
  const centrar = () => {
    const el = scroller.current
    if (!el || ahoraMin === null) return
    const trackW = el.scrollWidth - LABEL_W
    el.scrollTo({ left: Math.max(0, (pct(ahoraMin) / 100) * trackW - (el.clientWidth - LABEL_W) / 3), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  useEffect(() => { centrar() }, [esHoy, h0, h1]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    el.addEventListener('ir-ahora', centrar)
    return () => el.removeEventListener('ir-ahora', centrar)
  })

  const teclas = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement
    if (!t.matches('button[data-cita]')) return
    const f = Number(t.dataset.fila), ini = Number(t.dataset.ini)
    const todos = [...(scroller.current?.querySelectorAll<HTMLButtonElement>('button[data-cita]') ?? [])]
    const enFila = (n: number) => todos.filter(b => Number(b.dataset.fila) === n).sort((a, b) => Number(a.dataset.ini) - Number(b.dataset.ini) || a.offsetTop - b.offsetTop)
    let dest: HTMLButtonElement | undefined
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const fila = enFila(f); const i = fila.indexOf(t as HTMLButtonElement)
      dest = fila[i + (e.key === 'ArrowRight' ? 1 : -1)]
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      for (let n = f + (e.key === 'ArrowDown' ? 1 : -1); n >= 0 && n < filas.length && !dest; n += e.key === 'ArrowDown' ? 1 : -1) {
        dest = enFila(n).sort((a, b) => Math.abs(Number(a.dataset.ini) - ini) - Math.abs(Number(b.dataset.ini) - ini))[0]
      }
    } else return
    if (dest) { e.preventDefault(); dest.focus(); dest.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
  }
  const horas = Array.from({ length: h1 - h0 + 1 }, (_, i) => h0 + i)
  const rejilla = { backgroundImage: `repeating-linear-gradient(to right, var(--linea) 0 1px, transparent 1px ${100 / (h1 - h0)}%)` }

  return (
    <Panel className="overflow-hidden">
      <div ref={scroller} data-timeline-scroll tabIndex={-1} className="scroll-thin overflow-x-auto" onKeyDown={teclas} role="group" aria-label="Línea de tiempo de la agenda. Use las flechas para moverse entre citas y Enter para abrir el detalle.">
        <div style={{ minWidth: LABEL_W + (h1 - h0) * PX_HORA }}>
          <div className="flex border-b border-linea bg-fondo">
            <div style={{ width: LABEL_W }} className="sticky left-0 z-20 shrink-0 border-r border-linea bg-fondo px-3 py-2 text-xs font-semibold text-tinta-2">Profesional y box</div>
            <div className="relative h-9 flex-1">
              {horas.slice(0, -1).map(h => <span key={h} className="nums absolute top-2 -translate-x-1/2 text-xs font-semibold text-tinta-2" style={{ left: `${pct(h * 60)}%`, ...(h === h0 ? { transform: 'none', paddingLeft: 4 } : {}) }}>{String(h).padStart(2, '0')}:00</span>)}
              {ahoraVisible && <span className="nums absolute top-1.5 -translate-x-1/2 rounded-tag bg-accion px-1.5 py-0.5 text-xs font-semibold text-white" style={{ left: `${pct(ahoraMin!)}%` }}>Ahora {ahora.slice(11, 16)}</span>}
            </div>
          </div>
          {filas.map((f, fi) => (
            <div key={f.k} className="flex border-b border-linea last:border-b-0">
              <div style={{ width: LABEL_W }} className="sticky left-0 z-20 shrink-0 border-r border-linea bg-superficie px-3 py-2">
                <div className="text-sm font-semibold text-tinta">{f.prof}</div>
                <div className="truncate text-xs text-tinta-2" title={f.esp}>Box {f.box} · {f.esp}</div>
              </div>
              <div className="relative flex-1" style={{ ...rejilla, height: f.lanes * 48 + 8 }}>
                {ahoraVisible && <span aria-hidden className="absolute inset-y-0 z-10 w-0.5 bg-accion" style={{ left: `${pct(ahoraMin!)}%` }} />}
                {f.items.map(({ c, lane }) => {
                  const est = estiloBloque(c)
                  const ancho = c.duracion_min / total * 100
                  const aria = `${c.paciente_id} ${c.inicio.slice(11, 16)}, ${estadoLabel(c.estado)}${c.origen === 'reemplazo' ? `, reemplazo de ${c.cita_original_id}` : ''}${c.estado === 'cancelada' && c.cupo ? `, cupo ${estadoLabel(c.cupo.estado).toLowerCase()}` : ''}${c.riesgo.marca ? ', riesgo de inasistencia' : ''}. ${c.id}`
                  const cuerpo = (
                    <>
                      <span className="nums block truncate text-xs font-semibold leading-4">{c.paciente_id}{' '}</span>
                      <span className="nums flex items-center gap-1 text-xs leading-4">
                        {c.origen === 'reemplazo' ? <CircleDashed className="h-3 w-3 shrink-0" aria-hidden /> : (() => { const I = ICONO_ESTADO[c.estado] || Check; return <I className="h-3 w-3 shrink-0" aria-hidden /> })()}
                        {c.inicio.slice(11, 16)}
                        {c.riesgo.marca && <TriangleAlert className="ml-auto h-3.5 w-3.5 shrink-0 text-est-riesgo-fg" aria-hidden />}
                      </span>
                    </>
                  )
                  const pos = { left: `calc(${pct(mins(c.inicio))}% + 1px)`, width: `calc(${ancho}% - 2px)`, top: 4 + lane * 48, height: 40 }
                  const comun = { 'data-cita': c.id, 'data-fila': fi, 'data-ini': mins(c.inicio), onClick: () => onOpen(c.id), 'aria-label': aria, 'aria-haspopup': 'dialog' as const }
                  const ring = selected === c.id ? 'ring-2 ring-tinta ring-offset-1' : ''
                  return est.slot
                    ? <SlotBlock key={c.id} estado={est.slot} className={cx('absolute overflow-hidden', ring)} style={pos}>
                        <button type="button" {...comun} className="relative block h-full w-full px-1 py-0.5 text-left">{cuerpo}</button>
                      </SlotBlock>
                    : <button key={c.id} type="button" {...comun} style={pos} className={cx('absolute overflow-hidden rounded-[6px] px-1 py-0.5 text-left transition-shadow hover:shadow-flota', est.cls, ring)}>{cuerpo}</button>
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      <Leyenda />
    </Panel>
  )
}
function Leyenda() {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-linea bg-fondo px-3 py-2 text-xs text-tinta-2 rounded-b-panel">
      <span className="font-semibold text-tinta">Cómo leerla:</span>
      <span className="flex items-center gap-1.5"><span className="inline-block h-4 w-6 rounded-[4px] border-2 border-est-confirmada-fg bg-superficie" aria-hidden />Pendiente (agendada, confirmada o en sala)</span>
      <span className="flex items-center gap-1.5"><span className="inline-block h-4 w-6 rounded-[4px] bg-est-atendida-bg" aria-hidden />Terminada</span>
      <span className="flex items-center gap-1.5"><SlotBlock estado="disponible" className="h-4 w-6 !border" aria-hidden />Cupo liberado</span>
      <span className="flex items-center gap-1.5"><SlotBlock estado="recuperado" className="h-4 w-6 !border" aria-hidden />Cupo recuperado</span>
      <span className="flex items-center gap-1.5"><TriangleAlert className="h-3.5 w-3.5 text-est-riesgo-fg" aria-hidden />Riesgo de inasistencia</span>
    </div>
  )
}

/* ───────── Acciones por cita ───────── */
function Acciones({ c, puedeOperar, onAccion, onDetalle }: { c: Cita; puedeOperar: boolean; onAccion: (a: string) => void; onDetalle: (id: string) => void }) {
  const principal = c.acciones.find(dropCancel)
  const cancelar = c.acciones.find(a => a.estado === 'cancelada')
  const inasist = c.acciones.find(a => a.estado === 'no_asistio')
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {puedeOperar && principal && <Button size="sm" variant="primary" onClick={() => onAccion(principal.estado)}>{principal.etiqueta}</Button>}
      {puedeOperar && cancelar && <Button size="sm" variant="danger-outline" onClick={() => onAccion('cancelada')}>{cancelar.etiqueta}</Button>}
      {puedeOperar && inasist && <Suspense fallback={<IconButton label={`Más acciones de ${c.id}`} size="sm"><MoreHorizontal className="h-4 w-4" aria-hidden /></IconButton>}><MasAcciones id={c.id} etiqueta={inasist.etiqueta} onSelect={() => onAccion('no_asistio')} /></Suspense>}
      {puedeOperar && c.cupo && c.cupo.estado !== 'recuperado' && <Button size="sm" variant="secondary" onClick={() => go('recuperacion', { cupo: c.cupo!.id })}>Ver cupo</Button>}
      {c.cupo?.cita_reemplazo_id && <Button size="sm" variant="secondary" onClick={() => onDetalle(c.cupo!.cita_reemplazo_id!)}>Ver reemplazo</Button>}
    </div>
  )
}
const cupoTexto = (c: Cita) => (c.estado === 'cancelada' ? (c.cupo ? `Cupo ${estadoLabel(c.cupo.estado).toLowerCase()}` : c.elegibilidad_cupo || '') : '')

/* ───────── Tabla (por profesional / plana) ───────── */
function TablaCitas({ items, agrupar, ahora, esHoy, puedeOperar, onDetalle, onAccion }: { items: Cita[]; agrupar: boolean; ahora: string; esHoy: boolean; puedeOperar: boolean; onDetalle: (id: string) => void; onAccion: (c: Cita) => (a: string) => void }) {
  const grupos = useMemo(() => {
    if (!agrupar) return [['', items] as [string, Cita[]]]
    const m = new Map<string, Cita[]>()
    items.forEach(c => { const k = `${c.profesional_id} · Box ${c.box} · ${c.especialidad_oficial}`; m.set(k, [...(m.get(k) || []), c]) })
    return [...m.entries()]
  }, [items, agrupar])
  const primeraFutura = esHoy ? items.find(c => c.inicio >= ahora && !TERMINALES.includes(c.estado))?.id : undefined
  return (
    <div className="scroll-thin max-h-[calc(100vh-15rem)] min-h-[16rem] overflow-auto rounded-b-panel">
      <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
        <caption className="sr-only">Citas del día</caption>
        <thead>
          <tr>{['Hora', 'Paciente', ...(agrupar ? [] : ['Profesional y box']), 'Especialidad', 'Estado', 'Acciones'].map(h => <th key={h} scope="col" className={cx('sticky top-0 z-10 border-b border-linea bg-fondo px-3 py-2 text-left text-xs font-semibold text-tinta-2', h === 'Acciones' && 'text-right')}>{h}</th>)}</tr>
        </thead>
        {grupos.map(([g, rows]) => (
          <tbody key={g || 'todas'}>
            {agrupar && <tr><th colSpan={5} scope="colgroup" className="sticky top-[33px] z-[5] border-b border-linea bg-est-llego-bg px-3 py-1.5 text-left text-xs font-semibold text-petroleo">{g}</th></tr>}
            {rows.map(c => {
              const term = TERMINALES.includes(c.estado)
              return (
                <tr key={c.id} data-ahora-target={c.id === primeraFutura ? '' : undefined} className={cx('hover:bg-fondo/70', term && 'bg-fondo/50')}>
                  <td className="nowrap-code whitespace-nowrap border-b border-linea px-3 py-2.5 align-middle"><strong className="text-base">{c.inicio.slice(11, 16)}</strong><div className="text-xs text-tinta-2">{c.duracion_min} min</div></td>
                  <td className="border-b border-linea px-3 py-2.5 align-middle">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><strong className="nowrap-code">{c.paciente_id}</strong><RiskBadge riesgo={c.riesgo} compact /></div>
                    <button type="button" className="nowrap-code text-xs text-accion underline decoration-dotted underline-offset-2 hover:text-accion-hover" onClick={() => onDetalle(c.id)}>{c.id}</button>
                    {c.origen === 'reemplazo' && <span className="ml-1.5 inline-flex items-center gap-1 rounded-tag bg-est-llego-bg px-1.5 text-xs font-semibold text-est-llego-fg">Reemplazo de {c.cita_original_id}</span>}
                  </td>
                  {!agrupar && <td className="whitespace-nowrap border-b border-linea px-3 py-2.5 align-middle">{c.profesional_id}<div className="text-xs text-tinta-2">Box {c.box}</div></td>}
                  <td className="border-b border-linea px-3 py-2.5 align-middle"><Tooltip content={`Código ${c.especialidad_codigo}, Norma Técnica N°231${c.especialidad_dataset !== c.especialidad_oficial ? `. En el archivo de origen: «${c.especialidad_dataset}»` : ''}`}><span>{c.especialidad_oficial}</span></Tooltip></td>
                  <td className="border-b border-linea px-3 py-2.5 align-middle"><StatusBadge estado={c.estado} />{cupoTexto(c) && <div className="mt-0.5 text-xs text-tinta-2">{cupoTexto(c)}</div>}</td>
                  <td className="border-b border-linea px-3 py-2.5 align-middle"><div className="flex justify-end"><Acciones c={c} puedeOperar={puedeOperar} onAccion={onAccion(c)} onDetalle={onDetalle} /></div></td>
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>
    </div>
  )
}

/* ───────── Lista móvil: por hora, tarjetas con acciones de 44 px ───────── */
function ListaMovil({ items, puedeOperar, onDetalle, onAccion }: { items: Cita[]; puedeOperar: boolean; onDetalle: (id: string) => void; onAccion: (c: Cita) => (a: string) => void }) {
  const porHora = useMemo(() => {
    const m = new Map<string, Cita[]>()
    ;[...items].sort((a, b) => a.inicio.localeCompare(b.inicio) || a.id.localeCompare(b.id)).forEach(c => { const k = c.inicio.slice(11, 16); m.set(k, [...(m.get(k) || []), c]) })
    return [...m.entries()]
  }, [items])
  return (
    <div className="space-y-3">
      {porHora.map(([h, cs]) => (
        <section key={h} aria-label={`Citas de las ${h}`}>
          <h2 className="nums mb-1.5 text-base font-semibold text-tinta">{h}</h2>
          <ul className="space-y-2">
            {cs.map(c => (
              <li key={c.id}>
                <Panel as="div" className={cx('p-3', TERMINALES.includes(c.estado) && 'bg-fondo/60')}>
                  <button type="button" className="block w-full text-left" onClick={() => onDetalle(c.id)}>
                    <span className="flex items-center justify-between gap-2"><strong className="nums text-base">{c.paciente_id}</strong><StatusBadge estado={c.estado} /></span>
                    <span className="mt-0.5 block text-sm text-tinta-2">{c.especialidad_oficial} · {c.duracion_min} min · {c.profesional_id}, box {c.box}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-2"><RiskBadge riesgo={c.riesgo} /><span className="text-xs text-tinta-2">{c.id}{c.origen === 'reemplazo' ? ` · reemplazo de ${c.cita_original_id}` : ''}</span></span>
                    {cupoTexto(c) && <span className="mt-1 block text-xs text-tinta-2">{cupoTexto(c)}</span>}
                  </button>
                  {(c.acciones.length > 0 || c.cupo) && <div className="mt-3"><Acciones c={c} puedeOperar={puedeOperar} onAccion={onAccion(c)} onDetalle={onDetalle} /></div>}
                </Panel>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

