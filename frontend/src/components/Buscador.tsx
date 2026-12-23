import { useEffect, useId, useRef, useState } from 'react'
import { CalendarClock, Search, UserRound, X } from 'lucide-react'
import { api } from '../api'
import { cx } from './kit'
import { useDebounced, useIsMobile } from './ui'
import { abrirFicha } from '../lib/nav'

type Res = { tipo: 'persona' | 'cita'; id: string }

/** Buscador único por código de persona (PAC-###) o de cita (CIT-####). Atajo: «/». */
export default function Buscador() {
  const mobile = useIsMobile()
  const [abierto, setAbierto] = useState(false)
  const [texto, setTexto] = useState('')
  const dq = useDebounced(texto.trim(), 200)
  const [res, setRes] = useState<{ q: string; items: Res[] } | null>(null)
  const [activo, setActivo] = useState(0)
  const [foco, setFoco] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const caja = useRef<HTMLDivElement>(null)
  const lid = useId()

  useEffect(() => {
    if (dq.length < 2) { setRes(null); setBuscando(false); return }
    let vivo = true
    setBuscando(true)
    api<{ resultados: Res[] }>(`/buscar?q=${encodeURIComponent(dq)}`)
      .then(r => { if (vivo) { setRes({ q: dq, items: r.resultados }); setActivo(0) } })
      .catch(() => { if (vivo) setRes({ q: dq, items: [] }) })
      .finally(() => vivo && setBuscando(false))
    return () => { vivo = false }
  }, [dq])

  // Atajo «/»: enfoca el buscador salvo que ya se esté escribiendo en un campo.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return
      e.preventDefault()
      setAbierto(true)
      requestAnimationFrame(() => input.current?.focus())
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])
  useEffect(() => { if (abierto && mobile) input.current?.focus() }, [abierto, mobile])

  const cerrar = (devolver = true) => { setAbierto(false); setTexto(''); setRes(null); if (devolver && mobile) requestAnimationFrame(() => boton.current?.focus()) }
  const abrir = (id: string) => { abrirFicha(id); setTexto(''); setRes(null); setAbierto(false); input.current?.blur() }
  const vigente = res && res.q === texto.trim() ? res.items : null
  const enter = async () => {
    const t = texto.trim().toUpperCase()
    if (vigente && vigente.length) return abrir(vigente[activo].id)
    if (/^(PAC|CIT)-\d+$/.test(t)) return abrir(t)
    if (t.length >= 2) {
      try { const r = await api<{ resultados: Res[] }>(`/buscar?q=${encodeURIComponent(t)}`); if (r.resultados.length) abrir(r.resultados[0].id); else setRes({ q: t, items: [] }) } catch { setRes({ q: t, items: [] }) }
    }
  }
  const onKey = (e: React.KeyboardEvent) => {
    const n = vigente?.length || 0
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); setActivo(a => (a + 1) % n) }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); setActivo(a => (a - 1 + n) % n) }
    else if (e.key === 'Enter') { e.preventDefault(); void enter() }
    else if (e.key === 'Escape') { if (texto || mobile) { e.preventDefault(); cerrar() } else input.current?.blur() }
  }
  const onBlurCaja = (e: React.FocusEvent) => { if (!caja.current?.contains(e.relatedTarget as Node)) { setFoco(false); if (mobile && !texto) setAbierto(false) } }

  const mostrarLista = foco && texto.trim().length >= 2
  const compacto = mobile && !abierto

  if (compacto) {
    return (
      <button ref={boton} type="button" aria-label="Buscar persona o cita" title="Buscar (atajo: /)" onClick={() => setAbierto(true)}
        className="inline-flex h-11 w-11 items-center justify-center rounded-control border border-borde-control bg-superficie text-tinta hover:bg-fondo"><Search className="h-5 w-5" aria-hidden /></button>
    )
  }
  return (
    <div ref={caja} onFocus={() => setFoco(true)} onBlur={onBlurCaja}
      className={cx(mobile ? 'fixed inset-x-0 top-0 z-50 border-b border-linea bg-superficie p-3 shadow-flota' : 'relative w-64 lg:w-72')}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tinta-2" aria-hidden />
        <input ref={input} type="search" role="combobox" aria-label="Buscar persona o cita por código" aria-expanded={!!(mostrarLista && vigente?.length)} aria-controls={mostrarLista && vigente?.length ? lid : undefined} aria-autocomplete="list"
          aria-activedescendant={mostrarLista && vigente?.length ? `${lid}-${activo}` : undefined} autoComplete="off" spellCheck={false}
          placeholder="PAC-052 o CIT-0012" value={texto} onChange={e => setTexto(e.target.value)} onKeyDown={onKey}
          className={cx('h-10 w-full rounded-control border border-borde-control bg-superficie pl-9 text-sm text-tinta placeholder:text-tinta-2/70 hover:border-tinta-2 max-md:h-11', mobile ? 'pr-11' : 'pr-9')} />
        {mobile
          ? <button type="button" aria-label="Cerrar búsqueda" onClick={() => cerrar()} className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-control text-tinta-2"><X className="h-5 w-5" aria-hidden /></button>
          : !texto && <kbd aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-tag border border-borde-control bg-fondo px-1.5 text-xs font-semibold text-tinta-2">/</kbd>}
      </div>
      {mostrarLista && (
        <div className={cx('z-50 mt-1 overflow-hidden rounded-panel border border-linea bg-superficie shadow-flota', mobile ? '' : 'absolute inset-x-0 top-full min-w-[18rem]')}>
          {!!vigente?.length && <ul id={lid} role="listbox" aria-label="Resultados" className="max-h-72 overflow-y-auto">
            {vigente?.map((r, i) => (
              <li key={r.tipo + r.id} id={`${lid}-${i}`} role="option" aria-selected={i === activo} onMouseMove={() => setActivo(i)} onClick={() => abrir(r.id)}
                className={cx('flex min-h-[44px] w-full cursor-pointer items-center gap-2 px-3 text-left text-sm', i === activo && 'bg-fondo')}>
                {r.tipo === 'persona' ? <UserRound className="h-4 w-4 shrink-0 text-tinta-2" aria-hidden /> : <CalendarClock className="h-4 w-4 shrink-0 text-tinta-2" aria-hidden />}
                <span className="nums font-semibold">{r.id}</span><span className="text-tinta-2">{r.tipo === 'persona' ? 'Persona' : 'Cita'}</span>
              </li>
            ))}
          </ul>}
          {!vigente && <p role="status" className="px-3 py-3 text-sm text-tinta-2">{buscando ? 'Buscando…' : 'Escribe al menos 2 caracteres.'}</p>}
          {vigente && vigente.length === 0 && <p role="status" className="px-3 py-3 text-sm text-tinta-2">No encontramos «{texto.trim().toUpperCase()}». Prueba con el código completo, por ejemplo PAC-052 o CIT-0012.</p>}
          <p className="border-t border-linea bg-fondo px-3 py-2 text-xs text-tinta-2">↑ ↓ para elegir · Enter abre la ficha · Esc cierra · «/» busca desde cualquier pantalla</p>
        </div>
      )}
    </div>
  )
}
