import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import * as Tip from '@radix-ui/react-tooltip'
import { BellRing, CalendarDays, ChevronDown, CircleDashed, Clock, FlaskConical, History, LayoutDashboard, ListOrdered, MenuIcon, UserRound } from 'lucide-react'
import { api, getPerfil, setPerfilLS } from './api'
import { AppCtx, Perfil, ToastAction, useApp, useDevolverFoco, useMedia } from './components/ui'
import { Isotipo, IconButton, LabTag, ToastView, Tooltip, cx } from './components/kit'
import { fmtLargo, perfilCorto } from './lib/fmt'
import Agenda from './pages/Agenda'
const Recuperacion = lazy(() => import('./pages/Recuperacion'))
const ListaEspera = lazy(() => import('./pages/ListaEspera'))
const Recordatorios = lazy(() => import('./pages/Recordatorios'))
const Historial = lazy(() => import('./pages/Historial'))
const Panel = lazy(() => import('./pages/Panel'))
const Lab = lazy(() => import('./pages/Lab'))
const ProfileMenu = lazy(() => import('./components/shellMenus').then(m => ({ default: m.ProfileMenu })))
const ClockDialog = lazy(() => import('./components/shellMenus').then(m => ({ default: m.ClockDialog })))
const MobileDrawer = lazy(() => import('./components/shellMenus').then(m => ({ default: m.MobileDrawer })))

type NavItem = { id: string; label: string; Icon: typeof CalendarDays }
const OPERACIONAL: NavItem[] = [
  { id: 'agenda', label: 'Agenda ambulatoria', Icon: CalendarDays },
  { id: 'recuperacion', label: 'Recuperación de cupos', Icon: CircleDashed },
  { id: 'espera', label: 'Lista de espera', Icon: ListOrdered },
  { id: 'recordatorios', label: 'Recordatorios', Icon: BellRing },
  { id: 'historial', label: 'Historial de ofertas', Icon: History },
  { id: 'panel', label: 'Panel de gestión', Icon: LayoutDashboard },
]
const LAB: NavItem = { id: 'lab', label: 'Cupo360 Lab', Icon: FlaskConical }
const TITULOS: Record<string, string> = Object.fromEntries([...OPERACIONAL, LAB].map(i => [i.id, i.label]))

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
  const [toastMsg, setToastMsg] = useState<{ msg: string; kind: 'ok' | 'err'; action?: ToastAction } | null>(null)
  const [clockOpen, setClockOpen] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [pendientes, setPendientes] = useState(0)
  const timer = useRef<number>()
  useDevolverFoco(drawer)
  useDevolverFoco(clockOpen)

  const refresh = useCallback(() => setVersion(v => v + 1), [])
  const toast = useCallback((msg: string, kind: 'ok' | 'err' = 'ok', action?: ToastAction) => {
    setToastMsg({ msg, kind, action })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToastMsg(null), action ? 12000 : kind === 'err' ? 8000 : 5000)
  }, [])

  useEffect(() => { api<Perfil[]>('/perfiles').then(setPerfiles).catch(() => undefined) }, [])
  useEffect(() => { api<{ ahora: string }>('/reloj').then(r => setAhora(r.ahora)).catch(() => undefined) }, [version])
  useEffect(() => {
    api<{ items: { estado: string }[] }>('/cupos?estado=disponible,en_oferta,sin_candidatos').then(r => setPendientes(r.items.length)).catch(() => undefined)
  }, [version])
  useEffect(() => {
    const h = () => { setHash(parseHash()); setDrawer(false) }
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  useEffect(() => { document.title = `${TITULOS[hash.route] || TITULOS.agenda} · Cupo360 (demostración)` }, [hash.route])

  const perfil = perfiles.find(p => p.id === perfilId) || null
  const ctx = {
    perfil, perfiles, ahora, version, refresh, toast, puedeOperar: perfil?.rol === 'secretaria', pendientes,
    actorNombre: (a: string) => {
      const p = perfiles.find(x => x.id === a)
      return p ? perfilCorto(p.nombre) : a === 'sistema' ? 'Sistema' : a === 'importacion' ? 'Importación inicial' : a
    },
    setPerfil: (id: string) => {
      setPerfilLS(id); setPerfilId(id); refresh()
      // Al cambiar a la jefa se abre el panel; entrar por una URL concreta nunca redirige.
      if (perfiles.find(p => p.id === id)?.rol === 'jefa') go('panel')
    },
  }
  const known = [...OPERACIONAL, LAB].some(i => i.id === hash.route)
  const route = known ? hash.route : 'agenda'
  const page = (() => {
    switch (route) {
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
      <Tip.Provider delayDuration={200} skipDelayDuration={100}>
        <a href="#contenido" onClick={e => { e.preventDefault(); document.getElementById('contenido')?.focus() }}
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90] focus:rounded-control focus:bg-superficie focus:px-3 focus:py-2 focus:font-semibold focus:shadow-flota">Saltar al contenido</a>
        <div className="min-h-screen md:flex">
          <aside aria-label="Navegación" className="on-dark sticky top-0 hidden h-screen shrink-0 flex-col bg-petroleo md:flex md:w-16 xl:w-64">
            <SideNav route={route} compact />
          </aside>
          <div className="flex min-h-screen min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-linea bg-superficie px-3 md:px-6">
              <IconButton label="Abrir menú" className="md:hidden" onClick={() => setDrawer(true)}><MenuIcon className="h-5 w-5" aria-hidden /></IconButton>
              <h1 className="min-w-0 flex-1 truncate text-xl font-semibold text-tinta max-sm:text-base">{TITULOS[route]}{route === 'lab' && <span className="ml-3 align-middle max-sm:hidden"><LabTag /></span>}</h1>
              <span className="whitespace-nowrap rounded-tag border border-linea bg-fondo px-2 py-1 text-xs font-semibold text-tinta-2">
                <span className="max-sm:hidden">Demostración con datos ficticios</span><span className="sm:hidden">Datos ficticios</span>
              </span>
              <div className="hidden items-center gap-2 md:flex"><ClockControl onOpen={() => setClockOpen(true)} /><Suspense fallback={<PerfilEstatico />}><ProfileMenu /></Suspense></div>
            </header>
            <main id="contenido" tabIndex={-1} className="min-w-0 flex-1 px-3 py-4 outline-none md:px-6 md:py-5"><Suspense fallback={<div role="status" aria-label="Cargando" className="space-y-3"><div className="skel h-10 w-full" /><div className="skel h-64 w-full" /></div>}>{page}</Suspense></main>
          </div>
        </div>

        <Suspense fallback={null}>
          {drawer && (
            <MobileDrawer open onOpenChange={setDrawer}>
              <SideNav route={route} onNavigate={() => setDrawer(false)} />
              <div className="space-y-2 border-t border-white/10 bg-black/10 p-3">
                <ClockControl onOpen={() => { setDrawer(false); setClockOpen(true) }} dark />
                <ProfileMenu dark />
              </div>
            </MobileDrawer>
          )}
          {clockOpen && <ClockDialog open ahora={ahora} onClose={() => setClockOpen(false)} />}
        </Suspense>
        <ToastView toast={toastMsg} onClose={() => setToastMsg(null)} />
      </Tip.Provider>
    </AppCtx.Provider>
  )
}

function SideNav({ route, compact, onNavigate }: { route: string; compact?: boolean; onNavigate?: () => void }) {
  const { pendientes } = useApp()
  const ancho = useMedia('(min-width: 1280px)')
  const item = (i: NavItem) => {
    const active = route === i.id
    const badge = i.id === 'recuperacion' && pendientes > 0 ? pendientes : 0
    const link = (
      <a href={`#/${i.id}`} onClick={onNavigate} aria-current={active ? 'page' : undefined}
        className={cx('relative flex h-11 items-center gap-3 rounded-control px-3 text-sm font-semibold transition-colors',
          compact && 'md:justify-center md:px-0 xl:justify-start xl:px-3',
          active ? 'bg-white/15 text-white' : 'text-petroleo-texto hover:bg-white/10 hover:text-white')}>
        <i.Icon className="h-5 w-5 shrink-0" aria-hidden />
        <span className={cx('min-w-0 flex-1 truncate', compact && 'md:sr-only xl:not-sr-only')}>{i.label}{i.id === 'lab' && <span className="mt-0.5 block w-fit rounded-tag bg-est-lab-bg px-1.5 text-xs font-semibold leading-4 text-est-lab-fg">Exploratorio</span>}</span>
        {badge > 0 && (
          <span aria-label={`${badge} ${badge === 1 ? 'cupo pendiente' : 'cupos pendientes'}`}
            className={cx('nums flex h-5 min-w-5 items-center justify-center rounded-full bg-cupo px-1.5 text-xs font-semibold text-cupo-fg', compact && 'md:absolute md:right-1 md:top-1 md:h-4 md:min-w-4 md:px-1 xl:static xl:h-5 xl:min-w-5 xl:px-1.5')}>{badge}</span>
        )}
      </a>
    )
    return compact && !ancho ? <Tooltip key={i.id} side="right" content={i.label}><span className="block">{link}</span></Tooltip> : <div key={i.id}>{link}</div>
  }
  return (
    <>
      <div className={cx('flex h-14 shrink-0 items-center gap-2.5 px-4', compact && 'md:justify-center md:px-0 xl:justify-start xl:px-4')}>
        <Isotipo size={28} />
        <span className={cx('text-xl font-semibold tracking-tight text-white', compact && 'md:hidden xl:inline')}>Cupo<span className="text-accion-claro">360</span></span>
      </div>
      <nav aria-label="Principal" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-3 pt-2">
        {OPERACIONAL.map(item)}
        <div className="mt-auto pt-3"><div className="mb-2 border-t border-white/10" />{item(LAB)}</div>
      </nav>
    </>
  )
}

function ClockControl({ onOpen, dark }: { onOpen: () => void; dark?: boolean }) {
  const { ahora, puedeOperar } = useApp()
  const texto = ahora ? fmtLargo(ahora) : '…'
  const inner = (
    <>
      <Clock className="h-4 w-4 shrink-0" aria-hidden />
      <span className="flex flex-col items-start leading-tight"><span className={cx('text-xs', dark ? 'text-petroleo-texto' : 'text-tinta-2')}>Simulación</span><span className="nums text-sm font-semibold">{texto}</span></span>
      {puedeOperar && <span className="ml-1 rounded-tag bg-accion px-1.5 py-0.5 text-xs font-semibold text-white">Avanzar reloj</span>}
    </>
  )
  const base = cx('flex h-10 items-center gap-2 rounded-control border px-3 max-md:min-h-[44px] max-md:w-full', dark ? 'border-white/20 text-white' : 'border-linea bg-superficie text-tinta')
  return puedeOperar
    ? <button type="button" onClick={onOpen} className={cx(base, dark ? 'hover:bg-white/10' : 'hover:bg-fondo')} title="Reloj de negocio de la simulación (America/Santiago); no es la hora real del servidor">{inner}</button>
    : <div className={base} title="Reloj de negocio de la simulación (America/Santiago)">{inner}</div>
}


/** Marcador visible mientras carga el menú de perfil (mismo aspecto, sin Radix). */
function PerfilEstatico() {
  const { perfil } = useApp()
  return (
    <div className="flex h-10 items-center gap-2 rounded-control border border-linea bg-superficie px-3 text-tinta">
      <UserRound className="h-4 w-4 shrink-0" aria-hidden />
      <span className="flex flex-col items-start leading-tight"><span className="text-xs text-tinta-2">Perfil simulado{' '}</span><span className="text-sm font-semibold">{perfil ? perfilCorto(perfil.nombre) : '…'}</span></span>
      <ChevronDown className="ml-auto h-4 w-4 shrink-0" aria-hidden />
    </div>
  )
}
