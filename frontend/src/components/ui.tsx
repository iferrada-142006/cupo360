import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react'
import { api, ApiError } from '../api'

export type Perfil = { id: string; nombre: string; rol: string }
export type ToastAction = { label: string; onClick: () => void }
type Ctx = {
  perfil: Perfil | null
  perfiles: Perfil[]
  setPerfil: (id: string) => void
  ahora: string
  version: number
  refresh: () => void
  toast: (msg: string, kind?: 'ok' | 'err', action?: ToastAction) => void
  puedeOperar: boolean
  pendientes: number
  actorNombre: (actor: string) => string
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

/** Ejecuta una mutación evitando envíos múltiples. No da por exitosa la acción hasta que el servidor responde. */
export function useAction() {
  const { toast, refresh } = useApp()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async <T,>(fn: () => Promise<T>, okMsg?: string | ((r: T) => string), action?: (r: T) => ToastAction | undefined): Promise<T | null> => {
    if (busy) return null
    setBusy(true)
    try {
      const r = await fn()
      if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg, 'ok', action?.(r))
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

export const useDebounced = <T,>(v: T, ms = 250) => {
  const [d, setD] = useState(v)
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t) }, [v, ms])
  return d
}

/** Coincidencia de media query reactiva. */
export function useMedia(query: string) {
  const [m, setM] = useState(() => (typeof window !== 'undefined' ? window.matchMedia(query).matches : false))
  useEffect(() => {
    const mq = window.matchMedia(query)
    const h = () => setM(mq.matches)
    h(); mq.addEventListener('change', h)
    return () => mq.removeEventListener('change', h)
  }, [query])
  return m
}
export const useIsMobile = () => useMedia('(max-width: 767px)')

export type Children = { children?: ReactNode }

/** Devuelve el foco al elemento que abrió un panel o diálogo cuando este se cierra. */
export function useDevolverFoco(abierto: boolean) {
  const origen = useRef<HTMLElement | null>(null)
  const estaba = useRef(false)
  if (abierto && !estaba.current) origen.current = document.activeElement as HTMLElement | null
  useEffect(() => {
    if (estaba.current && !abierto) {
      const el = origen.current
      requestAnimationFrame(() => { if (el && document.contains(el)) el.focus() })
    }
    estaba.current = abierto
  }, [abierto])
}
