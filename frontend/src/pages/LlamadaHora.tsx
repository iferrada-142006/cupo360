import { CircleDashed, Hourglass, PhoneCall, PhoneMissed, SearchX, ThumbsDown, ThumbsUp, UserRoundX } from 'lucide-react'
import { Button, Panel, cx } from '../components/kit'
import { GuionLlamada } from '../components/GuionLlamada'
import { estadoLabel } from '../lib/fmt'
import { Hora } from './LlamadaTipos'

export const guionOfrecer = (h: Hora) =>
  `Buenos días, llamo del Centro Médico Aurora Providencia. ¿Hablo con [nombre]? … Se liberó una hora de ${h.especialidad} para ${h.cuando}. ¿Le acomoda? … Perfecto, queda agendada.`

export function EstadoHora({ estado }: { estado: string }) {
  const [Icon, tono, txt] =
    estado === 'sin_candidatos' ? [SearchX, 'bg-est-cancelada-bg text-est-cancelada-fg', 'Nadie puede tomarla'] :
    estado === 'expirado' ? [Hourglass, 'bg-est-cancelada-bg text-est-cancelada-fg', 'Se pasó la hora'] :
    estado === 'en_oferta' ? [PhoneCall, 'bg-cupo text-cupo-fg', 'Se está ofreciendo'] : [CircleDashed, 'bg-cupo text-cupo-fg', estado === 'disponible' ? 'Hora por llenar' : estadoLabel(estado)]
  return <span className={cx('inline-flex items-center gap-1 rounded-tag px-2 py-0.5 text-sm font-semibold', tono)}><Icon className="h-4 w-4" aria-hidden />{txt}</span>
}

type Props = {
  h: Hora; puedeOperar: boolean; busy: boolean; aviso?: string | null; pasoGuia?: number
  onOfrecer: () => void; onResponder: (r: 'acepta' | 'rechaza' | 'no_contesta') => void
}
export default function LlamadaHora({ h, puedeOperar, busy, aviso, pasoGuia, onOfrecer, onResponder }: Props) {
  const aLlamar = h.oferta_pendiente?.paciente_id ?? h.persona
  const llamando = !!h.oferta_pendiente
  const sinNadie = h.estado === 'sin_candidatos' || !aLlamar
  return (
    <Panel className="space-y-5 p-4 md:p-5" aria-labelledby="ll-titulo">
      {aviso && <p role="status" className="rounded-control border border-cupo-borde/50 bg-cupo p-3 text-base font-semibold text-cupo-fg">{aviso}</p>}
      {/* 1. La hora */}
      <div>
        <EstadoHora estado={h.estado} />
        <h2 id="ll-titulo" className="mt-2 text-xl font-semibold text-tinta">{h.titulo}</h2>
        <p className="mt-1 text-base text-tinta">{h.plazo}</p>
      </div>

      {sinNadie ? (
        <div className="border-t border-linea pt-4">
          <p className="text-base font-semibold text-tinta">Nadie puede tomar esta hora</p>
          <p className="mt-1 text-base text-tinta">{h.sin_nadie || 'Nadie de la lista de espera puede tomar esta hora.'}</p>
          {h.intentos.length > 0 && <p className="mt-2 text-sm text-tinta-2">Ya se llamó a: {h.intentos.map(i => `${i.paciente_id} (${estadoLabel(i.estado).toLowerCase()})`).join(', ')}.</p>}
        </div>
      ) : (
        <>
          {/* 2. A quién llamar */}
          <div className="border-t border-linea pt-4">
            <p className="text-sm font-semibold text-tinta-2">{llamando ? 'Estás ofreciendo la hora a' : 'Llama a'}</p>
            <p className="nums text-4xl font-semibold leading-tight text-tinta" aria-label={`Persona a llamar ${aLlamar}`}>{aLlamar}</p>
            <p className="mt-1 text-sm text-tinta-2">Teléfono no disponible en la demostración</p>
            {!llamando && (puedeOperar
              ? <Button variant="primary" className="mt-3 !h-12 w-full text-base sm:w-auto" loading={busy} onClick={onOfrecer} icon={<PhoneCall className="h-5 w-5" aria-hidden />} data-paso-guia={pasoGuia === 1 ? '1' : undefined}>Ofrecer a {aLlamar}</Button>
              : <p className="mt-2 text-sm text-tinta-2">Solo la secretaria de admisión puede iniciar la oferta.</p>)}
            {h.intentos.length > 0 && <p className="mt-2 text-sm text-tinta-2">Ya se llamó a: {h.intentos.map(i => `${i.paciente_id} (${estadoLabel(i.estado).toLowerCase()})`).join(', ')}.</p>}
          </div>
          {/* 3. Por qué */}
          <p className="text-base text-tinta"><span className="font-semibold">¿Por qué esta persona? </span>{h.por_que}</p>
          {/* 4. Guion */}
          <GuionLlamada titulo="Qué decir para ofrecer la hora" texto={guionOfrecer(h)} />
          {/* Respuestas */}
          {llamando && puedeOperar && (
            <div role="group" aria-label={`Qué respondió ${aLlamar}`}>
              <p className="mb-2 text-base font-semibold text-tinta">¿Qué respondió {aLlamar}? Registra el resultado de tu llamada.</p>
              <div className="grid gap-2 sm:grid-cols-3">
                <Button variant="primary" className="!h-14 text-base" disabled={busy} onClick={() => onResponder('acepta')} icon={<ThumbsUp className="h-5 w-5" aria-hidden />}>Aceptó</Button>
                <Button className="!h-14 text-base" disabled={busy} onClick={() => onResponder('rechaza')} icon={<ThumbsDown className="h-5 w-5" aria-hidden />}>Rechazó</Button>
                <Button className="!h-14 text-base" disabled={busy} onClick={() => onResponder('no_contesta')} icon={<PhoneMissed className="h-5 w-5" aria-hidden />}>No contestó</Button>
              </div>
              <p className="mt-2 text-sm text-tinta-2">Aceptó agenda la hora y cierra su espera. Rechazó o No contestó te muestra de inmediato a la persona siguiente; quien rechazó conserva su lugar para otras horas.</p>
            </div>
          )}
          {llamando && !puedeOperar && <p className="text-sm text-tinta-2">Los resultados de la llamada los registra la secretaria de admisión.</p>}
        </>
      )}

      {/* 5. Siguientes */}
      {h.siguientes.length > 0 && (
        <div className="border-t border-linea pt-4">
          <h3 className="text-base font-semibold text-tinta">Las 3 personas siguientes</h3>
          <ol className="mt-2 space-y-2">
            {h.siguientes.map(s => (
              <li key={s.paciente_id} className="flex flex-wrap items-baseline gap-x-3 text-base text-tinta">
                <span className="nums w-20 shrink-0 font-semibold">{s.paciente_id}</span><span className="min-w-0 flex-1 text-tinta-2">{s.razon}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {/* 6. No pueden */}
      {h.no_pueden.length > 0 && (
        <details className="group border-t border-linea pt-4">
          <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 text-base font-semibold text-tinta"><UserRoundX className="h-4 w-4" aria-hidden />Quiénes no pueden tomarla ({h.no_pueden.length})</summary>
          <ul className="mt-2 space-y-1">
            {h.no_pueden.map(n => <li key={n.paciente_id} className="text-base text-tinta"><span className="nums font-semibold">{n.paciente_id}</span> <span className="text-tinta-2">{n.motivo}</span></li>)}
          </ul>
        </details>
      )}
      {/* 7. Típicas */}
      <p className="border-t border-linea pt-4 text-sm text-tinta-2">{h.tipicas.texto}{h.personas_pueden > 0 && ` Hoy ${h.personas_pueden === 1 ? 'puede tomarla 1 persona' : `pueden tomarla ${h.personas_pueden} personas`}.`}</p>
    </Panel>
  )
}
