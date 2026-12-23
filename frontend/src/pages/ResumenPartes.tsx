import { useEffect, useState } from 'react'
import { Download, FilterX, TriangleAlert } from 'lucide-react'
import { getPerfil, getSesion, pct } from '../api'
import { useApp, useDebounced, useFetch } from '../components/ui'
import { Button, DataTable, DateField, EmptyState, ErrorState, Field, LoadingBlock, Select, TextField, cx } from '../components/kit'
import { fmtLargo } from '../lib/fmt'
import { abrirFicha } from '../lib/nav'

/** Barras horizontales con el valor escrito junto a la barra (sin librerías). */
export function Barras({ filas, labelW = '12rem' }: { filas: { label: string; value: number; tono?: string; nota?: string }[]; labelW?: string }) {
  const max = Math.max(1, ...filas.map(r => r.value))
  return (
    <ul className="space-y-3">
      {filas.map(r => (
        <li key={r.label} className="text-base">
          <div className="grid items-center gap-x-3 max-sm:grid-cols-1 sm:[grid-template-columns:var(--lw)_minmax(0,1fr)]" style={{ ['--lw' as string]: `minmax(0,${labelW})` }}>
            <span className="text-tinta">{r.label}</span>
            <span className="flex items-center gap-2">
              <span aria-hidden className={cx('h-5 rounded-[4px]', r.tono || 'bg-accion')} style={{ width: `calc((100% - 3rem) * ${r.value / max})`, minWidth: r.value > 0 ? 4 : 2, opacity: r.value > 0 ? 1 : 0.35 }} />
              <span className="nums font-semibold">{r.value}</span>
            </span>
          </div>
          {r.nota && <p className="mt-0.5 text-sm text-tinta-2">{r.nota}</p>}
        </li>
      ))}
    </ul>
  )
}

export type MesTasa = { mes: string; etiqueta: string; tasa: number | null; ausencias: number; resultados: number; incompleto: boolean }

/** No-asistencias por mes: columnas CSS con valor escrito; los meses incompletos van rayados. La tabla alternativa es un desplegable. */
export function GraficoMeses({ meses, titulo }: { meses: MesTasa[]; titulo: string }) {
  const max = Math.max(0.05, ...meses.map(m => m.tasa || 0)) * 1.1
  const incompletos = meses.filter(m => m.incompleto).map(m => m.etiqueta.toLowerCase())
  return (
    <div>
      <ul aria-label={titulo} className="grid items-end gap-1.5 sm:gap-3" style={{ gridTemplateColumns: `repeat(${meses.length}, minmax(0,1fr))` }}>
        {meses.map(m => (
          <li key={m.mes} className="flex min-w-0 flex-col items-center" aria-label={`${m.etiqueta}: faltó ${m.ausencias} de ${m.resultados} personas${m.incompleto ? ' (mes incompleto)' : ''}`}>
            <span aria-hidden className="nums mb-1 text-xs font-semibold sm:text-sm">{m.tasa === null ? '—' : pct(m.tasa, 0)}</span>
            <span aria-hidden className="flex h-40 w-full items-end">
              <span className={cx('block w-full rounded-t-[4px] border border-accion', m.incompleto ? 'bg-[repeating-linear-gradient(45deg,var(--linea)_0,var(--linea)_4px,var(--accion)_4px,var(--accion)_7px)]' : 'bg-accion')}
                style={{ height: `${Math.max(2, ((m.tasa || 0) / max) * 100)}%` }} />
            </span>
            <span aria-hidden className="mt-1 text-xs sm:text-sm">{m.etiqueta.slice(0, 3)}{m.incompleto ? '*' : ''}</span>
          </li>
        ))}
      </ul>
      {incompletos.length > 0 && <p className="mt-2 text-sm text-tinta-2">* Mes incompleto ({incompletos.join(' y ')}): barra rayada. El mes no está completo en los datos, por eso su cifra pesa menos.</p>}
      <details className="mt-2">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-accion">Ver los números en tabla</summary>
        <DataTable rows={meses} rowKey={m => m.mes} caption="Personas que no asistieron por mes" card={m => (
          <div className="text-sm"><strong>{m.etiqueta}{m.incompleto ? ' (mes incompleto)' : ''}</strong><p>Faltaron {m.ausencias} de {m.resultados} personas ({m.tasa === null ? '—' : pct(m.tasa, 0)}).</p></div>)}
          columns={[
            { key: 'm', header: 'Mes', cell: m => <>{m.etiqueta}{m.incompleto && <span className="ml-2 text-xs text-tinta-2">mes incompleto</span>}</> },
            { key: 'a', header: 'No asistieron', align: 'right', cell: m => m.ausencias },
            { key: 'r', header: 'Citas con resultado', align: 'right', cell: m => m.resultados },
            { key: 't', header: 'Porcentaje', align: 'right', cell: m => (m.tasa === null ? '—' : pct(m.tasa, 1)) },
          ]} />
      </details>
    </div>
  )
}

/* ───────── Historial de ofertas ───────── */
type Oferta = { id: number; cupo_id: number; paciente_id: string; estado: string; generada_en: string; respondida_en: string | null; actor: string; especialidad: string; hora_cupo: string; respuesta_texto: string }
const PAGINA = 10
const RESPUESTAS = [['', 'Todas'], ['aceptada', 'Aceptó'], ['rechazada', 'Rechazó'], ['no_contesta', 'No contestó'], ['expirada', 'Se pasó la hora'], ['pendiente', 'Esperando respuesta']]

export function HistorialOfertas() {
  const { actorNombre, toast } = useApp()
  const [persona, setPersona] = useState('')
  const [resp, setResp] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [pagina, setPagina] = useState(0)
  const [bajando, setBajando] = useState(false)
  const p = useDebounced(persona.trim(), 300)
  const filtros = new URLSearchParams()
  if (p) filtros.set('paciente_id', p)
  if (resp) filtros.set('respuesta', resp)
  if (desde) filtros.set('desde', desde)
  if (hasta) filtros.set('hasta', hasta)
  const fq = filtros.toString()
  useEffect(() => setPagina(0), [fq])
  const { data, error, loading } = useFetch<{ total: number; items: Oferta[] }>(`/resumen/ofertas?${fq ? fq + '&' : ''}limit=${PAGINA}&offset=${pagina * PAGINA}`, [pagina])
  const hayFiltro = !!(persona || resp || desde || hasta)
  const total = data?.total ?? 0
  const paginas = Math.max(1, Math.ceil(total / PAGINA))

  const descargar = async () => {
    setBajando(true)
    try {
      const res = await fetch(`/api/resumen/ofertas.csv${fq ? '?' + fq : ''}`, { headers: { 'X-Perfil': getPerfil(), 'X-Sesion': getSesion() } })
      if (!res.ok) throw new Error('No se pudo descargar el archivo. Intenta de nuevo.')
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url; a.download = 'historial-de-ofertas.csv'; document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) { toast((e as Error).message, 'err') } finally { setBajando(false) }
  }
  const registro = (o: Oferta) => (o.actor ? actorNombre(o.actor) : '—')
  const limpiar = () => { setPersona(''); setResp(''); setDesde(''); setHasta('') }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="Persona (código)" htmlFor="of-p" className="w-40"><TextField id="of-p" value={persona} onChange={e => setPersona(e.target.value)} placeholder="PAC-022" autoComplete="off" /></Field>
        <Field label="Respuesta" htmlFor="of-r" className="w-48"><Select id="of-r" value={resp} onChange={e => setResp(e.target.value)}>{RESPUESTAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <Field label="Desde" htmlFor="of-d"><DateField id="of-d" value={desde} max={hasta || undefined} onChange={e => setDesde(e.target.value)} /></Field>
        <Field label="Hasta" htmlFor="of-h"><DateField id="of-h" value={hasta} min={desde || undefined} onChange={e => setHasta(e.target.value)} /></Field>
        {hayFiltro && <Button icon={<FilterX className="h-4 w-4" aria-hidden />} onClick={limpiar}>Quitar filtros</Button>}
        <Button className="sm:ml-auto" icon={<Download className="h-4 w-4" aria-hidden />} loading={bajando} onClick={descargar}>Descargar CSV</Button>
      </div>
      <p className="mb-2 text-sm text-tinta-2">Las fechas de los filtros son las del día en que se llamó. El archivo CSV usa los mismos filtros.</p>
      {error && <ErrorState msg={error} />}
      {!data && loading && <LoadingBlock rows={4} what="el historial de ofertas" />}
      {data && data.items.length === 0 && (
        <EmptyState title={hayFiltro ? 'Ninguna oferta coincide con estos filtros' : 'Todavía no se llamó a nadie por una hora liberada'}
          action={hayFiltro ? <Button onClick={limpiar}>Quitar filtros</Button> : undefined}>
          {hayFiltro ? 'Prueba con otras fechas o quita algún filtro.' : 'Cuando la secretaria ofrezca una hora a alguien, aquí quedará anotado a quién se llamó, cuándo y qué respondió.'}
        </EmptyState>
      )}
      {data && data.items.length > 0 && (
        <div aria-busy={loading || undefined} className={cx(loading && 'opacity-60')}>
          <DataTable rows={data.items} rowKey={o => o.id} caption="Historial de ofertas de horas liberadas"
            card={o => (
              <div className="space-y-0.5 text-sm">
                <p><strong>{o.especialidad}</strong> · {fmtLargo(o.hora_cupo)}</p>
                <p>Se llamó a <button type="button" className="font-semibold text-accion underline" onClick={() => abrirFicha(o.paciente_id)}>{o.paciente_id}</button> el {fmtLargo(o.generada_en)}</p>
                <p>Respuesta: <strong>{o.respuesta_texto}</strong>{o.respondida_en ? ` (${fmtLargo(o.respondida_en)})` : ''}</p>
                <p className="text-tinta-2">Registró: {registro(o)}</p>
              </div>)}
            columns={[
              { key: 'h', header: 'Hora ofrecida', cell: o => <><span className="font-semibold">{o.especialidad}</span><br />{fmtLargo(o.hora_cupo)}</> },
              { key: 'p', header: 'Se llamó a', cell: o => <button type="button" className="min-h-9 font-semibold text-accion underline" onClick={() => abrirFicha(o.paciente_id)}>{o.paciente_id}</button> },
              { key: 'c', header: 'Cuándo', cell: o => fmtLargo(o.generada_en) },
              { key: 'r', header: 'Respondió', cell: o => <><strong>{o.respuesta_texto}</strong>{o.respondida_en && <><br /><span className="text-tinta-2">{fmtLargo(o.respondida_en)}</span></>}</> },
              { key: 'a', header: 'Lo registró', cell: registro },
            ]} />
          <nav aria-label="Páginas del historial" className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-tinta-2" aria-live="polite">{total === 1 ? '1 oferta' : `${total} ofertas`} · página {pagina + 1} de {paginas}</span>
            <span className="flex gap-2">
              <Button disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>Anterior</Button>
              <Button disabled={pagina + 1 >= paginas} onClick={() => setPagina(pagina + 1)}>Siguiente</Button>
            </span>
          </nav>
        </div>
      )}
    </div>
  )
}

/* ───────── «¿Y si recuperáramos más?» ───────── */
export function QuePasaria() {
  const [de10, setDe10] = useState(5)
  const d = useDebounced(de10, 150)
  const { data, error } = useFetch<{ texto: string; aviso: string; supuestos: string[] }>(`/resumen/que-pasaria?de10=${d}`)
  return (
    <div>
      <div className="max-w-xl">
        <label htmlFor="de10" className="block text-base font-semibold">De cada 10 horas liberadas, recuperamos… <span className="nums text-2xl text-accion">{de10}</span></label>
        <input id="de10" type="range" min={0} max={10} step={1} value={de10} onChange={e => setDe10(+e.target.value)}
          aria-valuetext={`${de10} de cada 10 horas liberadas`} className="mt-2 block h-11 w-full cursor-pointer accent-accion" />
        <div aria-hidden className="nums flex justify-between px-1 text-sm text-tinta-2">{Array.from({ length: 11 }, (_, i) => <span key={i}>{i}</span>)}</div>
      </div>
      <div className="mt-4" aria-live="polite">
        {error && <ErrorState msg={error} />}
        {data && <p className="text-xl font-semibold">{data.texto}</p>}
        {!data && !error && <p className="text-tinta-2">Calculando…</p>}
      </div>
      <p className="mt-3 inline-flex items-center gap-2 rounded-tag bg-cupo px-2.5 py-1.5 text-sm font-semibold text-cupo-fg"><TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />Es un cálculo con supuestos, no un resultado</p>
      {data && (
        <details className="mt-2">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-accion">Ver los supuestos</summary>
          <ul className="list-disc space-y-1 pl-5 text-base">{data.supuestos.map(s => <li key={s}>{s}</li>)}</ul>
        </details>
      )}
    </div>
  )
}
