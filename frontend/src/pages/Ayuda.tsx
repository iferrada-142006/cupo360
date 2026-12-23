import { ReactNode } from 'react'
import { CalendarDays, Compass, LayoutDashboard, ListOrdered, PhoneCall, PlayCircle, Search } from 'lucide-react'
import { Button, Panel, cx } from '../components/kit'
import { useApp } from '../components/ui'
import { go, setParams } from '../lib/nav'
import { api } from '../api'

const Paso = ({ n, children }: { n: number; children: ReactNode }) => (
  <li className="flex gap-3"><span aria-hidden className="nums flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accion text-sm font-semibold text-white">{n}</span><span className="min-w-0 flex-1 pt-0.5">{children}</span></li>
)
const H2 = ({ id, children }: { id: string; children: ReactNode }) => <h2 id={id} tabIndex={-1} className="scroll-mt-20 text-xl font-semibold text-tinta">{children}</h2>
const Tecla = ({ children }: { children: ReactNode }) => <kbd className="rounded border border-borde-control bg-fondo px-1.5 py-0.5 font-mono text-sm text-tinta">{children}</kbd>

const PANTALLAS = [
  { id: 'hoy', Icon: CalendarDays, nombre: 'Hoy', quien: 'Secretaria', cuando: 'Al empezar el día y cada vez que quieras saber qué hacer.', hay: 'Arriba, «Ahora te toca»: hasta 3 tareas con su motivo y su plazo. Abajo, la agenda del día: una columna por profesional, con las horas hacia abajo. Los números de estado (Agendadas, Confirmadas…) sirven de filtro.', luego: 'Cada cita tiene un botón principal (Confirmar, Llegó, Atendida) y uno secundario (Cancelar, No asistió). Una hora libre dice «Agendar»; una hora liberada por cancelación dice «Ofrecer».' },
  { id: 'llamadas', Icon: PhoneCall, nombre: 'Llamadas', quien: 'Secretaria', cuando: 'Cuando haya algo en la lista; el número del menú te dice cuántas llamadas hay.', hay: 'A la izquierda, la cola: primero las horas por llenar y después las citas por confirmar. A la derecha, la llamada activa: a quién llamar, por qué le toca, qué decirle (con botón Copiar) y tres botones para registrar la respuesta.', luego: 'Al responder, la pantalla pasa sola a la siguiente persona. Si alguien acepta una hora, la cita queda creada y su espera se cierra.' },
  { id: 'espera', Icon: ListOrdered, nombre: 'Lista de espera', quien: 'Secretaria', cuando: 'Para saber quién espera, desde cuándo y por qué va en ese lugar.', hay: 'Todas las personas que esperan una hora, en el orden real: primero la prioridad clínica y, si es igual, quien ingresó antes. Puedes filtrar por especialidad, prioridad o estado.', luego: '«Agendar» junto a una persona abre el panel de agendar con ella ya elegida.' },
  { id: 'resumen', Icon: LayoutDashboard, nombre: 'Resumen', quien: 'Jefa del centro', cuando: 'Para revisar cómo va la semana y decidir dónde actuar.', hay: 'Una frase con lo esencial, tres cifras (horas liberadas, recuperadas y perdidas), por qué se pierden, qué cambió en los últimos meses, dónde actuar y el historial de llamadas con descarga CSV.', luego: 'Cada cifra abre su lista de casos. Al final hay una «Ficha técnica» para quien quiera auditar cómo se calcula todo.' },
]

export default function Ayuda() {
  const { puedeOperar, perfil } = useApp()
  const casoGuiado = async () => {
    const r = await api<{ items: { id: number; cita_origen_id: string }[] }>('/cupos?estado=disponible,en_oferta')
    const c = r.items.find(x => x.cita_origen_id === 'CIT-0052') || r.items[0]
    go('llamadas', c ? { cupo: c.id, guia: 1 } : {})
  }
  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <p className="text-base text-tinta-2">Cómo moverte en Cupo360, paso a paso. Cupo360 sirve para que las horas médicas que se cancelan o a las que la gente no llega no se pierdan: te dice qué hacer ahora, a quién llamar y qué decirle.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={<Compass className="h-5 w-5" aria-hidden />} onClick={() => setParams({ tour: 1 })}>Repetir el recorrido de 3 pasos</Button>
        {puedeOperar && <Button icon={<PlayCircle className="h-5 w-5" aria-hidden />} onClick={casoGuiado}>Probar un caso guiado</Button>}
      </div>
      <nav aria-label="Contenido de la ayuda" className="rounded-panel border border-linea bg-superficie p-3 text-base">
        <ul className="flex flex-wrap gap-x-5 gap-y-1">{[['mapa', 'Mapa del menú'], ['barra', 'Barra superior y demostración'], ['pasos', 'Tareas paso a paso'], ['teclado', 'Teclado'], ['colores', 'Colores y estados'], ['glosario', 'Palabras']].map(([id, t]) => <li key={id}><a className="font-semibold text-accion underline underline-offset-2" href={`#/ayuda`} onClick={e => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }); (document.getElementById(id) as HTMLElement | null)?.focus() }}>{t}</a></li>)}</ul>
      </nav>

      <section className="space-y-3" aria-labelledby="mapa">
        <H2 id="mapa">Mapa del menú: 4 pantallas</H2>
        <p className="text-base text-tinta-2">El menú de la izquierda (en el celular, la barra de abajo) muestra solo lo que usa tu perfil. Perfil actual: <strong>{perfil?.nombre.replace(/\s*\(ficticia\)/, '') || '…'}</strong>. La secretaria ve Hoy, Llamadas y Lista de espera; la jefa ve Resumen.</p>
        <div className="grid gap-3 md:grid-cols-2">
          {PANTALLAS.map(p => (
            <Panel key={p.id} className="space-y-2 p-4">
              <div className="flex items-center gap-2"><p.Icon className="h-5 w-5 text-accion" aria-hidden /><h3 className="text-lg font-semibold text-tinta">{p.nombre}</h3><span className="ml-auto rounded-tag bg-fondo px-2 py-0.5 text-sm text-tinta-2">{p.quien}</span></div>
              <p className="text-base"><strong>Cuándo:</strong> {p.cuando}</p>
              <p className="text-base"><strong>Qué hay:</strong> {p.hay}</p>
              <p className="text-base"><strong>Qué pasa después:</strong> {p.luego}</p>
              <a className="inline-flex min-h-[44px] items-center font-semibold text-accion underline underline-offset-2" href={`#/${p.id}`}>Ir a {p.nombre}</a>
            </Panel>
          ))}
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="barra">
        <H2 id="barra">Barra superior y controles de demostración</H2>
        <ul className="list-disc space-y-1.5 pl-6 text-base">
          <li><strong>Agendar hora</strong> (botón verde arriba a la derecha, en las 3 pantallas de la secretaria): abre un panel al costado, sin perder de vista la agenda.</li>
          <li><strong>Buscador</strong> <Search className="inline h-4 w-4" aria-hidden />: escribe un código de persona (PAC-022) o de cita (CIT-0052) y se abre su ficha. Atajo: <Tecla>/</Tecla>.</li>
          <li><strong>Franja «Demostración»</strong> (la barra delgada de arriba): <em>reloj</em> (la hora de la simulación; puedes avanzarla para ver cómo vencen las horas), <em>perfil</em> (cambia entre secretaria y jefa; no es un inicio de sesión) y <em>Empezar de nuevo</em> (crea una copia nueva de los datos iniciales; no borra lo que ya hiciste).</li>
          <li><strong>Cada visita trabaja con su propia copia de los datos</strong>: lo que haces no afecta a otras personas que prueben la demostración.</li>
          <li>Las direcciones de cada pantalla, cita o hora liberada son propias: puedes copiar el enlace y el botón Atrás del navegador funciona.</li>
        </ul>
      </section>

      <section className="space-y-3" aria-labelledby="pasos">
        <H2 id="pasos">Tareas paso a paso</H2>
        <div className="grid gap-3 md:grid-cols-2">
          <Panel className="p-4"><h3 className="mb-2 text-lg font-semibold">Llenar una hora liberada</h3><ol className="space-y-2 text-base">
            <Paso n={1}>Abre <a className="font-semibold text-accion underline" href="#/llamadas">Llamadas</a>: la primera hora por llenar ya está seleccionada.</Paso>
            <Paso n={2}>Lee a quién llamar y por qué le toca. Copia el guion si quieres.</Paso>
            <Paso n={3}>Pulsa «Ofrecer a PAC-…» y llama.</Paso>
            <Paso n={4}>Registra lo que dijo: <strong>Aceptó</strong> (queda agendada), <strong>Rechazó</strong> o <strong>No contestó</strong> (pasa a la siguiente persona).</Paso>
          </ol></Panel>
          <Panel className="p-4"><h3 className="mb-2 text-lg font-semibold">Confirmar las citas de hoy y mañana</h3><ol className="space-y-2 text-base">
            <Paso n={1}>En <a className="font-semibold text-accion underline" href="#/llamadas">Llamadas</a>, baja a «Citas por confirmar»; arriba están quienes más conviene llamar.</Paso>
            <Paso n={2}>Si la persona tiene varias horas, se confirman todas en una sola llamada.</Paso>
            <Paso n={3}>Registra <strong>Vendrá</strong>, <strong>No vendrá</strong> (la hora se libera y te propone a quién ofrecérsela) o <strong>No contestó</strong> (queda para reintentar).</Paso>
          </ol></Panel>
          <Panel className="p-4"><h3 className="mb-2 text-lg font-semibold">Agendar una hora</h3><ol className="space-y-2 text-base">
            <Paso n={1}>Pulsa <strong>Agendar hora</strong>, o haz clic en un hueco vacío de la agenda, o en «Agendar» junto a alguien de la lista de espera.</Paso>
            <Paso n={2}><strong>¿Quién?</strong> Escribe el código de la persona.</Paso>
            <Paso n={3}><strong>¿Qué y cuándo?</strong> Elige especialidad y una de las 3 horas propuestas (o «Ver más horas»).</Paso>
            <Paso n={4}><strong>Revisar y agendar</strong>: confirma la frase de resumen.</Paso>
          </ol></Panel>
          <Panel className="p-4"><h3 className="mb-2 text-lg font-semibold">Registrar llegada o cancelar</h3><ol className="space-y-2 text-base">
            <Paso n={1}>En <a className="font-semibold text-accion underline" href="#/hoy">Hoy</a> busca la cita en la agenda.</Paso>
            <Paso n={2}>Pulsa el botón principal: <strong>Llegó</strong> (se guarda a los 6 segundos; puedes pulsar «Deshacer») y luego <strong>Atendida</strong>.</Paso>
            <Paso n={3}>Para cancelar, elige el motivo: el sistema te dice qué pasará con la hora antes de confirmar.</Paso>
          </ol></Panel>
          <Panel className="p-4 md:col-span-2"><h3 className="mb-2 text-lg font-semibold">Revisar cómo va el centro (jefa)</h3><ol className="space-y-2 text-base">
            <Paso n={1}>Cambia el perfil a «Jefa del centro» en la franja de demostración: se abre <strong>Resumen</strong>.</Paso>
            <Paso n={2}>Lee la frase de arriba y las tres cifras; toca una cifra para ver los casos uno por uno.</Paso>
            <Paso n={3}>Revisa «Por qué se pierden» y «Dónde actuar» para decidir qué hacer; el historial de llamadas se puede descargar.</Paso>
          </ol></Panel>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="teclado">
        <H2 id="teclado">Teclado</H2>
        <ul className="list-disc space-y-1.5 pl-6 text-base">
          <li><Tecla>/</Tecla> abre el buscador. <Tecla>Escape</Tecla> cierra cualquier panel, ventana o ayuda.</li>
          <li><Tecla>Tab</Tecla> avanza y <Tecla>Mayús</Tecla>+<Tecla>Tab</Tecla> retrocede; <Tecla>Enter</Tecla> o <Tecla>Espacio</Tecla> activan el botón enfocado.</li>
          <li>En las listas (cola de llamadas, agenda) las flechas <Tecla>↑</Tecla> <Tecla>↓</Tecla> mueven la selección.</li>
          <li>Todo se puede hacer también con el dedo en el celular.</li>
        </ul>
      </section>

      <section className="space-y-2" aria-labelledby="colores">
        <H2 id="colores">Colores y estados</H2>
        <p className="text-base text-tinta-2">Cada color significa una sola cosa y siempre va con un icono y un texto, para que no dependas del color.</p>
        <ul className="grid gap-2 text-base sm:grid-cols-2">
          {[['bg-cupo text-cupo-fg border-cupo-borde', 'Ámbar', 'Hora libre o por llenar'], ['bg-peligro-fondo text-peligro border-peligro/50', 'Rojo', 'Pérdida o cancelación'], ['bg-est-atendida-bg text-est-atendida-fg border-est-atendida-fg/40', 'Verde', 'Completado'], ['bg-est-confirmada-bg text-est-confirmada-fg border-est-confirmada-fg/40', 'Azul', 'Pendiente o por confirmar']].map(([c, n, d]) => (
            <li key={n} className="flex items-center gap-3"><span className={cx('flex h-9 w-24 items-center justify-center rounded-control border text-sm font-semibold', c)}>{n}</span><span>{d}</span></li>
          ))}
        </ul>
        <p className="text-base">La marca de <strong>riesgo de inasistencia</strong> aparece cuando una persona faltó 2 o más veces en los últimos 90 días. Sirve para saber a quién confirmar primero; <strong>nunca</strong> cambia el orden de la lista de espera ni le quita una hora a nadie.</p>
      </section>

      <section className="space-y-2" aria-labelledby="glosario">
        <H2 id="glosario">Palabras que usamos</H2>
        <dl className="grid gap-x-6 gap-y-2 text-base sm:grid-cols-[auto,1fr]">
          {[['Hora por llenar', 'Una hora que quedó libre porque alguien canceló con tiempo y aún se puede ofrecer.'], ['Hora perdida', 'Una hora que nadie atendió: no asistió, canceló tarde o se pasó sin que nadie la tomara.'], ['Esperando', 'Persona en la lista de espera que aún no tiene hora.'], ['Ya tiene hora', 'Persona de la lista de espera a la que ya se le agendó.'], ['Se pasó la hora', 'La hora ya empezó y no se llenó.'], ['Personas que pueden tomarla', 'Quienes esperan esa especialidad en este centro y no tienen otra cita a esa hora.'], ['Qué esperar', 'Cuántas personas es probable que falten mañana y qué conviene hacer. Es una estimación: no decide nada sola.']].map(([t, d]) => (<div key={t} className="contents"><dt className="font-semibold">{t}</dt><dd className="text-tinta-2">{d}</dd></div>))}
        </dl>
      </section>
      <p className="text-base text-tinta-2">¿Quieres saber cómo se calcula lo que se estima? Está en la <a className="font-semibold text-accion underline underline-offset-2" href="#/ficha-tecnica">Ficha técnica</a>, pensada para quien audita.</p>
    </div>
  )
}
