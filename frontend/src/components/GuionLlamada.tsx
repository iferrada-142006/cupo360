import { Check, Copy, ShieldCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from './kit'

/** Copia al portapapeles con respaldo para navegadores sin permiso (execCommand). */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(texto); return true }
  } catch { /* cae al respaldo */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = texto; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'
    document.body.appendChild(ta); ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch { return false }
}

export const REGLAS_LLAMADA = [
  'Verifica la identidad antes de mencionar la especialidad.',
  'Si contesta otra persona o un buzón, no menciones especialidad ni motivo.',
  'Nunca menciones la marca de riesgo ni reproches inasistencias.',
]

export function GuionLlamada({ titulo, texto }: { titulo: string; texto: string }) {
  const [estado, setEstado] = useState<'' | 'ok' | 'fallo'>('')
  const t = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => () => clearTimeout(t.current), [])
  const copiar = async () => {
    const ok = await copiarTexto(texto)
    setEstado(ok ? 'ok' : 'fallo')
    clearTimeout(t.current); t.current = setTimeout(() => setEstado(''), 2500)
  }
  const partes = texto.split(' … ')
  return (
    <section aria-label={titulo}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-tinta">{titulo}</h3>
        <div className="flex items-center gap-2">
          <span role="status" className="text-sm font-semibold text-accion">{estado === 'ok' ? 'Copiado' : estado === 'fallo' ? 'No se pudo copiar: selecciona el texto' : ''}</span>
          <Button size="sm" variant="secondary" onClick={copiar} icon={estado === 'ok' ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}>Copiar guion</Button>
        </div>
      </div>
      <div className="rounded-control border border-linea bg-fondo p-3 text-base leading-relaxed text-tinta">
        {partes.map((p, i) => <p key={i} className={i ? 'mt-2' : ''}>{i ? '… ' : ''}{p}</p>)}
      </div>
      <ul className="mt-2 space-y-1 text-sm text-tinta-2" aria-label="Reglas de la llamada">
        {REGLAS_LLAMADA.map(r => <li key={r} className="flex items-start gap-1.5"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{r}</li>)}
      </ul>
    </section>
  )
}
