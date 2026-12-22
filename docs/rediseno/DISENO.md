# Rediseño visual de Cupo360

Solo cambió el frontend (`frontend/`). No se tocó el backend, la API, los datos ni las reglas R1–R7. Las 82 pruebas de backend pasan igual que en la línea base.

## Idea central: el cupo es un objeto visible
Un cupo tiene una forma propia (`SlotBlock`) que se reconoce en toda la aplicación y es el único gesto visual fuerte:

| Momento | Aspecto |
|---|---|
| Liberado | Bloque ámbar claro, borde discontinuo |
| Con oferta pendiente | Borde continuo, relleno parcial |
| Recuperado | Bloque sólido petróleo |
| Expirado o sin candidatos | Gris, borde discontinuo tenue |

Aparece en la línea de tiempo de la agenda, la lista de cupos, el detalle, el historial, el panel y el isotipo. El ámbar solo se usa para cupos. Al aceptar una oferta, el bloque hace una animación breve de «llenado».

## Tokens
Definidos como variables CSS en `src/index.css` y conectados a Tailwind en `tailwind.config.js` (`fondo`, `superficie`, `linea`, `borde-control`, `tinta`, `tinta-2`, `petroleo`, `accion`, `peligro`, `cupo`, colores de estado y violeta solo para la etiqueta «Exploratorio»). No quedan colores sueltos en los componentes (salvo los SVG de gráficos, que usan los mismos hex de los tokens).

Tipografía: Atkinson Hyperlegible Next (variable), alojada con `@fontsource-variable` y precargada. Cifras tabulares. Escala 12, 14, 16, 20, 28 y 40 px. Pesos 400 y 600.

## Componentes (`src/components/`)
- `kit.tsx`: Button, IconButton, Field, Select, DateField, TextField, SearchField, SegmentedControl, FilterChip, StatusBadge, RiskBadge, LabTag, SlotBlock, Tooltip, InfoTip, EmptyState, Skeleton/LoadingBlock, ErrorState, PageHeader, Panel, Stat, Tabs, DataTable, ToastView, Isotipo.
- `overlays.tsx`: ConfirmDialog y SidePanel (Radix Dialog; atrapan el foco).
- `shellMenus.tsx`: menú de perfil, diálogo del reloj y menú deslizante móvil (carga diferida).
- `ui.tsx`: contexto, `useFetch`, `useAction` (evita doble envío y no da por exitosa una acción antes de la respuesta del servidor), `useDevolverFoco`.
- `lib/fmt.ts`: fechas «mié 16 dic, 14:00», etiquetas de estado y eventos. Los valores internos no cambian; solo se traducen al mostrarlos.

Dependencias nuevas: `lucide-react`, `@fontsource-variable/atkinson-hyperlegible-next`, `@radix-ui/react-dialog`, `react-dropdown-menu` y `react-tooltip`. El `Select` es un `<select>` nativo con estilo común (mejor comportamiento táctil y de lectores de pantalla que uno propio).

## Decisiones por pantalla
- **Agenda:** línea de tiempo por defecto (una fila por profesional y box, ancho proporcional a la duración, línea «ahora», cabecera y columna fija, navegación con flechas). También «Por profesional» y «Tabla», con las citas terminadas plegadas (con contador) cuando se mira el día de la simulación. Los contadores de estado filtran. Detalle en panel lateral. En móvil, lista por hora con botones de 44 px.
- **Cancelar:** diálogo que explica la regla en lenguaje simple y muestra el resultado que calcula el servidor; tras cancelar, aviso con «Ofrecer cupo» o la explicación de por qué no se ofrece.
- **Recuperación de cupos:** lista con pestañas y detalle con «Ofrecer ahora a» (persona, prioridad, espera desde, por qué va primero), tres respuestas, «Después siguen», excluidos con su motivo, ofertas en línea de tiempo y registro permanente. Tras un rechazo la siguiente persona sube con una transición breve. Tras aceptar, enlace al siguiente cupo pendiente.
- **Lista de espera:** agrupada por centro y especialidad con encabezado fijo; ventana de filas (virtualizada) sin cambiar la API, probada con 5.000 filas simuladas.
- **Recordatorios, Historial, Panel y Lab:** ver las secciones 7.5 a 7.8 del prompt; el panel se ordena por las preguntas de la jefa y abre al cambiar al perfil «Jefa del centro» (nunca redirige si se entra por una URL).

## Lo que no se hizo o se decidió distinto
- La fecha de los campos `type="date"` la formatea el navegador según su idioma; en un Chrome en español aparece como día/mes/año.
- `frontend/dist` (lo que sirve la demo en producción) **no** se reconstruyó: no se desplegó nada.
- Los selectores de las pruebas de interfaz no cambian porque el repositorio no tenía pruebas de interfaz.

## Guion de demostración de 2 minutos
1. Abrir la **Agenda** (16 dic, línea de tiempo): mostrar la línea «ahora» y a PAC-052 con «Riesgo de inasistencia».
2. Cambiar al **jue 17 dic**, tocar la cita de PAC-200 (CIT-0068) y **Cancelar**: leer el mensaje de la regla y confirmar.
3. En el aviso, **Ofrecer cupo**. Mostrar el cupo (bloque discontinuo) y a **PAC-022** como primero, con el motivo.
4. **Ofrecer cupo a PAC-022** y registrar **Rechazó**: sube PAC-014 y la oferta anterior queda en la línea de tiempo.
5. Registrar que **Aceptó**: el bloque se vuelve sólido; abrir «Ver reemplazo en la agenda» y «Ver la original cancelada».
6. Abrir el **Panel de gestión** (o cambiar al perfil «Jefa del centro»): 1 cupo liberado, 1 recuperado, 100 %.
