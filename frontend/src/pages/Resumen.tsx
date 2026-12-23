import { ReactNode, useId, useState } from 'react'
import { ArrowRight, CircleCheck, CircleDashed, ChevronDown, FileText, UserX } from 'lucide-react'
import { pct } from '../api'
import { useApp, useFetch } from '../components/ui'
import { Button, ErrorState, LoadingBlock, Panel, SegmentedControl, cx } from '../components/kit'
import { fmtDiaMes, fmtLargo, plural } from '../lib/fmt'
import { abrirFicha, go, setParams } from '../lib/nav'
import { Barras, GraficoMeses, HistorialOfertas, MesTasa, QuePasaria } from './ResumenPartes'

type Caso = { tipo: string; cupo_id?: number; cita_id: string; especialidad: string; inicio: string; detalle: string }
type Cifra = { n: number; casos: Caso[]; texto?: string | null; nota?: string | null }
type Datos = {
  periodo: { etiqueta: string; desde: string | null; hasta: string | null; alcance: string }
  frase: string
  cifras: { liberadas: Cifra; recuperadas: Cifra; perdidas: Cifra; por_ofrecer: Cifra }
  causas: { inasistencias: number; cancelaciones_tardias: number; vencidas_sin_respuesta: number; sin_nadie: number; motivos_cancelacion: { etiqueta: string; n: number }[] }
  cambio: { por_mes: MesTasa[]; frase: string; antes: { ausencias: number; resultados: number }; ahora: { ausencias: number; resultados: number } }
  donde_actuar: { especialidad: string; especialidad_codigo: string; sin_recuperar: number; esperando: number; texto: string }[]
  pocos_casos: boolean
}
type Alcance = 'semana' | 'hoy' | 'todo'
const TIPO: Record<string, string> = { liberada: 'Liberada', recuperada: 'Recuperada', perdida: 'Perdida', por_ofrecer: 'Por ofrecer' }

function Seccion({ id, titulo, ayuda, children }: { id: string; titulo: string; ayuda?: string; children: ReactNode }) {
  return (
    <Panel className="p-4 sm:p-5" aria-labelledby={id}>
      <h2 id={id} className="text-xl font-semibold">{titulo}</h2>
      {ayuda && <p className="mt-1 max-w-3xl text-base text-tinta-2">{ayuda}</p>}
      <div className="mt-4">{children}</div>
    </Panel>
  )
}

function Cifras({ d }: { d: Datos }) {
  const { puedeOperar } = useApp()
  const [abierta, setAbierta] = useState<string | null>(null)
  const pid = useId()
  const c = d.cifras
  const lib = c.liberadas.n
  const recSub = c.recuperadas.texto && c.recuperadas.texto !== '—' ? c.recuperadas.texto : null
  const items = [
    { k: 'liberadas', titulo: 'Horas liberadas', n: c.liberadas.n, sub: c.liberadas.nota || null, porque: 'Citas canceladas con tiempo para ofrecer la hora a otra persona.', tono: 'border-cupo-borde/60 bg-cupo text-cupo-fg', Icon: CircleDashed },
    { k: 'recuperadas', titulo: 'Horas recuperadas', n: c.recuperadas.n, sub: recSub ? `${recSub} de las liberadas${!d.pocos_casos && lib > 0 ? ` (${pct(c.recuperadas.n / lib, 0)})` : ''}` : null, porque: 'Horas liberadas que alguien de la lista de espera aceptó.', tono: 'border-est-llego-fg/30 bg-est-llego-bg text-est-llego-fg', Icon: CircleCheck },
    { k: 'perdidas', titulo: 'Horas perdidas', n: c.perdidas.n, sub: null, porque: 'Personas que no llegaron o cancelaron sin tiempo para ofrecer su hora.', tono: 'border-est-cancelada-fg/30 bg-est-cancelada-bg text-est-cancelada-fg', Icon: UserX },
  ] as const
  const sel = abierta ? items.find(i => i.k === abierta) : null
  const casos = abierta ? c[abierta as keyof Datos['cifras']].casos : []
  const abrirCaso = (x: Caso) => (x.cupo_id && puedeOperar ? go('llamadas', { cupo: x.cupo_id }) : abrirFicha(x.cita_id))
  return (
    <div>
      <ul className="grid gap-3 md:grid-cols-3">
        {items.map(i => {
          const on = abierta === i.k
          return (
            <li key={i.k}>
              <button type="button" aria-expanded={on} aria-controls={pid} onClick={() => setAbierta(on ? null : i.k)}
                className={cx('flex h-full w-full flex-col rounded-panel border p-4 text-left transition-shadow hover:shadow-flota', i.tono, on && 'ring-2 ring-accion')}>
                <span className="flex items-center gap-2 text-base font-semibold"><i.Icon className="h-5 w-5 shrink-0" aria-hidden />{i.titulo}</span>
                <span className="nums mt-1 text-5xl font-semibold text-tinta">{i.n}</span>
                {i.sub && <span className="mt-1 text-base font-semibold text-tinta">{i.sub}</span>}
                <span className="mt-1 text-sm text-tinta">{i.porque}</span>
                <span className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-accion">{on ? 'Ocultar los casos' : i.n > 0 ? 'Ver los casos' : 'Ver detalle'}<ChevronDown className={cx('h-4 w-4 transition-transform', on && 'rotate-180')} aria-hidden /></span>
              </button>
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-base">
        <strong className="nums">{c.por_ofrecer.n}</strong> {c.por_ofrecer.n === 1 ? 'hora liberada sigue' : 'horas liberadas siguen'} por ofrecer.
        {c.por_ofrecer.n > 0 && <> <button type="button" className="font-semibold text-accion underline" onClick={() => setAbierta(abierta === 'por_ofrecer' ? null : 'por_ofrecer')} aria-expanded={abierta === 'por_ofrecer'} aria-controls={pid}>{abierta === 'por_ofrecer' ? 'Ocultar' : 'Ver cuáles'}</button></>}
      </p>
      <div id={pid} className="mt-3" role="region" aria-label="Lista de casos" hidden={!abierta}>
        {abierta && (
          <div className="rounded-panel border border-linea bg-fondo p-3">
            <h3 className="mb-2 text-base font-semibold">{sel ? sel.titulo : 'Horas por ofrecer'}: {plural(casos.length, 'caso', 'casos')}</h3>
            {casos.length === 0 ? (
              <p className="text-base text-tinta-2">{abierta === 'liberadas' ? 'No se liberó ninguna hora en este período.' : abierta === 'recuperadas' ? 'Todavía no se recuperó ninguna hora en este período.' : abierta === 'perdidas' ? 'No hay horas perdidas en este período.' : 'No hay horas por ofrecer.'}</p>
            ) : (
              <ul className="divide-y divide-linea">
                {casos.map(x => (
                  <li key={`${x.tipo}-${x.cita_id}`}>
                    <button type="button" onClick={() => abrirCaso(x)} className="flex min-h-11 w-full flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-control px-2 py-2 text-left text-base hover:bg-superficie">
                      <span className="rounded-tag bg-linea px-1.5 text-sm font-semibold">{TIPO[x.tipo] || x.tipo}</span>
                      <span className="font-semibold">{x.especialidad}</span>
                      <span>{fmtLargo(x.inicio)}</span>
                      <span className="text-tinta-2">{x.detalle}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {casos.some(x => x.cupo_id) && !puedeOperar && <p className="mt-2 text-sm text-tinta-2">Con el perfil de jefa se abre la ficha de la cita; la secretaria puede ir directo a llamar.</p>}
          </div>
        )}
      </div>
    </div>
  )
}

function Causas({ d }: { d: Datos }) {
  const k = d.causas
  const filas = [
    { label: 'Personas que no llegaron', value: k.inasistencias, tono: 'bg-est-noasistio-fg', nota: 'No se presentaron a su hora y no avisaron a tiempo.' },
    { label: 'Cancelaciones tardías', value: k.cancelaciones_tardias, tono: 'bg-est-cancelada-fg', nota: 'Cancelaron con menos de 1 hora de anticipación: no alcanza para ofrecer la hora.' },
    { label: 'Horas vencidas sin respuesta', value: k.vencidas_sin_respuesta, tono: 'bg-cupo-borde', nota: 'Se ofreció la hora, pero nadie contestó antes de que pasara.' },
    { label: 'Horas sin nadie que pudiera tomarlas', value: k.sin_nadie, tono: 'bg-tinta-2', nota: 'No había en la lista de espera nadie que cumpliera las condiciones.' },
  ]
  const total = filas.reduce((a, f) => a + f.value, 0)
  const mot = k.motivos_cancelacion
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        {total === 0 ? <p className="text-base text-tinta-2">No hay horas perdidas en este período, así que no hay causas que mostrar.</p> : <Barras filas={filas} labelW="14rem" />}
      </div>
      <div>
        <h3 className="mb-2 text-base font-semibold">Motivos de las cancelaciones registradas</h3>
        {mot.length === 0 ? <p className="text-base text-tinta-2">No hubo cancelaciones en este período.</p> : <Barras filas={mot.map(m => ({ label: m.etiqueta, value: m.n, tono: 'bg-est-cancelada-fg' }))} labelW="14rem" />}
      </div>
    </div>
  )
}

function Cambio({ d }: { d: Datos }) {
  const [como, setComo] = useState(false)
  const id = useId()
  const c = d.cambio
  return (
    <div>
      <p className="mb-4 max-w-3xl text-xl font-semibold">{c.frase}</p>
      <GraficoMeses meses={c.por_mes} titulo="Porcentaje de personas que no asistieron, por mes" />
      <div className="mt-3">
        <button type="button" aria-expanded={como} aria-controls={id} onClick={() => setComo(!como)} className="inline-flex min-h-11 items-center gap-1 text-base font-semibold text-accion underline">
          ¿Cómo lo sabemos?<ChevronDown className={cx('h-4 w-4 transition-transform', como && 'rotate-180')} aria-hidden />
        </button>
        <div id={id} hidden={!como} className="mt-1 max-w-3xl">
          <ul className="list-disc space-y-1.5 pl-5 text-base">
            <li>Contamos las citas con resultado de asistencia (asistió o no asistió): {c.antes.ausencias} de {c.antes.resultados} faltaron entre junio y agosto, y {c.ahora.ausencias} de {c.ahora.resultados} entre octubre y diciembre.</li>
            <li>Comparamos del 1 de junio al 31 de agosto con desde el 1 de octubre. Esos periodos los elegimos después de ver los datos, por eso la comparación es una señal fuerte, no una prueba definitiva.</li>
            <li>No sabemos por qué aumentaron las faltas: esto muestra que cambió, no explica la causa.</li>
          </ul>
        </div>
      </div>
    </div>
  )
}

function Actuar({ d }: { d: Datos }) {
  if (d.donde_actuar.length === 0) return <p className="text-base text-tinta-2">Ninguna especialidad tiene horas sin recuperar con personas esperando. No hay nada que decidir aquí por ahora.</p>
  return (
    <ul className="divide-y divide-linea">
      {d.donde_actuar.map(a => (
        <li key={a.especialidad_codigo} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <p className="min-w-0 flex-1 basis-64 text-base">{a.texto}</p>
          <Button icon={<ArrowRight className="h-4 w-4" aria-hidden />} onClick={() => go('espera', { especialidad: a.especialidad_codigo })} aria-label={`Ver lista de espera de ${a.especialidad}`}>Ver lista de espera</Button>
        </li>
      ))}
    </ul>
  )
}

export default function Resumen({ params }: { params: URLSearchParams }) {
  const a = params.get('alcance')
  const alcance: Alcance = a === 'hoy' || a === 'todo' ? a : 'semana'
  const { refresh } = useApp()
  const { data, error, loading } = useFetch<Datos>(`/resumen?alcance=${alcance}`)
  const rango = alcance !== 'todo' && data?.periodo.desde && data.periodo.hasta ? (data.periodo.desde === data.periodo.hasta ? fmtDiaMes(data.periodo.desde) : `${fmtDiaMes(data.periodo.desde)} al ${fmtDiaMes(data.periodo.hasta)}`) : null
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl<Alcance> label="Período del resumen" value={alcance} onChange={v => setParams({ alcance: v }, true)}
          options={[{ id: 'semana', label: 'Esta semana' }, { id: 'hoy', label: 'Hoy' }, { id: 'todo', label: 'Todo' }]} />
        {data && <span className="text-base text-tinta-2">{data.periodo.etiqueta}{rango ? ` · ${rango}` : ''}</span>}
      </div>
      {error && <Panel><ErrorState msg={error} onRetry={refresh} /></Panel>}
      {!data && loading && <Panel><LoadingBlock rows={6} what="el resumen" /></Panel>}
      {data && (
        <div aria-busy={loading || undefined} className="space-y-4">
          <Panel className="p-5 sm:p-6" aria-labelledby="r-frase">
            <h2 id="r-frase" className="sr-only">Lo que pasó</h2>
            <p className="max-w-4xl text-2xl font-semibold leading-snug sm:text-3xl">{data.frase.replace(/\s+\./g, '.')}</p>
          </Panel>
          <Seccion id="r-cifras" titulo="Las tres cifras" ayuda="Toca una cifra para ver los casos que la forman.">
            <Cifras d={data} />
          </Seccion>
          <Seccion id="r-causas" titulo="Por qué se pierden" ayuda="Las horas se pierden por estos motivos en el período elegido.">
            <Causas d={data} />
          </Seccion>
          <Seccion id="r-cambio" titulo="Qué cambió" ayuda="Porcentaje de personas con cita que no asistieron, mes a mes.">
            <Cambio d={data} />
          </Seccion>
          <Seccion id="r-actuar" titulo="Dónde actuar" ayuda="Especialidades con horas sin recuperar y personas esperando una hora.">
            <Actuar d={data} />
          </Seccion>
          <Seccion id="r-ofertas" titulo="Historial de ofertas" ayuda="A quién se llamó por cada hora liberada, cuándo, qué respondió y quién lo anotó.">
            <HistorialOfertas />
          </Seccion>
          <Seccion id="r-que-si" titulo="¿Y si recuperáramos más?">
            <QuePasaria />
          </Seccion>
          <Panel className="flex flex-wrap items-center gap-3 p-4">
            <FileText className="h-5 w-5 shrink-0 text-tinta-2" aria-hidden />
            <p className="min-w-0 flex-1 basis-64 text-base"><a href="#/ficha-tecnica" className="font-semibold text-accion underline">Ficha técnica</a>: para quien audita o evalúa el método. Explica cómo se calcula cada número y qué datos se usaron.</p>
          </Panel>
        </div>
      )}
    </div>
  )
}
