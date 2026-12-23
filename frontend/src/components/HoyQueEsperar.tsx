import { ChevronDown, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import { cx } from './kit'
import { useFetch } from './ui'

/** Una frase de decisión para el día mostrado y, si se pide, las 3 líneas de cómo se sabe. */
export default function HoyQueEsperar({ fecha }: { fecha: string }) {
  const { data } = useFetch<{ frase: string; como_lo_sabemos: string[] }>(fecha ? `/que-esperar/dia?fecha=${fecha}` : null)
  const [abierto, setAbierto] = useState(false)
  if (!data) return null
  return (
    <div className="mb-4 rounded-panel border border-linea bg-superficie px-4 py-3">
      <p className="flex items-start gap-2 text-base text-tinta"><TrendingUp className="mt-0.5 h-5 w-5 shrink-0 text-tinta-2" aria-hidden /><span>{data.frase}</span></p>
      <button type="button" aria-expanded={abierto} aria-controls="como-lo-sabemos" onClick={() => setAbierto(a => !a)}
        className="ml-7 mt-1 inline-flex h-11 items-center gap-1 rounded-control px-1 text-sm font-semibold text-accion underline underline-offset-2 hover:bg-linea/60">
        ¿Cómo lo sabemos?<ChevronDown className={cx('h-4 w-4 transition-transform', abierto && 'rotate-180')} aria-hidden />
      </button>
      {abierto && <ul id="como-lo-sabemos" className="ml-7 list-disc space-y-1 pl-5 text-sm text-tinta-2">{data.como_lo_sabemos.map(l => <li key={l}>{l}</li>)}</ul>}
    </div>
  )
}
