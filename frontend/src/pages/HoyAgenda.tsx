import { Calendar, CalendarCheck, Check, CircleDashed, Clock, LogIn, Plus, TriangleAlert, UserX, X } from 'lucide-react'
import { useMemo } from 'react'
import { SlotBlock, StatusBadge, cx } from '../components/kit'
import { estadoLabel } from '../lib/fmt'
import { abrirAgendar, go, setParams } from '../lib/nav'
import { Cita, Profesional, cupoTexto, enHorario, esPorLlenar, espCorta, hhmm, mins } from './HoyAcciones'

export const ICONO_ESTADO: Record<string, typeof Check> = { agendada: Calendar, confirmada: CalendarCheck, llego: LogIn, atendida: Check, no_asistio: UserX, cancelada: X }
const TONO: Record<string, string> = {
  agendada: 'text-est-agendada-fg bg-est-agendada-bg border-est-agendada-fg', confirmada: 'text-est-confirmada-fg bg-est-confirmada-bg border-est-confirmada-fg',
  llego: 'text-est-llego-fg bg-est-llego-bg border-est-llego-fg', atendida: 'text-est-atendida-fg bg-est-atendida-bg border-transparent',
  no_asistio: 'text-est-noasistio-fg bg-est-noasistio-bg border-transparent', cancelada: 'text-est-cancelada-fg bg-est-cancelada-bg border-transparent',
}
const PENDIENTE = ['agendada', 'confirmada', 'llego']
const ROW = 56

export type Personas = Map<number, number>
type Props = {
  fecha: string; ahora: string; esHoy: boolean; items: Cita[]; profs: Profesional[]; personas: Personas; puedeOperar: boolean
  visible: (c: Cita) => boolean; filtrando: boolean; onAccion: (c: Cita, a: string) => void
}

function aria(c: Cita, p?: number) {
  const base = `${hhmm(c.inicio)} ${c.paciente_id} ${estadoLabel(c.estado)}${c.riesgo.marca ? ', riesgo de inasistencia' : ''}`
  return esPorLlenar(c) ? `Hora por llenar de ${hhmm(c.inicio)}, ${c.profesional_id}${p !== undefined ? `, ${p} personas podrían tomarla` : ''}` : base
}

/** Vista principal: una columna por profesional y box, horas hacia abajo. */
export function Columnas({ fecha, ahora, esHoy, items, profs, personas, puedeOperar, visible, filtrando, onAccion }: Props) {
  const cols = useMemo(() => {
    const m = new Map<string, Profesional>()
    profs.forEach(p => m.set(`${p.id}|${p.box}`, p))
    items.forEach(c => { const k = `${c.profesional_id}|${c.box}`; if (!m.has(k)) m.set(k, { id: c.profesional_id, box: c.box, especialidad: c.especialidad_oficial, especialidad_codigo: c.especialidad_codigo }) })
    return [...m.values()].sort((a, b) => a.id.localeCompare(b.id))
  }, [profs, items])
  const { ini, fin } = useMemo(() => {
    const habil = enHorario(fecha, 540)
    const ms = items.map(c => mins(c.inicio)), fs = items.map(c => mins(c.fin))
    return { ini: Math.floor(Math.min(...(habil ? [540] : []), ...ms) / 30) * 30, fin: Math.ceil(Math.max(...(habil ? [930] : []), ...fs) / 30) * 30 }
  }, [items, fecha])
  const n = Math.max(0, (fin - ini) / 30)
  const porCelda = useMemo(() => {
    const m = new Map<string, Cita[]>()
    items.forEach(c => { const k = `${c.profesional_id}|${c.box}|${Math.floor((mins(c.inicio) - ini) / 30)}`; m.set(k, [...(m.get(k) || []), c]) })
    return m
  }, [items, ini])
  const ahoraMin = esHoy ? mins(ahora) : null
  const lineaTop = ahoraMin !== null && ahoraMin >= ini && ahoraMin <= fin ? ((ahoraMin - ini) / 30) * ROW : null
  const gridCols = `3.25rem repeat(${cols.length}, minmax(0, 1fr))`

  // Celdas del cuerpo: los tramos vacíos fuera de horario se unen en una sola celda.
  const cuerpo: JSX.Element[] = []
  cols.forEach((p, ci) => {
    for (let r = 0; r < n; r++) {
      const min = ini + r * 30
      const cs = porCelda.get(`${p.id}|${p.box}|${r}`) || []
      const c = cs.find(x => x.estado !== 'cancelada') || cs.find(esPorLlenar) || cs[0]
      const pos = { gridColumn: ci + 2, gridRow: r + 1 }
      if (c) { cuerpo.push(<CeldaCita key={`${p.id}${r}`} c={c} style={pos} personas={personas} puedeOperar={puedeOperar} onAccion={onAccion} atenuada={filtrando && !visible(c)} />); continue }
      if (enHorario(fecha, min)) {
        const pasada = esHoy && ahoraMin !== null && min + 30 <= ahoraMin
        cuerpo.push(<Hueco key={`${p.id}${r}`} style={pos} p={p} fecha={fecha} min={min} pasada={pasada} puedeOperar={puedeOperar} />)
        continue
      }
      let fin2 = r + 1
      while (fin2 < n && !porCelda.has(`${p.id}|${p.box}|${fin2}`) && !enHorario(fecha, ini + fin2 * 30)) fin2++
      cuerpo.push(<div key={`${p.id}${r}`} style={{ gridColumn: ci + 2, gridRow: `${r + 1} / ${fin2 + 1}` }} className="flex items-center justify-center border-b border-l border-linea bg-fondo/70 px-1 text-center text-xs text-tinta-2">Sin horario informado</div>)
      r = fin2 - 1
    }
  })

  return (
    <div>
      <div className="sticky top-[92px] z-20 grid rounded-t-panel border-b border-linea bg-fondo" style={{ gridTemplateColumns: gridCols }}>
        <div className="px-1 py-2 text-xs font-semibold text-tinta-2"><span className="sr-only">Hora</span></div>
        {cols.map(p => (
          <div key={p.id + p.box} className="min-w-0 border-l border-linea px-1.5 py-2">
            <div className="nums text-sm font-semibold leading-4 text-tinta">{p.id} · {p.box}</div>
            <div className="text-xs leading-4 text-tinta-2">{espCorta(p.especialidad)}</div>
          </div>
        ))}
      </div>
      <div className="relative grid" style={{ gridTemplateColumns: gridCols, gridTemplateRows: `repeat(${n}, ${ROW}px)` }}>
        {Array.from({ length: n }, (_, r) => (
          <div key={r} data-slot={ini + r * 30} style={{ gridColumn: 1, gridRow: r + 1 }} className="nums border-b border-linea px-1 pt-1 text-xs font-semibold text-tinta-2">{String(Math.floor((ini + r * 30) / 60)).padStart(2, '0')}:{String((ini + r * 30) % 60).padStart(2, '0')}</div>
        ))}
        {cuerpo}
        {lineaTop !== null && (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: lineaTop }}>
            <span className="nums -mt-3 rounded-tag bg-accion px-1 text-xs font-semibold text-white">{hhmm(ahora)}</span>
            <span className="h-0.5 flex-1 bg-accion" />
          </div>
        )}
      </div>
      {lineaTop !== null && <p className="sr-only">Hora actual: {hhmm(ahora)}</p>}
    </div>
  )
}

function Hueco({ p, fecha, min, pasada, puedeOperar, style }: { p: Profesional; fecha: string; min: number; pasada: boolean; puedeOperar: boolean; style: React.CSSProperties }) {
  const hora = `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
  const base = 'border-b border-l border-linea'
  if (pasada || !puedeOperar) return <div style={style} className={cx(base, 'flex items-center justify-center text-xs text-tinta-2')}><span className="sr-only">Hora libre {hora}</span></div>
  return (
    <div style={style} className={cx(base, 'p-0.5')}>
      <button type="button" aria-label={`Agendar hora a las ${hora}, ${p.id}, box ${p.box}`} onClick={() => abrirAgendar({ profesional: p.id, box: p.box, inicio: `${fecha} ${hora}:00` })}
        className="group flex h-full w-full items-center justify-center gap-1 rounded-[6px] border border-dashed border-transparent text-xs font-semibold text-accion hover:border-accion hover:bg-est-llego-bg focus-visible:border-accion focus-visible:bg-est-llego-bg">
        <span className="inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100"><Plus className="h-3.5 w-3.5" aria-hidden />Agendar</span>
      </button>
    </div>
  )
}

function CeldaCita({ c, personas, puedeOperar, atenuada, style, onAccion }: { c: Cita; personas: Personas; puedeOperar: boolean; atenuada: boolean; style: React.CSSProperties; onAccion: (c: Cita, a: string) => void }) {
  const marco = cx('relative block h-full w-full overflow-hidden rounded-[6px] px-1.5 py-1 text-left', atenuada && 'opacity-35')
  const hora = hhmm(c.inicio)
  const wrap = (child: JSX.Element) => <div style={style} className="border-b border-l border-linea p-0.5">{child}</div>
  if (esPorLlenar(c)) {
    const p = c.cupo ? personas.get(c.cupo.id) : undefined
    const cuerpo = (
      <>
        <span className="flex items-center gap-1 text-sm font-semibold leading-4"><CircleDashed className="h-3.5 w-3.5 shrink-0" aria-hidden />Ofrecer</span>
        <span className="nums block truncate text-xs leading-4">{p !== undefined ? `${p} ${p === 1 ? 'persona' : 'personas'}` : 'por llenar'}</span>
      </>
    )
    return wrap(
      <SlotBlock estado={c.cupo!.estado as 'disponible'} className={cx('h-full', atenuada && 'opacity-35')}>
        {puedeOperar
          ? <a href={`#/llamadas?cupo=${c.cupo!.id}`} aria-label={aria(c, p)} className={cx(marco, 'text-cupo-fg hover:bg-cupo-borde/20')}>{cuerpo}</a>
          : <button type="button" aria-label={aria(c, p)} onClick={() => setParams({ cita: c.id })} className={cx(marco, 'text-cupo-fg')}>{cuerpo}</button>}
      </SlotBlock>,
    )
  }
  const Ic = ICONO_ESTADO[c.estado] || Check
  const tono = TONO[c.estado] || TONO.cancelada
  const nombre = c.origen === 'reemplazo' ? 'Reemplazo' : estadoLabel(c.estado)
  const pr = c.acciones_ui.principal
  const rapida = puedeOperar && pr && pr.accion !== 'ver' ? pr : null
  return wrap(
    <div className="group relative h-full">
      <button type="button" aria-label={aria(c)} aria-haspopup="dialog" onClick={() => setParams({ cita: c.id })}
        className={cx(marco, 'border', tono, PENDIENTE.includes(c.estado) ? 'border-2 !bg-superficie font-semibold' : '', 'hover:shadow-flota')}>
        <span className="nums flex items-center gap-1 text-xs font-semibold leading-4"><span>{hora}</span>{' '}<span className="truncate">{c.paciente_id}</span></span>
        <span className="flex items-center gap-1 text-xs leading-4"><Ic className="h-3.5 w-3.5 shrink-0" aria-hidden />{' '}<span className="truncate">{nombre}</span>{c.riesgo.marca && <TriangleAlert className="ml-auto h-3.5 w-3.5 shrink-0 text-est-riesgo-fg" aria-hidden />}</span>
      </button>
      {rapida && (
        <button type="button" onClick={() => onAccion(c, rapida.accion)} aria-label={`${rapida.etiqueta}: ${c.paciente_id}, ${hora}`}
          className="absolute inset-x-1 bottom-1 hidden h-6 items-center justify-center rounded-[5px] bg-accion text-xs font-semibold text-white hover:bg-accion-hover focus-visible:flex group-focus-within:flex group-hover:[@media(hover:hover)]:flex">{rapida.etiqueta}</button>
      )}
    </div>,
  )
}

/* ───────── Lista ordenada por hora (también la vista en móvil y pantallas estrechas) ───────── */
export function Lista({ ahora, esHoy, items, personas, puedeOperar, acciones }: { ahora: string; esHoy: boolean; items: Cita[]; personas: Personas; puedeOperar: boolean; acciones: (c: Cita) => JSX.Element | null }) {
  const orden = useMemo(() => [...items].sort((a, b) => a.inicio.localeCompare(b.inicio) || a.profesional_id.localeCompare(b.profesional_id)), [items])
  const marca = esHoy ? orden.findIndex(c => c.inicio >= ahora) : -1
  return (
    <ul className="divide-y divide-linea">
      {orden.map((c, i) => {
        const p = c.cupo ? personas.get(c.cupo.id) : undefined
        const llenar = esPorLlenar(c)
        const nuevaHora = i === 0 || hhmm(orden[i - 1].inicio) !== hhmm(c.inicio)
        return (
          <li key={c.id} data-slot={nuevaHora ? Math.floor(mins(c.inicio) / 30) * 30 : undefined}>
            {i === marca && <div className="nums flex items-center gap-2 bg-est-llego-bg px-3 py-1 text-xs font-semibold text-accion"><Clock className="h-3.5 w-3.5" aria-hidden />Ahora, {hhmm(ahora)}<span className="h-0.5 flex-1 bg-accion" aria-hidden /></div>}
            <div className={cx('flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5', llenar && 'bg-cupo/50', ['atendida', 'no_asistio', 'cancelada'].includes(c.estado) && !llenar && 'bg-fondo/60')}>
              <strong className="nums w-12 shrink-0 text-base">{hhmm(c.inicio)}</strong>
              <button type="button" aria-haspopup="dialog" onClick={() => setParams({ cita: c.id })} className="min-w-0 flex-1 basis-56 rounded-control text-left hover:bg-linea/40">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <strong className="nums text-base">{c.paciente_id}</strong>
                  {llenar ? <span className="inline-flex items-center gap-1 rounded-tag bg-cupo px-1.5 py-0.5 text-xs font-semibold text-cupo-fg"><CircleDashed className="h-3.5 w-3.5" aria-hidden />{cupoTexto(c.cupo!.estado)}</span> : <StatusBadge estado={c.estado} />}
                  {c.riesgo.marca && <span className="inline-flex items-center gap-1 rounded-tag bg-est-riesgo-bg px-1.5 py-0.5 text-xs font-semibold text-est-riesgo-fg"><TriangleAlert className="h-3.5 w-3.5" aria-hidden />Riesgo de inasistencia</span>}
                </span>
                <span className="block text-sm text-tinta-2">{c.profesional_id} · {c.box} · {espCorta(c.especialidad_oficial)}{c.origen === 'reemplazo' ? ' · reemplaza otra hora' : ''}</span>
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {llenar && puedeOperar
                  ? <a href={`#/llamadas?cupo=${c.cupo!.id}`} onClick={e => { e.preventDefault(); go('llamadas', { cupo: c.cupo!.id }) }} className="inline-flex h-11 items-center rounded-control border border-accion bg-accion px-4 text-sm font-semibold text-white hover:bg-accion-hover">Ofrecer{p !== undefined ? ` · ${p} ${p === 1 ? 'persona' : 'personas'}` : ''}</a>
                  : acciones(c)}
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
