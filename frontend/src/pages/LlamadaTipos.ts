/** Tipos y utilidades de la pantalla Llamadas (datos ya redactados por el servidor). */
export type Hora = {
  cupo_id: number; cita_origen_id: string; estado: string; especialidad: string; titulo: string; cuando: string; plazo: string
  inicio: string; box: string; persona: string | null; oferta_pendiente: { id: number; paciente_id: string } | null
  por_que: string; personas_pueden: number; siguientes: { paciente_id: string; razon: string }[]
  no_pueden: { paciente_id: string; motivo: string }[]; intentos: { paciente_id: string; estado: string }[]
  tipicas: { texto: string; suficiente: boolean }; sin_nadie?: string
}
export type CitaLlamar = {
  cita_id: string; inicio: string; cuando: string; especialidad: string; box: string; estado: string; marca_riesgo: boolean
  motivo: string; limite_texto: string; limite_util: string; ultimo_intento: { en: string; resultado: string } | null; intentos: number
}
export type Grupo = { paciente_id: string; marca_riesgo: boolean; texto_grupo: string | null; frase_historial: string | null; citas: CitaLlamar[]; proxima: string }
export type LlamadasData = {
  ahora: string; contador: number; horas_por_llenar: Hora[]; por_confirmar: Grupo[]
  por_confirmar_total_citas: number; por_confirmar_mas_dias: number; telefono: string
}
export type RespOferta = { oferta_id: number; estado_oferta: string; siguiente_oferta_id?: number | null; siguiente_paciente?: string | null; estado_cupo: string; cita_nueva_id?: string; cita_original_id?: string }
export type RespConfirmacion = { paciente_id: string; resultado: string; citas: { cita_id: string; estado?: string; libera_cupo?: boolean; cupo_id?: number }[]; cupos_liberados: number[]; ofrecer_ahora: { cupo_id: number; paciente_id: string } | null }

export const MOTIVOS: { id: string; label: string }[] = [
  { id: 'enfermedad', label: 'Está enfermo o enferma' }, { id: 'trabajo_estudio', label: 'Trabajo o estudio' }, { id: 'transporte', label: 'No tiene cómo llegar' },
  { id: 'ya_se_atendio', label: 'Ya se atendió' }, { id: 'error_agenda', label: 'Error de la agenda' }, { id: 'otro', label: 'Otro motivo' }, { id: 'no_lo_dijo', label: 'No lo dijo' },
]
export const claveHora = (h: Hora) => `c:${h.cupo_id}`
export const claveGrupo = (g: Grupo) => `p:${g.paciente_id}`
/** «mañana a las 09:00» → «de mañana a las 09:00»; «el viernes 18 a las 10:00» → «del viernes 18 a las 10:00». */
export const deCuando = (c: string) => (c.startsWith('el ') ? `del ${c.slice(3)}` : `de ${c}`)
/** Número de inasistencias dentro de «Faltó a 2 de sus últimas 3 citas.» */
export const nFaltas = (frase: string | null) => { const m = frase?.match(/(\d+)/); return m ? Number(m[1]) : 0 }
export const hhmm = (iso: string) => iso.slice(11, 16)
