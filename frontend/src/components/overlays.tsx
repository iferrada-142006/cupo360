import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { ReactNode } from 'react'
import { Button, IconButton, cx } from './kit'

/* ───────── Diálogo y panel lateral ───────── */
export function ConfirmDialog({ open, onClose, title, children, confirmLabel, onConfirm, busy, danger, hideConfirm, cancelLabel = 'Volver' }: {
  open: boolean; onClose: () => void; title: string; children?: ReactNode; confirmLabel?: string; onConfirm?: () => void; busy?: boolean; danger?: boolean; hideConfirm?: boolean; cancelLabel?: string
}) {
  return (
    <Dialog.Root open={open} onOpenChange={o => { if (!o && !busy) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-tinta/45 animate-fade-in" />
        <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-panel border border-linea bg-superficie p-5 shadow-flota animate-pop-in">
          <Dialog.Title className="mb-3 text-xl font-semibold text-tinta">{title}</Dialog.Title>
          <div className="text-sm text-tinta">{children}</div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={onClose} disabled={busy}>{cancelLabel}</Button>
            {!hideConfirm && <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={busy}>{confirmLabel}</Button>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function SidePanel({ open, onClose, title, subtitle, children, footer, side = 'right', width = 'md:w-[420px]' }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; side?: 'right' | 'left'; width?: string }) {
  return (
    <Dialog.Root open={open} onOpenChange={o => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-tinta/10 max-md:bg-tinta/40" />
        <Dialog.Content aria-describedby={undefined}
          className={cx('fixed inset-y-0 z-40 flex w-full flex-col border-linea bg-superficie shadow-flota animate-panel-in max-md:inset-0', width, side === 'right' ? 'right-0 border-l' : 'left-0 border-r')}>
          <div className="flex items-start gap-3 border-b border-linea px-5 py-4">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="truncate text-xl font-semibold text-tinta">{title}</Dialog.Title>
              {subtitle && <div className="mt-0.5 text-sm text-tinta-2">{subtitle}</div>}
            </div>
            <Dialog.Close asChild><IconButton label="Cerrar panel" className="-mr-2 -mt-1"><X className="h-5 w-5" aria-hidden /></IconButton></Dialog.Close>
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="border-t border-linea bg-superficie px-5 py-3">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

