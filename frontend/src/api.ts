export class ApiError extends Error {
  status: number
  code: string
  data: any
  constructor(status: number, code: string, message: string, data: any) {
    super(message)
    this.status = status
    this.code = code
    this.data = data
  }
}

/** Una copia de los datos por visita (X-Sesion). «Empezar de nuevo» crea otra; no se borra nada. */
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16) }))
export const getSesion = () => { let s = localStorage.getItem('cupo360.sesion'); if (!s) { s = uid(); localStorage.setItem('cupo360.sesion', s) } return s }
export const nuevaSesion = () => { localStorage.setItem('cupo360.sesion', uid()); location.hash = '/hoy'; location.reload() }
export const getPerfil = () => localStorage.getItem('cupo360.perfil') || 'PERF-SEC'
export const setPerfilLS = (p: string) => localStorage.setItem('cupo360.perfil', p)

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Perfil': getPerfil(), 'X-Sesion': getSesion() },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  })
  let data: any = null
  try { data = await res.json() } catch { /* sin cuerpo */ }
  if (!res.ok) {
    const msg = data?.mensaje || (Array.isArray(data?.detail) ? 'Datos inválidos: ' + data.detail.map((d: any) => d.msg).join('; ') : `Error ${res.status}`)
    throw new ApiError(res.status, data?.error || 'error', msg, data)
  }
  return data as T
}

export const fmtDT = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)} ${iso.slice(11, 16)}`
export const fmtD = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`
export const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? '—' : (v * 100).toFixed(d).replace('.', ',') + ' %')
export const num = (v: number, d = 1) => v.toLocaleString('es-CL', { maximumFractionDigits: d, minimumFractionDigits: 0 })
