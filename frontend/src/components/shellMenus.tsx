import * as Dialog from '@radix-ui/react-dialog'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown, UserRound, X } from 'lucide-react'
import { ReactNode, useEffect, useState } from 'react'
import { api } from '../api'
import { Button, IconButton, cx } from './kit'
import { ConfirmDialog } from './overlays'
import { useApp } from './ui'
import { fmtLargo, perfilCorto } from '../lib/fmt'

export function ProfileMenu({ dark, compact }: { dark?: boolean; compact?: boolean }) {
  const { perfil, perfiles, setPerfil } = useApp()
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <button type="button" className={cx('flex items-center gap-2 rounded-control border px-3 max-md:min-h-[44px] max-md:w-full', compact ? 'h-8 text-xs' : 'h-10', dark ? 'border-white/20 text-white hover:bg-white/10' : 'border-linea bg-superficie text-tinta hover:bg-fondo')} aria-label={`Perfil simulado ${perfil ? perfilCorto(perfil.nombre) : 'cargando'}. Cambiar perfil`}>
          <UserRound className="h-4 w-4 shrink-0" aria-hidden />
          <span className="flex flex-col items-start leading-tight"><span className={cx('text-xs', dark ? 'text-petroleo-texto' : 'text-tinta-2')}>Perfil simulado{' '}</span><span className="text-sm font-semibold">{perfil ? perfilCorto(perfil.nombre) : '…'}</span></span>
          <ChevronDown className="ml-auto h-4 w-4 shrink-0" aria-hidden />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={6} className="z-[70] w-72 rounded-panel border border-linea bg-superficie p-1.5 shadow-flota animate-fade-in">
          <p className="px-2.5 pb-1.5 pt-1 text-xs text-tinta-2">Perfil simulado, no es autenticación. Solo sirve para demostrar roles.</p>
          {perfiles.map(p => (
            <Menu.Item key={p.id} onSelect={() => setPerfil(p.id)} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-control px-2.5 text-sm text-tinta outline-none data-[highlighted]:bg-fondo">
              <span className="flex h-4 w-4 items-center justify-center">{p.id === perfil?.id && <Check className="h-4 w-4 text-accion" aria-hidden />}</span>
              <span className="flex-1"><span className="block font-semibold">{perfilCorto(p.nombre)}</span><span className="block text-xs text-tinta-2">{p.rol === 'secretaria' ? 'Puede operar la agenda y los cupos' : 'Solo lectura'}</span></span>
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}


export function ClockDialog({ open, ahora, onClose }: { open: boolean; ahora: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [hasta, setHasta] = useState('')
  const { refresh, toast } = useApp()
  useEffect(() => { if (open) { setHasta(ahora.slice(0, 16).replace(' ', 'T')); setErr('') } }, [open, ahora])
  const send = async (body: object) => {
    if (busy) return
    setBusy(true); setErr('')
    try {
      const r = await api<{ ahora: string; cupos_expirados: number }>('/reloj/avanzar', { method: 'POST', body })
      toast(`Reloj de simulación: ${fmtLargo(r.ahora)}${r.cupos_expirados ? `. ${r.cupos_expirados === 1 ? '1 cupo expiró' : `${r.cupos_expirados} cupos expiraron`}.` : ''}`)
      refresh(); onClose()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <ConfirmDialog open={open} onClose={onClose} title="Avanzar el reloj de la simulación" confirmLabel="Avanzar hasta esa hora" busy={busy} onConfirm={() => hasta && send({ hasta: hasta + ':00' })} cancelLabel="Cerrar">
      <p className="mb-3 text-tinta-2">El reloj solo avanza, nunca retrocede. Ahora son las <strong className="text-tinta">{ahora && fmtLargo(ahora)}</strong>. Los cupos que ya comenzaron expiran.</p>
      <div className="mb-4 flex flex-wrap gap-2">
        {[30, 60, 240, 1440].map(m => <Button key={m} variant="secondary" disabled={busy} onClick={() => send({ minutos: m })}>+{m >= 1440 ? '1 día' : m >= 60 ? `${m / 60} h` : `${m} min`}</Button>)}
      </div>
      <label className="mb-1 block text-xs font-semibold text-tinta-2" htmlFor="hasta">O avanzar hasta</label>
      <input id="hasta" type="datetime-local" className="h-10 w-full rounded-control border border-borde-control bg-superficie px-3 text-sm" value={hasta} onChange={e => setHasta(e.target.value)} />
      {err && <p role="alert" className="mt-2 text-sm text-peligro">{err}</p>}
    </ConfirmDialog>
  )
}

export function MobileDrawer({ open, onOpenChange, children }: { open: boolean; onOpenChange: (o: boolean) => void; children: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-tinta/50 animate-fade-in" />
        <Dialog.Content aria-describedby={undefined} className="on-dark fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-petroleo shadow-flota animate-panel-in">
          <Dialog.Title className="sr-only">Menú principal</Dialog.Title>
          <Dialog.Close asChild><IconButton label="Cerrar menú" className="absolute right-2 top-3 !text-petroleo-texto hover:!bg-white/10"><X className="h-5 w-5" aria-hidden /></IconButton></Dialog.Close>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
