import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CalendarCheck, CalendarPlus, FilterX, Hourglass, Lock, Minus, Users } from 'lucide-react'
import { api } from '../api'
import { useApp, useDebounced } from '../components/ui'
import { Button, EmptyState, ErrorState, Field, LoadingBlock, Panel, PageHeader, SearchField, Select, cx } from '../components/kit'
import { abrirAgendar, abrirFicha } from '../lib/nav'
import { centroCorto, fechaLarga, haceDias } from '../components/AgendarUtil'

type Item = { id: number; paciente_id: string; especialidad_codigo: string; nombre_oficial: string; centro_id: string; prioridad: string; fecha_ingreso: string; antiguedad_dias: number; estado: string; posicion_cola: number | null; cita_asignada_id: string | null }
type Cat = { especialidades: { codigo: string; nombre_oficial: string }[]; centros: { id: string; nombre: string }[] }

const FILTROS_VACIOS = { especialidad: '', prioridad: '', estado: '', q: '' }
const PAGINA = 50

export function PrioridadBadge({ p }: { p: string }) {
  const [tone, Icon] = p === 'Alta' ? ['text-peligro bg-peligro-fondo', ArrowUp] as const : p === 'Media' ? ['text-est-agendada-fg bg-est-agendada-bg', Minus] as const : ['text-est-cancelada-fg bg-est-cancelada-bg', ArrowDown] as const
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-tag px-1.5 py-0.5 text-xs font-semibold', tone)}><Icon className="h-3.5 w-3.5" aria-hidden />{p}</span>
}
function EstadoEspera({ it }: { it: Item }) {
  return it.estado === 'vigente'
    ? <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-tag bg-est-confirmada-bg px-1.5 py-0.5 text-xs font-semibold text-est-confirmada-fg"><Hourglass className="h-3.5 w-3.5" aria-hidden />Esperando</span>
    : <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-tag bg-est-atendida-bg px-1.5 py-0.5 text-xs font-semibold text-est-atendida-fg"><CalendarCheck className="h-3.5 w-3.5" aria-hidden />Ya tiene hora</span>
}

export default function ListaEspera() {
  const { puedeOperar, version } = useApp()
  const [f, setF] = useState({ ...FILTROS_VACIOS, especialidad: new URLSearchParams(location.hash.split('?')[1] || '').get('especialidad') || '' })
  const dq = useDebounced(f.q.trim())
  const [cat, setCat] = useState<Cat | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [masCargando, setMasCargando] = useState(false)
  const [porque, setPorque] = useState(false)
  const [reintento, setReintento] = useState(0)
  const cargados = useRef(0)
  cargados.current = items.length

  useEffect(() => { api<Cat>('/catalogos').then(setCat).catch(() => undefined) }, [])
  const qs = (limit: number, offset: number) => new URLSearchParams(Object.entries({ especialidad: f.especialidad, prioridad: f.prioridad, estado: f.estado, q: dq, orden: 'cola', limit: String(limit), offset: String(offset) }).filter(([, v]) => v)).toString()

  // Al cambiar filtros o refrescar la app: vuelve a pedir lo que ya estaba cargado (mínimo una página).
  const lastKey = useRef('')
  useEffect(() => {
    const key = `${f.especialidad}|${f.prioridad}|${f.estado}|${dq}`
    const cambioFiltro = key !== lastKey.current
    lastKey.current = key
    const n = cambioFiltro ? PAGINA : Math.min(5000, Math.max(PAGINA, cargados.current))
    let vivo = true
    setCargando(c => c || cambioFiltro)
    api<{ items: Item[]; total: number }>(`/lista-espera?${qs(n, 0)}`)
      .then(r => { if (vivo) { setItems(r.items); setTotal(r.total); setError(null) } })
      .catch(e => { if (vivo) setError((e as Error).message) })
      .finally(() => vivo && setCargando(false))
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.especialidad, f.prioridad, f.estado, dq, version, reintento])

  const verMas = useCallback(async () => {
    setMasCargando(true)
    try { const r = await api<{ items: Item[]; total: number }>(`/lista-espera?${qs(PAGINA, items.length)}`); setItems(a => [...a, ...r.items]); setTotal(r.total) } catch (e) { setError((e as Error).message) } finally { setMasCargando(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length, f.especialidad, f.prioridad, f.estado, dq])

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value }))
  const hayFiltros = JSON.stringify(f) !== JSON.stringify(FILTROS_VACIOS)
  const nombreCentro = (id: string) => centroCorto(cat?.centros.find(c => c.id === id)?.nombre || '')

  return (
    <div>
      <PageHeader sub="Las personas que esperan una hora, en el orden en que se les va a llamar."
        right={<div className="flex flex-col items-start gap-1 md:items-end">
          <button type="button" aria-expanded={porque} aria-controls="porque-orden" onClick={() => setPorque(v => !v)} className="min-h-[44px] rounded-control px-2 text-sm font-semibold text-accion underline">¿Por qué en este orden?</button>
        </div>} />
      {porque && <p id="porque-orden" className="-mt-2 mb-3 max-w-3xl rounded-control bg-fondo p-3 text-sm">Primero por prioridad clínica; a igual prioridad, quien ingresó antes. La edad o el riesgo de inasistencia no cambian el orden.</p>}
      <Panel className="mb-3 p-3">
        <div className="flex flex-wrap items-end gap-3 max-md:grid max-md:grid-cols-2">
          <Field label="Especialidad" htmlFor="especialidad" className="min-w-[12rem] max-md:col-span-2 max-md:min-w-0"><Select id="especialidad" value={f.especialidad} onChange={set('especialidad')}><option value="">Todas</option>{cat?.especialidades.map(e => <option key={e.codigo} value={e.codigo}>{e.nombre_oficial}</option>)}</Select></Field>
          <Field label="Prioridad" htmlFor="prioridad" className="w-36 max-md:w-full"><Select id="prioridad" value={f.prioridad} onChange={set('prioridad')}><option value="">Todas</option>{['Alta', 'Media', 'Baja'].map(x => <option key={x} value={x}>{x}</option>)}</Select></Field>
          <Field label="Estado" htmlFor="estado" className="w-40 max-md:w-full"><Select id="estado" value={f.estado} onChange={set('estado')}><option value="">Todos</option><option value="vigente">Esperando</option><option value="asignada">Ya tiene hora</option></Select></Field>
          <Field label="Persona" htmlFor="qp" className="w-44 max-md:col-span-2 max-md:w-full"><SearchField id="qp" label="Buscar por código de persona" value={f.q} onChange={v => setF(s => ({ ...s, q: v }))} placeholder="PAC-022" /></Field>
          {hayFiltros && <Button variant="secondary" className="min-h-[44px]" icon={<FilterX className="h-4 w-4" aria-hidden />} onClick={() => setF(FILTROS_VACIOS)}>Limpiar</Button>}
          <span className="ml-auto pb-2 text-sm font-semibold max-md:col-span-2" aria-live="polite">{total !== null ? `${total.toLocaleString('es-CL')} ${total === 1 ? 'persona' : 'personas'}` : ''}</span>
        </div>
        {!puedeOperar && <p className="mt-2 flex items-center gap-1.5 text-xs text-tinta-2"><Lock className="h-3.5 w-3.5" aria-hidden />Tu perfil es de solo lectura: ves la lista, pero no agenda horas.</p>}
      </Panel>

      <Panel className="overflow-hidden">
        {cargando && items.length === 0 && !error && <LoadingBlock what="la lista de espera" rows={6} />}
        {error && <ErrorState msg={error} onRetry={() => setReintento(n => n + 1)} />}
        {!cargando && !error && total === 0 && (
          <EmptyState icon={<Users className="h-6 w-6" aria-hidden />} title={hayFiltros ? 'Nadie coincide con estos filtros' : 'Nadie espera hora por ahora'}
            action={hayFiltros ? <Button variant="secondary" className="min-h-[44px]" onClick={() => setF(FILTROS_VACIOS)}>Quitar filtros</Button> : undefined}>
            {hayFiltros ? 'Quita algún filtro o revisa el código de la persona.' : 'Cuando alguien necesite hora y no haya, aparecerá aquí en su turno. Mientras tanto puedes agendar desde «Agendar hora».'}
          </EmptyState>
        )}
        {items.length > 0 && (
          <>
            <table className="hidden w-full border-separate border-spacing-0 text-sm xl:table">
              <caption className="sr-only">Lista de espera, en orden de llamado</caption>
              <thead>
                <tr>{['Posición', 'Persona', 'Especialidad', 'Prioridad', 'Espera', 'Estado', ''].map((h, i) => <th key={i} scope="col" className="border-b border-linea bg-fondo px-3 py-2 text-left text-xs font-semibold text-tinta-2">{h || <span className="sr-only">Acción</span>}</th>)}</tr>
              </thead>
              <tbody>
                {items.map(it => (
                  <tr key={it.id} className="hover:bg-fondo/70">
                    <td className="nums border-b border-linea px-3 py-2 font-semibold">{it.posicion_cola ?? '—'}</td>
                    <td className="border-b border-linea px-3 py-2"><button type="button" onClick={() => abrirFicha(it.paciente_id)} className="nums min-h-[44px] rounded-control px-1 font-semibold text-accion underline">{it.paciente_id}</button></td>
                    <td className="border-b border-linea px-3 py-2"><span className="block">{it.nombre_oficial}</span><span className="block text-xs text-tinta-2">{nombreCentro(it.centro_id)}</span></td>
                    <td className="border-b border-linea px-3 py-2"><PrioridadBadge p={it.prioridad} /></td>
                    <td className="border-b border-linea px-3 py-2"><Espera it={it} /></td>
                    <td className="border-b border-linea px-3 py-2"><EstadoEspera it={it} /></td>
                    <td className="border-b border-linea px-3 py-2 text-right"><Accion it={it} puedeOperar={puedeOperar} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="divide-y divide-linea xl:hidden" aria-label="Lista de espera, en orden de llamado">
              {items.map(it => (
                <li key={it.id} className="space-y-1.5 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="nums flex h-7 min-w-7 items-center justify-center rounded-full bg-fondo px-1 text-xs font-semibold"><span className="sr-only">Posición </span>{it.posicion_cola ?? '—'}</span>
                    <button type="button" onClick={() => abrirFicha(it.paciente_id)} className="nums min-h-[44px] rounded-control px-1 text-base font-semibold text-accion underline">{it.paciente_id}</button>
                    <PrioridadBadge p={it.prioridad} /><span className="ml-auto"><EstadoEspera it={it} /></span>
                  </div>
                  <p className="text-sm">{it.nombre_oficial} <span className="text-tinta-2">· {nombreCentro(it.centro_id)}</span></p>
                  <p className="text-sm text-tinta-2"><Espera it={it} inline /></p>
                  <Accion it={it} puedeOperar={puedeOperar} />
                </li>
              ))}
            </ul>
            {total !== null && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-linea bg-fondo px-3 py-3">
                <p className="text-sm text-tinta-2" aria-live="polite">Mostrando {items.length.toLocaleString('es-CL')} de {total.toLocaleString('es-CL')}</p>
                {items.length < total && <Button className="min-h-[44px]" loading={masCargando} onClick={verMas}>Ver {Math.min(PAGINA, total - items.length)} más</Button>}
              </div>
            )}
          </>
        )}
      </Panel>
    </div>
  )
}

function Espera({ it, inline }: { it: Item; inline?: boolean }) {
  const dias = it.antiguedad_dias ?? 0
  const desde = `Espera desde el ${fechaLarga(it.fecha_ingreso)}`
  return inline ? <>{desde} · {haceDias(dias)}</> : <><span className="block">{desde}</span><span className="block text-xs text-tinta-2">{haceDias(dias)}</span></>
}
function Accion({ it, puedeOperar }: { it: Item; puedeOperar: boolean }) {
  if (it.estado !== 'vigente') return it.cita_asignada_id ? <Button variant="secondary" className="min-h-[44px]" onClick={() => abrirFicha(it.cita_asignada_id!)}>Ver cita {it.cita_asignada_id}</Button> : null
  if (!puedeOperar) return null
  return <Button variant="primary" className="min-h-[44px]" icon={<CalendarPlus className="h-4 w-4" aria-hidden />} aria-label={`Agendar hora a ${it.paciente_id}, ${it.nombre_oficial}`} onClick={() => abrirAgendar({ paciente: it.paciente_id, especialidad: it.especialidad_codigo })}>Agendar</Button>
}
