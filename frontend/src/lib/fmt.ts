// Formato y etiquetas de visualización. Los valores internos (llego, no_asistio) no cambian: solo se traducen al mostrarlos.
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

const parts = (iso: string) => ({ y: +iso.slice(0, 4), m: +iso.slice(5, 7), d: +iso.slice(8, 10), hh: iso.slice(11, 16) })
const dow = (iso: string) => { const p = parts(iso); return DIAS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()] }

/** «mié 16 dic» */
export const fmtDia = (iso: string) => { const p = parts(iso); return `${dow(iso)} ${p.d} ${MESES[p.m - 1]}` }
/** «mié 16 dic, 14:00» */
export const fmtLargo = (iso: string) => `${fmtDia(iso)}, ${iso.slice(11, 16)}`
/** «16-12-2026» (para tablas) */
export const fmtFecha = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`
/** «28 nov» */
export const fmtDiaMes = (iso: string) => { const p = parts(iso); return `${p.d} ${MESES[p.m - 1]}` }
/** Fecha y hora para tablas: «16-12-2026 14:00» */
export const fmtFechaHora = (iso: string) => `${fmtFecha(iso)} ${iso.slice(11, 16)}`
/** «mié 16 dic» a partir de 'YYYY-MM-DD' */
export const fmtDiaCorto = fmtDia
/** Minutos a texto: «45 min», «2 h 30 min», «1 d 4 h» */
export const fmtDur = (m: number) => (m >= 1440 ? `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h` : m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`)
export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`
export const minutosEntre = (aIso: string, bIso: string) => Math.round((Date.parse(bIso.replace(' ', 'T') + 'Z') - Date.parse(aIso.replace(' ', 'T') + 'Z')) / 60000)

export const ESTADO_LABEL: Record<string, string> = {
  agendada: 'Agendada', confirmada: 'Confirmada', llego: 'Llegó', atendida: 'Atendida', no_asistio: 'No asistió', cancelada: 'Cancelada',
  disponible: 'Liberado', en_oferta: 'Con oferta', recuperado: 'Recuperado', sin_candidatos: 'Sin candidatos', expirado: 'Expirado',
  pendiente: 'Pendiente', aceptada: 'Aceptada', rechazada: 'Rechazada', no_contesta: 'No contestó', expirada: 'Expirada', invalidada: 'Invalidada',
  vigente: 'Vigente', asignada: 'Asignada',
}
export const estadoLabel = (s: string) => ESTADO_LABEL[s] || s.replace(/_/g, ' ')
export const RESPUESTA_LABEL: Record<string, string> = { acepta: 'Aceptó', rechaza: 'Rechazó', no_contesta: 'No contestó' }

const EVENTO_LABEL: Record<string, string> = {
  cupo_liberado: 'Cupo liberado', oferta_generada: 'Oferta generada', oferta_rechaza: 'Oferta rechazada', oferta_acepta: 'Oferta aceptada', aceptacion_invalidada: 'Aceptación no aplicada', oferta_aceptada: 'Oferta aceptada', oferta_rechazada: 'Oferta rechazada',
  oferta_no_contesta: 'Sin respuesta a la oferta', oferta_expirada: 'Oferta expirada', oferta_invalidada: 'Oferta invalidada',
  cupo_recuperado: 'Cupo recuperado', cupo_expirado: 'Cupo expirado', sin_candidatos: 'Sin candidatos disponibles',
}
export const eventoLabel = (t: string) => EVENTO_LABEL[t] || (t.charAt(0).toUpperCase() + t.slice(1)).replace(/_/g, ' ')

/** Quita el sufijo « (ficticia)» al mostrar el rol de un perfil. */
export const perfilCorto = (n: string) => n.replace(/\s*\(ficticia\)\s*$/i, '')
