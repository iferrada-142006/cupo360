import { CalendarCheck, PhoneMissed, ThumbsDown, ThumbsUp } from 'lucide-react'
import { Button, Panel, RiskBadge } from '../components/kit'
import { GuionLlamada } from '../components/GuionLlamada'
import { fmtDia } from '../lib/fmt'
import { Grupo, deCuando, hhmm, nFaltas } from './LlamadaTipos'

export const guionConfirmar = (g: Grupo) => {
  const hs = g.citas.map(c => c.cuando)
  const una = hs.length === 1
  const lista = hs.length > 2 ? hs.slice(0, -1).join(', ') + ' y ' + hs[hs.length - 1] : hs.join(' y ')
  return `Buenos días, llamo del Centro Médico Aurora Providencia. ¿Hablo con [nombre]? … ${una ? `Le recuerdo su hora ${deCuando(hs[0])}. ¿Podrá venir?` : `Le recuerdo sus horas: ${lista}. ¿Podrá venir a todas?`} … Si no puede, avíseme ahora y se la damos a otra persona que espera.`
}
export const textoIntento = (ult: { en: string; resultado: string }, ahora: string) => {
  const quien = ult.resultado === 'no_contesta' ? 'no contestó' : ult.resultado === 'vendra' ? 'dijo que vendrá' : ult.resultado.replace(/_/g, ' ')
  return `Último intento ${ult.en.slice(0, 10) === ahora.slice(0, 10) ? hhmm(ult.en) : `${fmtDia(ult.en)} ${hhmm(ult.en)}`}: ${quien}`
}

type Props = {
  g: Grupo; ahora: string; puedeOperar: boolean; busy: boolean
  onResultado: (r: 'vendra' | 'no_contesta') => void; onNoVendra: () => void
}
export default function LlamadaConfirmar({ g, ahora, puedeOperar, busy, onResultado, onNoVendra }: Props) {
  const varias = g.citas.length > 1
  return (
    <Panel className="space-y-5 p-4 md:p-5" aria-labelledby="ll-titulo">
      <div>
        <span className="inline-flex items-center gap-1 rounded-tag bg-est-confirmada-bg px-2 py-0.5 text-sm font-semibold text-est-confirmada-fg"><CalendarCheck className="h-4 w-4" aria-hidden />Cita por confirmar</span>
        <h2 id="ll-titulo" className="nums mt-2 text-4xl font-semibold leading-tight text-tinta"><span className="sr-only">Llamar a </span>{g.paciente_id}</h2>
        <p className="mt-1 text-sm text-tinta-2">Teléfono no disponible en la demostración</p>
        {g.texto_grupo && <p className="mt-2 text-base font-semibold text-tinta">{g.texto_grupo}</p>}
        {(g.marca_riesgo || g.frase_historial) && (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-base text-tinta">
            {g.marca_riesgo && <RiskBadge riesgo={{ marca: true, inasistencias: nFaltas(g.frase_historial), explicacion: g.frase_historial || 'Faltó a citas recientes.' }} />}
            {g.frase_historial && <span>{g.frase_historial}</span>}
            <span className="text-sm text-tinta-2">Solo para ti: no lo menciones en la llamada.</span>
          </p>
        )}
      </div>

      <div className="border-t border-linea pt-4">
        <h3 className="text-base font-semibold text-tinta">{varias ? `Sus ${g.citas.length} horas` : 'Su hora'}</h3>
        <ul className="mt-2 divide-y divide-linea">
          {g.citas.map(c => (
            <li key={c.cita_id} className="py-3 first:pt-0 last:pb-0">
              <p className="text-base font-semibold text-tinta">{c.cuando.charAt(0).toUpperCase() + c.cuando.slice(1)} · {c.especialidad} · box {c.box}</p>
              <p className="mt-1 text-base text-tinta">{c.motivo}</p>
              <p className="mt-1 text-base text-tinta"><span className="font-semibold">Plazo útil: </span>{c.limite_texto}</p>
              {c.ultimo_intento && <p className="mt-1 text-sm font-semibold text-est-agendada-fg"><PhoneMissed className="mr-1 inline h-4 w-4" aria-hidden />{textoIntento(c.ultimo_intento, ahora)}{c.intentos > 1 ? ` (${c.intentos} intentos)` : ''}</p>}
            </li>
          ))}
        </ul>
      </div>

      <GuionLlamada titulo="Qué decir para confirmar" texto={guionConfirmar(g)} />

      {puedeOperar ? (
        <div role="group" aria-label={`Qué respondió ${g.paciente_id}`}>
          <p className="mb-2 text-base font-semibold text-tinta">¿Qué respondió {g.paciente_id}? Registra el resultado de tu llamada{varias ? ' (vale para todas sus horas)' : ''}.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <Button variant="primary" className="!h-14 text-base" disabled={busy} onClick={() => onResultado('vendra')} icon={<ThumbsUp className="h-5 w-5" aria-hidden />}>Vendrá</Button>
            <Button variant="danger-outline" className="!h-14 text-base" disabled={busy} onClick={onNoVendra} icon={<ThumbsDown className="h-5 w-5" aria-hidden />}>No vendrá</Button>
            <Button className="!h-14 text-base" disabled={busy} onClick={() => onResultado('no_contesta')} icon={<PhoneMissed className="h-5 w-5" aria-hidden />}>No contestó</Button>
          </div>
          <p className="mt-2 text-sm text-tinta-2">Vendrá confirma {varias ? 'todas sus horas' : 'la hora'}. No vendrá cancela y libera la hora para ofrecerla. No contestó anota el intento y la persona sigue en la cola.</p>
        </div>
      ) : <p className="text-sm text-tinta-2">Los resultados de la llamada los registra la secretaria de admisión.</p>}
    </Panel>
  )
}
