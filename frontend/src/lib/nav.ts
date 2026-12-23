/** Navegación por hash: cada pantalla, cita, cupo y ficha tiene su propia URL (#/ruta?param=valor). */
export const parseHash = () => {
  const [route, qs] = (location.hash.replace(/^#\/?/, '') || 'hoy').split('?')
  return { route, params: new URLSearchParams(qs || '') }
}
export const go = (route: string, params: Record<string, string | number | null | undefined> = {}) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString()
  location.hash = `/${route}${q ? '?' + q : ''}`
}
/** Mezcla parámetros en la URL actual sin cambiar de pantalla (null/'' los quita). Sirve para abrir/cerrar paneles. */
export const setParams = (patch: Record<string, string | number | null | undefined>, replace = false) => {
  const { route, params } = parseHash()
  Object.entries(patch).forEach(([k, v]) => (v === null || v === undefined || v === '' ? params.delete(k) : params.set(k, String(v))))
  const q = params.toString()
  const h = `#/${route}${q ? '?' + q : ''}`
  if (replace) history.replaceState(null, '', h), window.dispatchEvent(new HashChangeEvent('hashchange'))
  else location.hash = h
}
/** Abre el panel «Agendar hora» sobre la pantalla actual. Todos los datos son opcionales (pre-rellenan el paso 1 o 2). */
export const abrirAgendar = (pre: { paciente?: string; especialidad?: string; profesional?: string; box?: string; inicio?: string } = {}) =>
  setParams({ agendar: 1, ap: pre.paciente, ae: pre.especialidad, apr: pre.profesional, ab: pre.box, ai: pre.inicio })
export const cerrarAgendar = () => setParams({ agendar: null, ap: null, ae: null, apr: null, ab: null, ai: null })
/** Abre la ficha de una persona (PAC-###) o de una cita (CIT-####). */
export const abrirFicha = (codigo: string) => setParams({ ficha: codigo })
export const cerrarFicha = () => setParams({ ficha: null })
