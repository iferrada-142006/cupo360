import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, FilterX, Minus, Users } from 'lucide-react'
import { useDebounced, useFetch, useIsMobile } from '../components/ui'
import { Button, EmptyState, ErrorState, Field, InfoTip, LoadingBlock, Panel, PageHeader, SearchField, Select, StatusBadge, cx } from '../components/kit'
import { plural } from '../lib/fmt'

type Item = { id: number; paciente_id: string; especialidad_codigo: string; nombre_oficial: string; nombre_dataset: string; centro_id: string; prioridad: string; fecha_ingreso_fmt: string; antiguedad_dias: number; estado: string; posicion_cola: number | null; cita_asignada_id: string | null }
type Fila = { tipo: 'g'; key: string; nombre: string; centro: string; n: number; codigo: string } | { tipo: 'i'; item: Item }

const FILTROS_VACIOS = { centro: '', especialidad: '', prioridad: '', estado: '', q: '', orden: 'cola' }
const H_FILA = 48, H_FILA_MOVIL = 76, H_GRUPO = 36

export function PrioridadBadge({ p }: { p: string }) {
  const [tone, Icon] = p === 'Alta' ? ['text-peligro bg-peligro-fondo', ArrowUp] as const : p === 'Media' ? ['text-est-agendada-fg bg-est-agendada-bg', Minus] as const : ['text-est-cancelada-fg bg-est-cancelada-bg', ArrowDown] as const
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-tag px-1.5 py-0.5 text-xs font-semibold', tone)}><Icon className="h-3.5 w-3.5" aria-hidden />{p}</span>
}

export default function ListaEspera() {
  const mobile = useIsMobile()
  const [f, setF] = useState(FILTROS_VACIOS)
  const dq = useDebounced(f.q)
  const qs = new URLSearchParams(Object.entries({ ...f, q: dq, limit: '5000' }).filter(([, v]) => v)).toString()
  const cat = useFetch<{ especialidades: { codigo: string; nombre_oficial: string }[]; centros: { id: string }[] }>('/catalogos')
  const { data, error, loading } = useFetch<{ items: Item[]; total: number }>(`/lista-espera?${qs}`)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value }))
  const agrupado = f.orden === 'cola'
  const hayFiltros = JSON.stringify({ ...f, q: f.q }) !== JSON.stringify(FILTROS_VACIOS)

  const filas = useMemo<Fila[]>(() => {
    if (!data) return []
    if (!agrupado) return data.items.map(item => ({ tipo: 'i', item }))
    const out: Fila[] = []
    let key = ''
    const conteo = new Map<string, number>()
    data.items.forEach(i => { const k = `${i.centro_id}|${i.especialidad_codigo}`; conteo.set(k, (conteo.get(k) || 0) + 1) })
    data.items.forEach(i => {
      const k = `${i.centro_id}|${i.especialidad_codigo}`
      if (k !== key) { key = k; out.push({ tipo: 'g', key: k + out.length, nombre: i.nombre_oficial, centro: i.centro_id, n: conteo.get(k) || 0, codigo: i.especialidad_codigo }) }
      out.push({ tipo: 'i', item: i })
    })
    return out
  }, [data, agrupado])

  return (
    <div>
      <PageHeader sub={<>Primero la prioridad clínica y luego quien lleva más tiempo esperando. <span className="inline-flex align-middle"><InfoTip label="Por qué este orden puede diferir en un cupo" text="Este es el orden general de espera. Para un cupo concreto, la lista puede excluir a personas por choque de horario, por otro centro o por ofertas previas; eso se ve en «Recuperación de cupos»." /></span></>} />
      <Panel className="mb-3 p-3">
        <div className="flex flex-wrap items-end gap-3 max-md:grid max-md:grid-cols-2">
          <Field label="Centro" htmlFor="centro" className="w-32 max-md:w-full"><Select id="centro" value={f.centro} onChange={set('centro')}><option value="">Todos</option>{cat.data?.centros.map(c => <option key={c.id} value={c.id}>{c.id}</option>)}</Select></Field>
          <Field label="Especialidad" htmlFor="especialidad" className="min-w-[11rem] max-md:col-span-2 max-md:min-w-0"><Select id="especialidad" value={f.especialidad} onChange={set('especialidad')}><option value="">Todas</option>{cat.data?.especialidades.map(e => <option key={e.codigo} value={e.codigo}>{e.nombre_oficial}</option>)}</Select></Field>
          <Field label="Prioridad" htmlFor="prioridad" className="w-32 max-md:w-full"><Select id="prioridad" value={f.prioridad} onChange={set('prioridad')}><option value="">Todas</option>{['Alta', 'Media', 'Baja'].map(x => <option key={x} value={x}>{x}</option>)}</Select></Field>
          <Field label="Estado" htmlFor="estado" className="w-32 max-md:w-full"><Select id="estado" value={f.estado} onChange={set('estado')}><option value="">Todos</option><option value="vigente">Vigente</option><option value="asignada">Asignada</option></Select></Field>
          <Field label="Paciente" htmlFor="qp" className="w-40 max-md:col-span-2 max-md:w-full"><SearchField id="qp" label="Buscar paciente" value={f.q} onChange={v => setF(s => ({ ...s, q: v }))} placeholder="PAC-022" /></Field>
          <Field label="Ordenar por" htmlFor="orden" className="w-44 max-md:col-span-2 max-md:w-full"><Select id="orden" value={f.orden} onChange={set('orden')}><option value="cola">Orden de espera</option><option value="antiguedad">Antigüedad</option><option value="paciente">Paciente</option></Select></Field>
          {hayFiltros && <Button variant="secondary" icon={<FilterX className="h-4 w-4" aria-hidden />} onClick={() => setF(FILTROS_VACIOS)}>Limpiar</Button>}
          <span className="ml-auto pb-2 text-sm font-semibold max-md:col-span-2" aria-live="polite">{data ? plural(data.total, 'persona', 'personas') : ''}</span>
        </div>
      </Panel>
      <Panel className="overflow-hidden">
        {loading && !data && <LoadingBlock what="la lista de espera" rows={6} />}
        {error && <ErrorState msg={error} />}
        {data && data.items.length === 0 && <EmptyState icon={<Users className="h-6 w-6" aria-hidden />} title="No hay personas en espera con estos filtros" action={hayFiltros ? <Button variant="secondary" onClick={() => setF(FILTROS_VACIOS)}>Limpiar filtros</Button> : undefined} />}
        {data && data.items.length > 0 && <TablaVirtual filas={filas} agrupado={agrupado} mobile={mobile} />}
      </Panel>
      {data && agrupado && data.items.length > 0 && <p className="mt-2 text-xs text-tinta-2">La posición se cuenta dentro de cada grupo de centro y especialidad.</p>}
    </div>
  )
}

/** Lista con ventana de filas: sigue fluida con miles de personas sin cambiar la API. */
function TablaVirtual({ filas, agrupado, mobile }: { filas: Fila[]; agrupado: boolean; mobile: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  const [alto, setAlto] = useState(600)
  const alturas = useMemo(() => filas.map(r => (r.tipo === 'g' ? H_GRUPO : mobile ? H_FILA_MOVIL : H_FILA)), [filas, mobile])
  const offsets = useMemo(() => { const o: number[] = []; let a = 0; alturas.forEach(h => { o.push(a); a += h }); return { o, total: a } }, [alturas])
  useEffect(() => { ref.current?.scrollTo({ top: 0 }); setTop(0) }, [filas.length, agrupado])
  useEffect(() => {
    const el = ref.current; if (!el) return
    const ro = new ResizeObserver(() => setAlto(el.clientHeight)); ro.observe(el); setAlto(el.clientHeight)
    return () => ro.disconnect()
  }, [])
  const buscar = (y: number) => { let lo = 0, hi = filas.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (offsets.o[m] <= y) lo = m; else hi = m - 1 } return lo }
  const hCab = mobile ? 0 : 33
  const y = Math.max(0, top - hCab)
  const ini = Math.max(0, buscar(y) - 6), fin = Math.min(filas.length, buscar(y + alto) + 8)
  // Encabezado fijo del grupo: solo cuando el encabezado propio del grupo ya salió de la vista
  let grupoActual: Extract<Fila, { tipo: 'g' }> | null = null
  if (agrupado) for (let i = buscar(y); i >= 0; i--) { const r = filas[i]; if (r.tipo === 'g') { if (offsets.o[i] < y) grupoActual = r; break } }
  const cols = agrupado ? '3.5rem 8rem 8rem 8rem 6rem minmax(0,1fr)' : '3.5rem 8rem minmax(0,1.2fr) 8rem 8rem 6rem minmax(0,1fr)'
  return (
    <div ref={ref} onScroll={e => setTop((e.target as HTMLDivElement).scrollTop)} className="scroll-thin relative max-h-[calc(100vh-17rem)] min-h-[20rem] overflow-auto" role="table" aria-label="Lista de espera" aria-rowcount={filas.length} tabIndex={0}>
      {!mobile && (
        <div role="row" className="sticky top-0 z-20 grid min-w-[640px] items-center border-b border-linea bg-fondo px-3 py-2 text-xs font-semibold text-tinta-2" style={{ gridTemplateColumns: cols }}>
          <span role="columnheader">Pos.</span><span role="columnheader">Paciente</span>{!agrupado && <span role="columnheader">Especialidad y centro</span>}
          <span role="columnheader">Prioridad</span><span role="columnheader">Ingreso</span><span role="columnheader" className="text-right pr-4">Espera</span><span role="columnheader">Estado</span>
        </div>
      )}
      <div className="sticky z-10 h-0" style={{ top: hCab }}>
        {grupoActual && <div className="absolute inset-x-0 top-0 flex h-9 items-center gap-2 border-b border-linea bg-est-llego-bg px-3 text-sm font-semibold text-petroleo">
          {grupoActual.nombre}<span className="font-normal text-tinta-2">· {grupoActual.centro} · {plural(grupoActual.n, 'persona', 'personas')}</span>
        </div>}
      </div>
      <div className="relative" style={{ height: offsets.total }}>
        {filas.slice(ini, fin).map((r, k) => {
          const i = ini + k
          const pos = { top: offsets.o[i], height: alturas[i] }
          if (r.tipo === 'g') return <div key={r.key} role="row" style={pos} className="absolute inset-x-0 flex items-center border-b border-linea bg-est-llego-bg px-3 text-sm font-semibold text-petroleo"><span role="cell" className="flex items-center gap-2">{r.nombre}<span className="font-normal text-tinta-2">· {r.centro} · {plural(r.n, 'persona', 'personas')}</span></span></div>
          const it = r.item
          return mobile ? (
            <div key={it.id} role="row" style={pos} className="absolute inset-x-0 border-b border-linea px-3 py-2">
              <div role="cell" className="flex items-center gap-2"><span className="nums flex h-7 min-w-7 items-center justify-center rounded-full bg-fondo px-1 text-xs font-semibold">{it.posicion_cola ?? '—'}</span><strong className="nums">{it.paciente_id}</strong><PrioridadBadge p={it.prioridad} /><span className="ml-auto"><StatusBadge estado={it.estado} /></span></div>
              <p role="cell" className="mt-1 truncate text-xs text-tinta-2">{!agrupado && `${it.nombre_oficial}, ${it.centro_id} · `}Ingreso {it.fecha_ingreso_fmt} · {it.antiguedad_dias} d de espera{it.cita_asignada_id && ` · cita ${it.cita_asignada_id}`}</p>
            </div>
          ) : (
            <div key={it.id} role="row" style={{ ...pos, gridTemplateColumns: cols }} className="absolute inset-x-0 grid min-w-[640px] items-center border-b border-linea px-3 hover:bg-fondo/70">
              <span role="cell" className="nums font-semibold">{it.posicion_cola ?? '—'}</span>
              <strong role="cell" className="nums">{it.paciente_id}</strong>
              {!agrupado && <span role="cell" className="truncate pr-2">{it.nombre_oficial}<span className="text-xs text-tinta-2"> · {it.centro_id}</span></span>}
              <span role="cell"><PrioridadBadge p={it.prioridad} /></span>
              <span role="cell" className="nums">{it.fecha_ingreso_fmt}</span>
              <span role="cell" className="nums pr-4 text-right">{it.antiguedad_dias} d</span>
              <span role="cell" className="flex items-center gap-2"><StatusBadge estado={it.estado} />{it.cita_asignada_id && <span className="text-xs text-tinta-2">cita {it.cita_asignada_id}</span>}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
