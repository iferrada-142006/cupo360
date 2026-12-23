import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import * as Tip from '@radix-ui/react-tooltip'
import { CalendarDays, CalendarPlus, ChevronDown, CircleHelp, Clock, LayoutDashboard, ListOrdered, PhoneCall, RotateCcw, UserRound } from 'lucide-react'
import { api, getPerfil, nuevaSesion, setPerfilLS } from './api'
import { AppCtx, Perfil, ToastAction, useApp, useDevolverFoco } from './components/ui'
import { Button, Isotipo, ToastView, cx } from './components/kit'
import { ConfirmDialog } from './components/overlays'
import { fmtLargo, perfilCorto } from './lib/fmt'
import { abrirAgendar, go, parseHash } from './lib/nav'
export { go, parseHash }
const Hoy = lazy(() => import('./pages/Hoy'))
const Llamadas = lazy(() => import('./pages/Llamadas'))
const ListaEspera = lazy(() => import('./pages/ListaEspera'))
const Resumen = lazy(() => import('./pages/Resumen'))
const FichaTecnica = lazy(() => import('./pages/FichaTecnica'))
const Ayuda = lazy(() => import('./pages/Ayuda'))
const AgendarPanel = lazy(() => import('./components/AgendarPanel'))
const Ficha = lazy(() => import('./components/Ficha'))
const Buscador = lazy(() => import('./components/Buscador'))
const Bienvenida = lazy(() => import('./components/Tour').then(m => ({ default: m.Bienvenida })))
const Tour = lazy(() => import('./components/Tour').then(m => ({ default: m.Tour })))
const ProfileMenu = lazy(() => import('./components/shellMenus').then(m => ({ default: m.ProfileMenu })))
const ClockDialog = lazy(() => import('./components/shellMenus').then(m => ({ default: m.ClockDialog })))
const MobileDrawer = lazy(() => import('./components/shellMenus').then(m => ({ default: m.MobileDrawer })))

type NavItem = { id: string; label: string; Icon: typeof CalendarDays; rol: 'secretaria' | 'jefa'; que: string }
export const NAV: NavItem[] = [
  { id: 'hoy', label: 'Hoy', Icon: CalendarDays, rol: 'secretaria', que: 'Lo que te toca ahora y la agenda del día' },
  { id: 'llamadas', label: 'Llamadas', Icon: PhoneCall, rol: 'secretaria', que: 'A quién llamar, qué decir y qué hora ofrecer' },
  { id: 'espera', label: 'Lista de espera', Icon: ListOrdered, rol: 'secretaria', que: 'Quién espera, por qué en ese orden' },
  { id: 'resumen', label: 'Resumen', Icon: LayoutDashboard, rol: 'jefa', que: 'Horas perdidas, recuperadas y qué decidir' },
]
const TITULOS: Record<string, string> = { hoy: 'Hoy', llamadas: 'Llamadas', espera: 'Lista de espera', resumen: 'Resumen', 'ficha-tecnica': 'Ficha técnica', ayuda: 'Ayuda' }
/** Rutas antiguas → nuevas (las URL anteriores siguen funcionando). */
const REDIRECCION: Record<string, string> = { agenda: 'hoy', recuperacion: 'llamadas', recordatorios: 'llamadas', panel: 'resumen', historial: 'resumen', lab: 'ficha-tecnica' }

export default function App() {
  const [perfiles, setPerfiles] = useState<Perfil[]>([])
  const [perfilId, setPerfilId] = useState(getPerfil())
  const [ahora, setAhora] = useState('')
  const [version, setVersion] = useState(0)
  const [hash, setHash] = useState(parseHash())
  const [toastMsg, setToastMsg] = useState<{ msg: string; kind: 'ok' | 'err'; action?: ToastAction } | null>(null)
  const [clockOpen, setClockOpen] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [reinicio, setReinicio] = useState(false)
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
  useEffect(() => { api<{ llamadas: number }>('/contadores').then(r => setPendientes(r.llamadas)).catch(() => undefined) }, [version])
  useEffect(() => {
    const h = () => { setHash(parseHash()); setDrawer(false) }
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  // Rutas antiguas → nuevas
  useEffect(() => {
    const dest = REDIRECCION[hash.route]
    if (dest) { const q = hash.params.toString(); history.replaceState(null, '', `#/${dest}${q ? '?' + q : ''}`); setHash(parseHash()) }
  }, [hash.route, hash.params])

  const perfil = perfiles.find(p => p.id === perfilId) || null
  const ctx = {
    perfil, perfiles, ahora, version, refresh, toast, puedeOperar: perfil?.rol === 'secretaria', pendientes,
    actorNombre: (a: string) => {
      const p = perfiles.find(x => x.id === a)
      return p ? perfilCorto(p.nombre) : a === 'sistema' ? 'Sistema' : a === 'importacion' ? 'Importación inicial' : a
    },
    setPerfil: (id: string) => {
      setPerfilLS(id); setPerfilId(id); refresh()
      go(perfiles.find(p => p.id === id)?.rol === 'jefa' ? 'resumen' : 'hoy')
    },
  }
  const route = REDIRECCION[hash.route] || hash.route
  const conocida = [...NAV.map(n => n.id), 'ficha-tecnica', 'ayuda'].includes(route)
  const ruta = conocida ? route : 'hoy'
  useEffect(() => { document.title = `${TITULOS[ruta]} · Cupo360 (demostración)` }, [ruta])
  const esSecretaria = ['hoy', 'llamadas', 'espera'].includes(ruta)
  const page = (() => {
    switch (ruta) {
      case 'llamadas': return <Llamadas params={hash.params} />
      case 'espera': return <ListaEspera />
      case 'resumen': return <Resumen params={hash.params} />
      case 'ficha-tecnica': return <FichaTecnica params={hash.params} />
      case 'ayuda': return <Ayuda />
      default: return <Hoy key={hash.params.get('dia') || ''} params={hash.params} />
    }
  })()
  const items = NAV.filter(n => !perfil || n.rol === perfil.rol)

  return (
    <AppCtx.Provider value={ctx}>
      <Tip.Provider delayDuration={200} skipDelayDuration={100}>
        <a href="#contenido" onClick={e => { e.preventDefault(); document.getElementById('contenido')?.focus() }}
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90] focus:rounded-control focus:bg-superficie focus:px-3 focus:py-2 focus:font-semibold focus:shadow-flota">Saltar al contenido</a>
        <div className="flex min-h-screen flex-col">
          <DemoStrip onClock={() => setClockOpen(true)} onReset={() => setReinicio(true)} onMenu={() => setDrawer(true)} />
          <div className="flex min-h-0 flex-1 md:items-start">
            <aside aria-label="Navegación" className="on-dark sticky top-9 hidden h-[calc(100vh-2.25rem)] w-52 shrink-0 flex-col self-start bg-petroleo md:flex xl:w-60">
              <SideNav items={items} route={ruta} />
            </aside>
            <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
              <header className="sticky top-9 z-30 flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-linea bg-superficie px-3 py-2 md:px-6">
                <h1 className="min-w-0 text-xl font-semibold text-tinta max-sm:text-lg">{TITULOS[ruta]}</h1>
                <div className="ml-auto flex min-w-0 items-center gap-2">
                  <Suspense fallback={null}><Buscador /></Suspense>
                  {esSecretaria && ctx.puedeOperar && (
                    <Button data-tour="agendar" variant="primary" icon={<CalendarPlus className="h-5 w-5" aria-hidden />} onClick={() => abrirAgendar()}>Agendar hora</Button>
                  )}
                </div>
              </header>
              <main id="contenido" tabIndex={-1} className="min-w-0 flex-1 px-3 py-4 outline-none md:px-6 md:py-5">
                {ruta === 'hoy' && <Suspense fallback={null}><Bienvenida /></Suspense>}
                <Suspense fallback={<div role="status" aria-label="Cargando" className="space-y-3"><div className="skel h-10 w-full" /><div className="skel h-64 w-full" /></div>}>{page}</Suspense>
              </main>
            </div>
          </div>
          <BottomBar items={items} route={ruta} />
        </div>

        <Suspense fallback={null}>
          <AgendarPanel />
          <Ficha />
          <Tour />
          {drawer && (
            <MobileDrawer open onOpenChange={setDrawer}>
              <div className="space-y-2 p-3">
                <ClockControl onOpen={() => { setDrawer(false); setClockOpen(true) }} dark />
                <ProfileMenu dark />
                <button type="button" onClick={() => { setDrawer(false); setReinicio(true) }} className="flex min-h-[44px] w-full items-center gap-2 rounded-control border border-white/20 px-3 text-sm font-semibold text-white hover:bg-white/10"><RotateCcw className="h-4 w-4" aria-hidden />Empezar de nuevo</button>
                <a href="#/ayuda" className="flex min-h-[44px] w-full items-center gap-2 rounded-control border border-white/20 px-3 text-sm font-semibold text-white hover:bg-white/10"><CircleHelp className="h-4 w-4" aria-hidden />Ayuda</a>
              </div>
            </MobileDrawer>
          )}
          {clockOpen && <ClockDialog open ahora={ahora} onClose={() => setClockOpen(false)} />}
        </Suspense>
        <ConfirmDialog open={reinicio} onClose={() => setReinicio(false)} title="¿Empezar de nuevo?" confirmLabel="Sí, empezar de nuevo" onConfirm={nuevaSesion}>
          Se crea una copia nueva de los datos iniciales y el reloj vuelve al miércoles 16 de diciembre, 12:00. No se borra ningún registro de lo que hiciste antes.
        </ConfirmDialog>
        <ToastView toast={toastMsg} onClose={() => setToastMsg(null)} />
      </Tip.Provider>
    </AppCtx.Provider>
  )
}

/** Franja fina y separada con los controles de la demostración (reloj, perfil, empezar de nuevo, ayuda). */
function DemoStrip({ onClock, onReset, onMenu }: { onClock: () => void; onReset: () => void; onMenu: () => void }) {
  const { ahora, puedeOperar, perfil } = useApp()
  return (
    <div role="region" aria-label="Controles de la demostración" className="sticky top-0 z-40 flex h-9 shrink-0 items-center gap-2 border-b border-white/10 bg-[#082830] px-3 text-xs text-petroleo-texto md:px-4">
      <span className="font-semibold text-white">Demostración</span><span className="max-sm:hidden">con datos ficticios</span>
      <div className="ml-auto hidden items-center gap-2 md:flex">
        <button type="button" disabled={!puedeOperar} onClick={onClock} title={puedeOperar ? 'Avanzar el reloj de la simulación' : 'Solo la secretaria puede avanzar el reloj'}
          className="flex h-8 items-center gap-1.5 rounded-control border border-white/20 px-2.5 text-white enabled:hover:bg-white/10 disabled:opacity-70">
          <Clock className="h-3.5 w-3.5" aria-hidden /><span className="nums font-semibold">{ahora ? fmtLargo(ahora) : '…'}</span>{puedeOperar && <span className="text-petroleo-texto">· Avanzar</span>}
        </button>
        <Suspense fallback={<span className="flex h-8 items-center gap-1 rounded-control border border-white/20 px-2.5 text-white"><UserRound className="h-3.5 w-3.5" aria-hidden />{perfil ? perfilCorto(perfil.nombre) : '…'}<ChevronDown className="h-3.5 w-3.5" aria-hidden /></span>}><ProfileMenu dark compact /></Suspense>
        <button type="button" onClick={onReset} className="flex h-8 items-center gap-1.5 rounded-control border border-white/20 px-2.5 font-semibold text-white hover:bg-white/10"><RotateCcw className="h-3.5 w-3.5" aria-hidden />Empezar de nuevo</button>
        <a href="#/ayuda" className="flex h-8 items-center gap-1.5 rounded-control border border-white/20 px-2.5 font-semibold text-white hover:bg-white/10"><CircleHelp className="h-3.5 w-3.5" aria-hidden />Ayuda</a>
      </div>
      <button type="button" onClick={onMenu} className="ml-auto flex h-8 items-center gap-1.5 rounded-control border border-white/20 px-2.5 font-semibold text-white md:hidden"><Clock className="h-3.5 w-3.5" aria-hidden /><span className="nums">{ahora ? fmtLargo(ahora).slice(-5) : ''}</span> Controles</button>
    </div>
  )
}

function Badge({ n, className }: { n: number; className?: string }) {
  return n > 0 ? <span aria-label={`${n} por hacer`} className={cx('nums flex h-5 min-w-5 items-center justify-center rounded-full bg-cupo px-1.5 text-xs font-semibold text-cupo-fg', className)}>{n}</span> : null
}

function SideNav({ items, route }: { items: NavItem[]; route: string }) {
  const { pendientes } = useApp()
  return (
    <>
      <div className="flex h-14 shrink-0 items-center gap-2.5 px-4">
        <Isotipo size={28} /><span className="text-xl font-semibold tracking-tight text-white">Cupo<span className="text-accion-claro">360</span></span>
      </div>
      <nav aria-label="Principal" className="flex min-h-0 flex-1 flex-col gap-1 px-2 pb-3 pt-2">
        {items.map(i => (
          <a key={i.id} href={`#/${i.id}`} aria-current={route === i.id ? 'page' : undefined} data-tour={i.id === 'llamadas' ? 'llamadas' : undefined}
            className={cx('flex min-h-[44px] items-center gap-3 rounded-control px-3 text-base font-semibold transition-colors', route === i.id ? 'bg-white/15 text-white' : 'text-petroleo-texto hover:bg-white/10 hover:text-white')}>
            <i.Icon className="h-5 w-5 shrink-0" aria-hidden /><span className="min-w-0 flex-1 truncate">{i.label}</span>{i.id === 'llamadas' && <Badge n={pendientes} />}
          </a>
        ))}
        <div className="mt-auto border-t border-white/10 pt-2">
          <a href="#/ayuda" aria-current={route === 'ayuda' ? 'page' : undefined} className={cx('flex min-h-[44px] items-center gap-3 rounded-control px-3 text-base font-semibold', route === 'ayuda' ? 'bg-white/15 text-white' : 'text-petroleo-texto hover:bg-white/10 hover:text-white')}>
            <CircleHelp className="h-5 w-5" aria-hidden />Ayuda
          </a>
        </div>
      </nav>
    </>
  )
}

/** Debajo de 768 px: barra inferior con las mismas opciones (icono + texto). */
function BottomBar({ items, route }: { items: NavItem[]; route: string }) {
  const { pendientes } = useApp()
  return (
    <nav aria-label="Principal (móvil)" className="on-dark fixed inset-x-0 bottom-0 z-40 flex border-t border-white/10 bg-petroleo md:hidden">
      {items.map(i => (
        <a key={i.id} href={`#/${i.id}`} aria-current={route === i.id ? 'page' : undefined} data-tour={i.id === 'llamadas' ? 'llamadas' : undefined}
          className={cx('relative flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-xs font-semibold', route === i.id ? 'bg-white/15 text-white' : 'text-petroleo-texto')}>
          <i.Icon className="h-5 w-5" aria-hidden /><span className="truncate">{i.label}</span>
          {i.id === 'llamadas' && <Badge n={pendientes} className="absolute right-[18%] top-1" />}
        </a>
      ))}
      <a href="#/ayuda" aria-current={route === 'ayuda' ? 'page' : undefined} className={cx('flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-xs font-semibold', route === 'ayuda' ? 'bg-white/15 text-white' : 'text-petroleo-texto')}>
        <CircleHelp className="h-5 w-5" aria-hidden />Ayuda
      </a>
    </nav>
  )
}

function ClockControl({ onOpen, dark }: { onOpen: () => void; dark?: boolean }) {
  const { ahora, puedeOperar } = useApp()
  const base = cx('flex min-h-[44px] w-full items-center gap-2 rounded-control border px-3', dark ? 'border-white/20 text-white' : 'border-linea bg-superficie text-tinta')
  const inner = <><Clock className="h-4 w-4 shrink-0" aria-hidden /><span className="nums text-sm font-semibold">{ahora ? fmtLargo(ahora) : '…'}</span>{puedeOperar && <span className="ml-auto text-xs">Avanzar reloj</span>}</>
  return puedeOperar ? <button type="button" onClick={onOpen} className={base}>{inner}</button> : <div className={base}>{inner}</div>
}
