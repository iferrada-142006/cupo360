import { useEffect, useState } from 'react'
import { api } from '../api'
import { ConfirmDialog } from '../components/overlays'
import { Grupo, MOTIVOS } from './LlamadaTipos'

/** Diálogo «No vendrá»: motivo en lista corta y, si hay varias horas, cuáles se cancelan. */
export default function LlamadaNoVendra({ g, busy, onClose, onConfirm }: { g: Grupo | null; busy: boolean; onClose: () => void; onConfirm: (citaIds: string[], motivo: string) => void }) {
  const [motivo, setMotivo] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const [intento, setIntento] = useState(false)
  const [frase, setFrase] = useState('')
  useEffect(() => {
    setMotivo(''); setIntento(false); setFrase('')
    setSel(g ? g.citas.map(c => c.cita_id) : [])
  }, [g?.paciente_id])
  const primera = g ? sel[0] : null
  useEffect(() => {
    if (!primera) { setFrase(''); return }
    let vivo = true
    api<{ frase: string }>(`/citas/${primera}/si-cancela`).then(r => vivo && setFrase(r.frase)).catch(() => vivo && setFrase(''))
    return () => { vivo = false }
  }, [primera])
  if (!g) return <ConfirmDialog open={false} onClose={onClose} title="" />
  const falta = intento && (!motivo || !sel.length)
  return (
    <ConfirmDialog open title={`${g.paciente_id} no vendrá`} onClose={onClose} busy={busy} danger
      confirmLabel={sel.length > 1 ? `Cancelar ${sel.length} horas` : 'Cancelar la hora'} cancelLabel="Volver"
      onConfirm={() => { setIntento(true); if (motivo && sel.length) onConfirm(sel, motivo) }}>
      <div className="space-y-4 text-base">
        {g.citas.length > 1 && (
          <fieldset>
            <legend className="mb-1 font-semibold text-tinta">Qué horas cancela</legend>
            {g.citas.map(c => (
              <label key={c.cita_id} className="flex min-h-[44px] cursor-pointer items-center gap-3">
                <input type="checkbox" className="h-5 w-5 accent-[var(--accion)]" checked={sel.includes(c.cita_id)} onChange={e => setSel(s => e.target.checked ? [...s, c.cita_id] : s.filter(x => x !== c.cita_id))} />
                <span>{c.cuando} · {c.especialidad}</span>
              </label>
            ))}
          </fieldset>
        )}
        <fieldset>
          <legend className="mb-1 font-semibold text-tinta">¿Por qué no vendrá?</legend>
          {MOTIVOS.map(m => (
            <label key={m.id} className="flex min-h-[44px] cursor-pointer items-center gap-3">
              <input type="radio" name="motivo" className="h-5 w-5 accent-[var(--accion)]" checked={motivo === m.id} onChange={() => setMotivo(m.id)} />
              <span>{m.label}</span>
            </label>
          ))}
        </fieldset>
        {frase && <p className="rounded-control bg-fondo p-3 text-tinta"><span className="font-semibold">Qué pasa después: </span>{frase}</p>}
        {falta && <p role="alert" className="font-semibold text-peligro">{!sel.length ? 'Elige al menos una hora.' : 'Elige un motivo para continuar.'}</p>}
      </div>
    </ConfirmDialog>
  )
}
