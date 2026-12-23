import * as Tip from '@radix-ui/react-tooltip'
import {
  Calendar, CalendarCheck, Check, ChevronDown, CircleCheck, CircleDashed, Clock, Hourglass, Info, Loader2, LogIn, PhoneCall, PhoneMissed,
  Search, SearchX, TriangleAlert, UserX, X, FlaskConical, Lock, AlertCircle,
} from 'lucide-react'
import { ButtonHTMLAttributes, ReactNode, forwardRef, InputHTMLAttributes, SelectHTMLAttributes, useRef, KeyboardEvent } from 'react'
import { estadoLabel } from '../lib/fmt'

const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')
export { cx }

/* ───────── Botones ───────── */
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-outline'; size?: 'md' | 'sm'; loading?: boolean; icon?: ReactNode }
const BTN: Record<string, string> = {
  primary: 'bg-accion text-white border-accion hover:bg-accion-hover active:bg-accion-hover',
  secondary: 'bg-superficie text-tinta border-borde-control hover:bg-fondo active:bg-linea',
  ghost: 'bg-transparent text-tinta-2 border-transparent hover:bg-linea/60 active:bg-linea',
  danger: 'bg-peligro text-white border-peligro hover:bg-peligro-hover',
  'danger-outline': 'bg-superficie text-peligro border-peligro/60 hover:bg-peligro-fondo active:bg-peligro-fondo',
}
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ variant = 'secondary', size = 'md', loading, icon, className, children, disabled, ...rest }, ref) {
  return (
    <button ref={ref} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cx('inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-control border font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-55',
        size === 'md' ? 'h-11 px-4 text-base' : 'h-9 px-3 text-sm', 'max-md:min-h-[44px]', BTN[variant], className)} {...rest}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  )
})
export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: 'md' | 'sm' }>(function IconButton({ label, size = 'md', className, children, ...rest }, ref) {
  return (
    <button ref={ref} aria-label={label} title={label} className={cx('inline-flex items-center justify-center rounded-control text-tinta-2 transition-colors hover:bg-linea/70 active:bg-linea disabled:opacity-50', size === 'md' ? 'h-10 w-10' : 'h-8 w-8', 'max-md:h-11 max-md:w-11', className)} {...rest}>{children}</button>
  )
})

/* ───────── Campos ───────── */
export function Field({ label, htmlFor, children, className, hint }: { label: string; htmlFor?: string; children: ReactNode; className?: string; hint?: string }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1 block text-xs font-semibold text-tinta-2">{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-tinta-2">{hint}</p>}
    </div>
  )
}
const CONTROL = 'h-10 w-full rounded-control border border-borde-control bg-superficie px-3 text-sm text-tinta placeholder:text-tinta-2/70 transition-colors hover:border-tinta-2 disabled:opacity-60 max-md:h-11'
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <div className={cx('relative', className)}>
      <select ref={ref} className={cx(CONTROL, 'appearance-none pr-9')} {...rest}>{children}</select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tinta-2" aria-hidden />
    </div>
  )
})
export const DateField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function DateField({ className, type = 'date', ...rest }, ref) {
  return <input ref={ref} type={type} className={cx(CONTROL, 'min-w-[9.5rem]', className)} {...rest} />
})
export const TextField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextField({ className, ...rest }, ref) {
  return <input ref={ref} className={cx(CONTROL, className)} {...rest} />
})
export function SearchField({ value, onChange, placeholder, id, className, label }: { value: string; onChange: (v: string) => void; placeholder?: string; id: string; className?: string; label: string }) {
  return (
    <div className={cx('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tinta-2" aria-hidden />
      <input id={id} aria-label={label} className={cx(CONTROL, 'pl-9', value && 'pr-9')} placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} />
      {value && <button type="button" aria-label="Borrar búsqueda" className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-control text-tinta-2 hover:bg-linea" onClick={() => onChange('')}><X className="h-4 w-4" aria-hidden /></button>}
    </div>
  )
}
export function SegmentedControl<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { id: T; label: string; icon?: ReactNode }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex h-10 rounded-control border border-borde-control bg-superficie p-0.5 max-md:h-11">
      {options.map(o => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}
          className={cx('inline-flex items-center gap-1.5 rounded-[6px] px-3 text-sm font-semibold transition-colors', value === o.id ? 'bg-petroleo text-white' : 'text-tinta-2 hover:bg-fondo')}>
          {o.icon}{o.label}
        </button>
      ))}
    </div>
  )
}
export function FilterChip({ pressed, onClick, children, count, tone }: { pressed: boolean; onClick: () => void; children: ReactNode; count?: number; tone?: string }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick}
      className={cx('inline-flex h-9 items-center gap-2 rounded-full border px-3 text-sm font-semibold transition-colors max-md:min-h-[44px]', pressed ? 'border-petroleo bg-petroleo text-white' : 'border-borde-control bg-superficie text-tinta hover:bg-fondo')}>
      {children}
      {count !== undefined && <span className={cx('nums rounded-full px-1.5 text-xs', pressed ? 'bg-white/20 text-white' : tone || 'bg-linea text-tinta')}>{count}</span>}
    </button>
  )
}

/* ───────── Etiquetas de estado ───────── */
const ESTADO_STYLE: Record<string, [string, string, typeof Check]> = {
  agendada: ['text-est-agendada-fg bg-est-agendada-bg', '', Calendar],
  confirmada: ['text-est-confirmada-fg bg-est-confirmada-bg', '', CalendarCheck],
  llego: ['text-est-llego-fg bg-est-llego-bg', '', LogIn],
  atendida: ['text-est-atendida-fg bg-est-atendida-bg', '', Check],
  no_asistio: ['text-est-noasistio-fg bg-est-noasistio-bg', '', UserX],
  cancelada: ['text-est-cancelada-fg bg-est-cancelada-bg', '', X],
  disponible: ['text-cupo-fg bg-cupo', '', CircleDashed],
  en_oferta: ['text-cupo-fg bg-cupo', '', PhoneCall],
  recuperado: ['text-est-llego-fg bg-est-llego-bg', '', CircleCheck],
  sin_candidatos: ['text-est-cancelada-fg bg-est-cancelada-bg', '', SearchX],
  expirado: ['text-est-cancelada-fg bg-est-cancelada-bg', '', Hourglass],
  pendiente: ['text-est-confirmada-fg bg-est-confirmada-bg', '', Clock],
  aceptada: ['text-est-atendida-fg bg-est-atendida-bg', '', Check],
  rechazada: ['text-est-noasistio-fg bg-est-noasistio-bg', '', X],
  no_contesta: ['text-est-agendada-fg bg-est-agendada-bg', '', PhoneMissed],
  expirada: ['text-est-cancelada-fg bg-est-cancelada-bg', '', Hourglass],
  invalidada: ['text-est-noasistio-fg bg-est-noasistio-bg', '', TriangleAlert],
  vigente: ['text-est-confirmada-fg bg-est-confirmada-bg', '', Clock],
  asignada: ['text-est-atendida-fg bg-est-atendida-bg', '', Check],
}
export function StatusBadge({ estado, className }: { estado: string; className?: string }) {
  const [tone, , Icon] = ESTADO_STYLE[estado] || ['text-tinta bg-linea', '', Info]
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-tag px-1.5 py-0.5 text-xs font-semibold', tone, className)}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />{estadoLabel(estado)}
    </span>
  )
}
export type Riesgo = { marca: boolean; inasistencias: number; fechas?: string[]; explicacion: string }
export function RiskBadge({ riesgo, compact }: { riesgo: Riesgo; compact?: boolean }) {
  if (!riesgo.marca) {
    return riesgo.inasistencias ? <span className="text-xs text-tinta-2">{riesgo.inasistencias} {riesgo.inasistencias === 1 ? 'inasistencia reciente' : 'inasistencias recientes'}</span> : null
  }
  return (
    <Tooltip content={riesgo.explicacion}>
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-tag bg-est-riesgo-bg px-1.5 py-0.5 text-xs font-semibold text-est-riesgo-fg">
        <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />{compact ? `Riesgo · ${riesgo.inasistencias}` : `Riesgo de inasistencia · ${riesgo.inasistencias}`}
      </span>
    </Tooltip>
  )
}
export function LabTag({ children = 'Exploratorio' }: { children?: ReactNode }) {
  return <span className="inline-flex items-center gap-1 rounded-tag bg-est-lab-bg px-1.5 py-0.5 text-xs font-semibold text-est-lab-fg"><FlaskConical className="h-3.5 w-3.5" aria-hidden />{children}</span>
}

/* ───────── El cupo: forma propia del producto ───────── */
export type CupoEstado = 'disponible' | 'en_oferta' | 'recuperado' | 'expirado' | 'sin_candidatos'
const SLOT: Record<CupoEstado, string> = { disponible: 'slot-liberado', en_oferta: 'slot-oferta', recuperado: 'slot-recuperado', expirado: 'slot-expirado', sin_candidatos: 'slot-expirado' }
export function SlotBlock({ estado, className, children, animate, ...rest }: { estado: CupoEstado; className?: string; children?: ReactNode; animate?: boolean } & React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cx('slot', SLOT[estado] || 'slot-expirado', animate && 'animate-slot-fill', className)} {...rest}>{children}</div>
}

/* ───────── Tooltip ───────── */
export function Tooltip({ content, children, side = 'top' }: { content: ReactNode; children: ReactNode; side?: 'top' | 'right' | 'bottom' | 'left' }) {
  return (
    <Tip.Root delayDuration={200}>
      <Tip.Trigger asChild>{children}</Tip.Trigger>
      <Tip.Portal>
        <Tip.Content side={side} sideOffset={6} className="z-[70] max-w-xs rounded-control bg-tinta px-3 py-2 text-xs leading-4 text-white shadow-flota animate-fade-in">
          {content}<Tip.Arrow className="fill-tinta" />
        </Tip.Content>
      </Tip.Portal>
    </Tip.Root>
  )
}
export function InfoTip({ text, label = 'Más información' }: { text: ReactNode; label?: string }) {
  return (
    <Tooltip content={text}>
      <button type="button" aria-label={label} className="inline-flex h-5 w-5 items-center justify-center rounded-full text-tinta-2 hover:bg-linea hover:text-tinta"><Info className="h-4 w-4" aria-hidden /></button>
    </Tooltip>
  )
}

/* ───────── Estados: vacío, carga, error ───────── */
export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {icon && <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-fondo text-tinta-2">{icon}</div>}
      <p className="text-base font-semibold text-tinta">{title}</p>
      {children && <p className="mt-1 max-w-md text-sm text-tinta-2">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
export const Skeleton = ({ className }: { className?: string }) => <div className={cx('skel', className)} aria-hidden />
export function LoadingBlock({ rows = 5, what = 'datos' }: { rows?: number; what?: string }) {
  return (
    <div role="status" aria-label={`Cargando ${what}`} className="space-y-3 p-4">
      <span className="sr-only">Cargando {what}…</span>
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}
    </div>
  )
}
export function ErrorState({ msg, onRetry }: { msg: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="m-4 flex flex-wrap items-center gap-3 rounded-panel border border-peligro/40 bg-peligro-fondo p-4 text-sm text-peligro">
      <AlertCircle className="h-5 w-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">No se pudo cargar. {msg}</span>
      {onRetry && <Button size="sm" variant="danger-outline" onClick={onRetry}>Reintentar</Button>}
    </div>
  )
}

/* ───────── Estructura de página ───────── */
export function PageHeader({ sub, right }: { sub?: ReactNode; right?: ReactNode }) {
  if (!sub && !right) return null
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      {sub ? <p className="max-w-3xl text-sm text-tinta-2">{sub}</p> : <span />}
      {right}
    </div>
  )
}
export function Panel({ children, className, as: As = 'section', ...rest }: { children: ReactNode; className?: string; as?: 'section' | 'div' } & React.HTMLAttributes<HTMLElement>) {
  return <As className={cx('rounded-panel border border-linea bg-superficie', className)} {...rest}>{children}</As>
}
export function Stat({ label, value, sub, hint, tone, big }: { label: string; value: ReactNode; sub?: ReactNode; hint?: ReactNode; tone?: 'cupo' | 'ok' | 'neutral'; big?: boolean }) {
  return (
    <div className={cx('rounded-panel border p-3', tone === 'cupo' ? 'border-cupo-borde/50 bg-cupo' : tone === 'ok' ? 'border-accion/30 bg-est-llego-bg' : 'border-linea bg-superficie')}>
      <div className="flex items-center justify-between gap-1 text-xs font-semibold text-tinta-2"><span>{label}</span>{hint && <InfoTip text={hint} label={`Qué significa: ${label}`} />}</div>
      <div className={cx('nums mt-0.5 font-semibold text-tinta', big ? 'text-5xl' : typeof value === 'string' && value.length > 6 ? 'text-xl leading-9' : 'text-3xl')}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-tinta-2">{sub}</div>}
    </div>
  )
}
export function Permanente({ children }: { children: ReactNode }) {
  return <p className="flex items-center gap-1.5 text-xs text-tinta-2"><Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />{children}</p>
}

/* ───────── Pestañas accesibles ───────── */
export function Tabs<T extends string>({ tabs, value, onChange, label, lab }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; label: string; lab?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex(t => t.id === value)
    const n = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1
    if (n < 0) return
    e.preventDefault(); onChange(tabs[n].id)
    requestAnimationFrame(() => ref.current?.querySelectorAll<HTMLElement>('[role=tab]')[n]?.focus())
  }
  return (
    <div ref={ref} role="tablist" aria-label={label} onKeyDown={key} className="scroll-thin flex gap-1 overflow-x-auto border-b border-linea">
      {tabs.map(t => (
        <button key={t.id} role="tab" id={`tab-${t.id}`} aria-selected={value === t.id} tabIndex={value === t.id ? 0 : -1} onClick={() => onChange(t.id)}
          className={cx('-mb-px inline-flex h-11 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition-colors',
            value === t.id ? (lab ? 'border-est-lab-fg text-est-lab-fg' : 'border-accion text-accion') : 'border-transparent text-tinta-2 hover:text-tinta')}>
          {t.label}{t.count !== undefined && <span className="nums rounded-full bg-linea px-1.5 text-xs text-tinta">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

/* ───────── Tabla de datos con encabezado fijo ───────── */
export type Col<T> = { key: string; header: ReactNode; cell: (r: T) => ReactNode; align?: 'left' | 'right'; className?: string; width?: string }
export function DataTable<T>({ columns, rows, rowKey, caption, className, maxHeight, rowClass, card }: {
  columns: Col<T>[]; rows: T[]; rowKey: (r: T) => string | number; caption?: string; className?: string; maxHeight?: string; rowClass?: (r: T) => string; card?: (r: T) => ReactNode
}) {
  return (
    <>
      {card && <ul className="divide-y divide-linea md:hidden">{rows.map(r => <li key={rowKey(r)} className="p-3">{card(r)}</li>)}</ul>}
      <div className={cx('scroll-thin overflow-auto', card && 'max-md:hidden', className)} style={maxHeight ? { maxHeight } : undefined}>
        <table className="w-full border-separate border-spacing-0 text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr>{columns.map(c => <th key={c.key} scope="col" style={c.width ? { width: c.width } : undefined} className={cx('sticky top-[92px] z-10 border-b border-linea bg-fondo px-3 py-2 text-xs font-semibold text-tinta-2', c.align === 'right' ? 'text-right' : 'text-left')}>{c.header}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={rowKey(r)} className={cx('hover:bg-fondo/70', rowClass?.(r))}>
                {columns.map(c => <td key={c.key} className={cx('border-b border-linea px-3 py-2 align-middle', c.align === 'right' && 'text-right', c.className)}>{c.cell(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

/* ───────── Toast ───────── */
export function ToastView({ toast, onClose }: { toast: { msg: string; kind: 'ok' | 'err'; action?: { label: string; onClick: () => void } } | null; onClose: () => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-3 z-[80] flex justify-end md:inset-x-auto md:bottom-5 md:right-5" aria-live={toast?.kind === 'err' ? 'assertive' : 'polite'} aria-atomic>
      {toast && (
        <div role={toast.kind === 'err' ? 'alert' : 'status'} className={cx('pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-panel border bg-superficie p-3 pr-2 shadow-flota animate-pop-in', toast.kind === 'err' ? 'border-peligro/50' : 'border-accion/40')}>
          {toast.kind === 'err' ? <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-peligro" aria-hidden /> : <CircleCheck className="mt-0.5 h-5 w-5 shrink-0 text-accion" aria-hidden />}
          <div className="min-w-0 flex-1 text-sm text-tinta">
            <p>{toast.msg}</p>
            {toast.action && <Button size="sm" variant="primary" className="mt-2" onClick={() => { toast.action!.onClick(); onClose() }}>{toast.action.label}</Button>}
          </div>
          <IconButton label="Cerrar aviso" size="sm" onClick={onClose}><X className="h-4 w-4" aria-hidden /></IconButton>
        </div>
      )}
    </div>
  )
}

/* ───────── Isotipo: dos bloques de cupo (uno ocupado, uno liberado) ───────── */
export function Isotipo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden role="img">
      <rect width="32" height="32" rx="7" fill="var(--petroleo)" stroke="var(--isotipo-borde)" />
      <rect x="6" y="9" width="9" height="14" rx="2.5" fill="var(--accion)" stroke="var(--accion-claro)" strokeWidth="1.5" />
      <rect x="17" y="9" width="9" height="14" rx="2.5" fill="var(--cupo-bg)" stroke="var(--cupo-borde)" strokeWidth="1.8" strokeDasharray="3 2.2" />
    </svg>
  )
}
export { Tip }
