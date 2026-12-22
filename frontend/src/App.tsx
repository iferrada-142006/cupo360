import { useCallback, useEffect, useState } from 'react'
import { api, fmtDT, getPerfil, setPerfilLS } from './api'
import { AppCtx, Perfil, Modal, useApp } from './components/ui'
import Agenda from './pages/Agenda'
import Recuperacion from './pages/Recuperacion'
import ListaEspera from './pages/ListaEspera'
import Recordatorios from './pages/Recordatorios'
import Historial from './pages/Historial'
import Panel from './pages/Panel'
import Lab from './pages/Lab'

const NAV = [
  { group: 'Gestión operacional', items: [
    { id: 'agenda', label: 'Agenda ambulatoria' },
    { id: 'recuperacion', label: 'Recuperación de cupos' },
    { id: 'espera', label: 'Lista de espera' },
    { id: 'recordatorios', label: 'Recordatorios' },
    { id: 'historial', label: 'Historial de ofertas' },
    { id: 'panel', label: 'Panel de gestión' },
  ] },
  { group: 'Inteligencia operacional', items: [{ id: 'lab', label: 'Cupo360 Lab', lab: true }] },
]

export const parseHash = () => {
  const [route, qs] = (location.hash.replace(/^#\/?/, '') || 'agenda').split('?')
  return { route, params: new URLSearchParams(qs || '') }
}
export const go = (route: string, params: Record<string, string | number> = {}) => {
  const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString()
  location.hash = `/${route}${q ? '?' + q : ''}`
}

export default function App() {
  const [perfiles, setPerfiles] = useState<Perfil[]>([])
  const [perfilId, setPerfilId] = useState(getPerfil())
  const [ahora, setAhora] = useState('')
  const [version, setVersion] = useState(0)
  const [hash, setHash] = useState(parseHash())
  const [toastMsg, setToastMsg] = useState<{ msg: string; kind: 'ok' | 'err' } | null>(null)
  const [clockModal, setClockModal] = useState(false)
  const [menu, setMenu] = useState(false)

  const refresh = useCallback(() => setVersion(v => v + 1), [])
  const toast = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    setToastMsg({ msg, kind })
    setTimeout(() => setToastMsg(null), kind === 'err' ? 7000 : 4500)
  }, [])

  useEffect(() => { api<Perfil[]>('/perfiles').then(setPerfiles).catch(() => undefined) }, [])
  useEffect(() => { api<{ ahora: string }>('/reloj').then(r => setAhora(r.ahora)).catch(() => undefined) }, [version])
  useEffect(() => {
    const h = () => { setHash(parseHash()); setMenu(false) }
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])

  const perfil = perfiles.find(p => p.id === perfilId) || null
  const ctx = {
    perfil, perfiles, ahora, version, refresh, toast, puedeOperar: perfil?.rol === 'secretaria',
    setPerfil: (id: string) => { setPerfilLS(id); setPerfilId(id); refresh() },
  }
  const isLab = hash.route === 'lab'
  const page = (() => {
    switch (hash.route) {
      case 'recuperacion': return <Recuperacion params={hash.params} />
      case 'espera': return <ListaEspera />
      case 'recordatorios': return <Recordatorios />
      case 'historial': return <Historial />
      case 'panel': return <Panel />
      case 'lab': return <Lab />
      default: return <Agenda key={hash.params.toString()} params={hash.params} />
    }
  })()

  return (
    <AppCtx.Provider value={ctx}>
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">Saltar al contenido</a>
      <div className="flex min-h-screen flex-col md:flex-row">
        <aside className="bg-petrol-900 text-white md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:overflow-y-auto">
          <div className="flex items-center justify-between px-4 py-3 md:block">
            <div>
              <div className="text-lg font-semibold tracking-tight">Cupo<span className="text-teal-300">360</span></div>
              <div className="text-xs text-petrol-100/80">Gestión e inteligencia ambulatoria</div>
            </div>
            <button className="btn-ghost !py-1 text-slate-800 md:hidden" onClick={() => setMenu(m => !m)} aria-expanded={menu} aria-controls="nav">Menú</button>
          </div>
          <nav id="nav" aria-label="Principal" className={`${menu ? 'block' : 'hidden'} px-2 pb-4 md:block`}>
            {NAV.map(g => (
              <div key={g.group} className="mt-3">
                <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-petrol-100/70">{g.group}</div>
                {g.items.map(i => {
                  const active = hash.route === i.id || (i.id === 'agenda' && !NAV.flatMap(x => x.items).some(x => x.id === hash.route))
                  return (
                    <a key={i.id} href={`#/${i.id}`} aria-current={active ? 'page' : undefined}
                      className={`mb-0.5 block rounded-md px-3 py-2 text-sm ${active ? (('lab' in i) ? 'bg-lab-600 text-white' : 'bg-white/15 text-white font-medium') : 'text-petrol-100 hover:bg-white/10'}`}>
                      {i.label}{'lab' in i && <span className="ml-2 rounded bg-white/20 px-1 text-[10px]">EXPLORATORIO</span>}
                    </a>
                  )
                })}
              </div>
            ))}
          </nav>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-xs">
              <span className="rounded border border-amber-400 bg-amber-50 px-2 py-0.5 font-semibold text-amber-900">ENTORNO DE DEMOSTRACIÓN · Datos ficticios</span>
              <span className="text-slate-600" title="Reloj de negocio de la simulación (America/Santiago); no es la hora real del servidor">
                Simulación: <strong className="tabular-nums text-slate-900">{ahora ? fmtDT(ahora) : '…'}</strong>
              </span>
              {ctx.puedeOperar && <button className="btn-ghost !px-2 !py-0.5 !text-xs" onClick={() => setClockModal(true)}>Avanzar reloj</button>}
              <span className="ml-auto flex items-center gap-2 text-slate-600">
                <label htmlFor="perfil">Perfil (simulado, no es autenticación):</label>
                <select id="perfil" className="input !py-0.5" value={perfilId} onChange={e => ctx.setPerfil(e.target.value)}>
                  {perfiles.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select>
              </span>
            </div>
            {!ctx.puedeOperar && perfil && <div className="bg-slate-100 px-4 py-1 text-xs text-slate-600">Perfil de solo lectura: las acciones operacionales están ocultas. Cambie a «Secretaria de admisión» para operar.</div>}
          </header>
          <main id="contenido" className={`p-4 md:p-6 ${isLab ? 'bg-lab-50/50' : ''}`}>{page}</main>
        </div>
      </div>
      {clockModal && <ClockModal ahora={ahora} onClose={() => setClockModal(false)} />}
      {toastMsg && (
        <div role={toastMsg.kind === 'err' ? 'alert' : 'status'}
          className={`fixed bottom-4 right-4 z-50 max-w-md rounded-md border px-4 py-3 text-sm shadow-lg ${toastMsg.kind === 'err' ? 'border-rose-300 bg-rose-50 text-rose-900' : 'border-emerald-300 bg-emerald-50 text-emerald-900'}`}>
          {toastMsg.kind === 'err' ? '✕ ' : '✓ '}{toastMsg.msg}
        </div>
      )}
    </AppCtx.Provider>
  )
}

function ClockModal({ ahora, onClose }: { ahora: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [hasta, setHasta] = useState(ahora.slice(0, 16).replace(' ', 'T'))
  const { refresh, toast } = useApp()
  const send = async (body: object) => {
    if (busy) return
    setBusy(true); setErr('')
    try {
      const r = await api<{ ahora: string; cupos_expirados: number }>('/reloj/avanzar', { method: 'POST', body })
      toast(`Reloj de simulación: ${fmtDT(r.ahora)}${r.cupos_expirados ? ` · ${r.cupos_expirados} cupo(s) expiraron` : ''}`)
      refresh(); onClose()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal title="Avanzar el reloj de la simulación" onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">El reloj solo avanza (nunca retrocede). Hora actual de simulación: <strong>{fmtDT(ahora)}</strong>. Los cupos cuyo inicio queda en el pasado expiran.</p>
      <div className="mb-3 flex flex-wrap gap-2">
        {[30, 60, 240, 1440].map(m => <button key={m} className="btn-ghost" disabled={busy} onClick={() => send({ minutos: m })}>+{m >= 1440 ? '1 día' : m >= 60 ? `${m / 60} h` : `${m} min`}</button>)}
      </div>
      <label className="mb-1 block text-sm" htmlFor="hasta">O avanzar hasta:</label>
      <input id="hasta" type="datetime-local" className="input mb-2 w-full" value={hasta} onChange={e => setHasta(e.target.value)} />
      {err && <p role="alert" className="mb-2 text-sm text-rose-700">{err}</p>}
      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>Cerrar</button>
        <button className="btn-primary" disabled={busy || !hasta} onClick={() => send({ hasta: hasta + ':00' })}>Avanzar hasta esa hora</button>
      </div>
    </Modal>
  )
}
