import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react'
import { api, ApiError } from '../api'

export type Perfil = { id: string; nombre: string; rol: string }
type Ctx = {
  perfil: Perfil | null
  perfiles: Perfil[]
  setPerfil: (id: string) => void
  ahora: string
  version: number
  refresh: () => void
  toast: (msg: string, kind?: 'ok' | 'err') => void
  puedeOperar: boolean
}
export const AppCtx = createContext<Ctx>(null as unknown as Ctx)
export const useApp = () => useContext(AppCtx)

export function useFetch<T>(path: string | null, deps: unknown[] = []) {
  const { version } = useApp()
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (!path) return
    let alive = true
    setLoading(true)
    api<T>(path)
      .then(d => { if (alive) { setData(d); setError(null) } })
      .catch((e: ApiError) => { if (alive) setError(e.message) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, version, ...deps])
  return { data, error, loading }
}

/** Ejecuta una mutación evitando envíos múltiples; refresca datos y muestra mensajes. */
export function useAction() {
  const { toast, refresh } = useApp()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async <T,>(fn: () => Promise<T>, okMsg?: string | ((r: T) => string)): Promise<T | null> => {
    if (busy) return null
    setBusy(true)
    try {
      const r = await fn()
      if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg, 'ok')
      refresh()
      return r
    } catch (e) {
      toast((e as Error).message, 'err')
      refresh()
      return null
    } finally {
      setBusy(false)
    }
  }, [busy, toast, refresh])
  return { busy, run }
}

export function Loading({ what = 'datos' }: { what?: string }) {
  return <div role="status" className="p-6 text-sm text-slate-500">Cargando {what}…</div>
}
export function ErrorBox({ msg }: { msg: string }) {
  return <div role="alert" className="m-4 rounded-md border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">No se pudo cargar: {msg}</div>
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="p-8 text-center text-sm text-slate-500">{children}</div>
}
export function PageHeader({ title, sub, right, lab }: { title: string; sub?: string; right?: ReactNode; lab?: boolean }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className={`text-xl font-semibold ${lab ? 'text-lab-700' : 'text-petrol-900'}`}>{title}</h1>
        {sub && <p className="mt-0.5 max-w-3xl text-sm text-slate-600">{sub}</p>}
      </div>
      {right}
    </div>
  )
}

const ESTADO_STYLE: Record<string, string> = {
  agendada: 'bg-slate-100 text-slate-700 border-slate-300',
  confirmada: 'bg-sky-50 text-sky-800 border-sky-300',
  llego: 'bg-amber-50 text-amber-800 border-amber-300',
  atendida: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  cancelada: 'bg-rose-50 text-rose-800 border-rose-300',
  no_asistio: 'bg-orange-50 text-orange-800 border-orange-300',
  disponible: 'bg-teal2-50 text-teal2-700 border-teal2-600',
  en_oferta: 'bg-sky-50 text-sky-800 border-sky-300',
  recuperado: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  sin_candidatos: 'bg-slate-100 text-slate-700 border-slate-300',
  expirado: 'bg-slate-100 text-slate-600 border-slate-300',
  pendiente: 'bg-sky-50 text-sky-800 border-sky-300',
  aceptada: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  rechazada: 'bg-rose-50 text-rose-800 border-rose-300',
  no_contesta: 'bg-orange-50 text-orange-800 border-orange-300',
  expirada: 'bg-slate-100 text-slate-600 border-slate-300',
  invalidada: 'bg-amber-50 text-amber-800 border-amber-300',
  vigente: 'bg-teal2-50 text-teal2-700 border-teal2-600',
  asignada: 'bg-emerald-50 text-emerald-800 border-emerald-300',
}
const ESTADO_ICON: Record<string, string> = {
  atendida: '✓', aceptada: '✓', recuperado: '✓', cancelada: '✕', rechazada: '✕', no_asistio: '!', no_contesta: '…', expirado: '⌛', expirada: '⌛', invalidada: '⚠',
}
export const label = (s: string) => s.replace(/_/g, ' ')
export function EstadoBadge({ estado }: { estado: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-medium ${ESTADO_STYLE[estado] || 'bg-slate-100'}`}>
      {ESTADO_ICON[estado] && <span aria-hidden>{ESTADO_ICON[estado]}</span>}
      {label(estado)}
    </span>
  )
}
export function RiesgoBadge({ riesgo }: { riesgo: { marca: boolean; inasistencias: number; explicacion: string } }) {
  if (!riesgo.marca) return riesgo.inasistencias ? <span className="text-xs text-slate-500" title={riesgo.explicacion}>{riesgo.inasistencias} inasist.</span> : <span className="text-slate-300">—</span>
  return (
    <span title={riesgo.explicacion} className="inline-flex items-center gap-1 rounded border border-rose-400 bg-rose-50 px-1.5 py-0.5 text-xs font-semibold text-rose-800">
      <span aria-hidden>▲</span> Riesgo R7 · {riesgo.inasistencias}
    </span>
  )
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="card w-full max-w-md p-5 shadow-xl">
        <h2 className="mb-3 text-base font-semibold text-petrol-900">{title}</h2>
        {children}
      </div>
    </div>
  )
}

/** Barras horizontales accesibles: cada barra lleva su valor en texto. */
export function Bars({ rows, color = 'bg-petrol-700', fmt = (v: number) => String(v) }: { rows: { label: string; value: number; note?: string }[]; color?: string; fmt?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map(r => r.value))
  return (
    <ul className="space-y-1.5">
      {rows.map(r => (
        <li key={r.label} className="grid grid-cols-[13rem_1fr_4.5rem] items-center gap-2 text-sm">
          <span className="truncate text-slate-700" title={r.label}>{r.label}</span>
          <span className="h-4 rounded bg-slate-100"><span className={`block h-4 rounded ${color}`} style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="text-right tabular-nums text-slate-700">{fmt(r.value)}</span>
        </li>
      ))}
    </ul>
  )
}
export const useDebounced = <T,>(v: T, ms = 250) => {
  const [d, setD] = useState(v)
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t) }, [v, ms])
  return d
}
