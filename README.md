# Cupo360 — Plataforma de gestión e inteligencia ambulatoria

> **ENTORNO DE DEMOSTRACIÓN · DATOS 100 % FICTICIOS.** Solución al Problema 1 «No-show: cupos que no se pierden» (AI Build Day). No es un producto oficial de ninguna institución ni usa su identidad visual.

## Demo desplegada
**https://cupo360.ferzamedia.com** — verificada el 22-12-2026 (HTTPS, `/api/health` responde `ok`). Entorno de demostración con datos ficticios, **sin login real y con estado compartido**: cualquier visitante puede operar la agenda y avanzar el reloj, por lo que el estado puede diferir del inicial descrito en §25 (ver cómo restaurarlo allí).

## 1. Qué es
Aplicación full-stack (FastAPI + SQLite + React) con dos módulos:

- **Cupo360 (núcleo obligatorio):** agenda ambulatoria, recuperación de cupos, lista de espera, historial de ofertas, recordatorios priorizados y panel de gestión.
- **Cupo360 Lab (complementario e independiente):** análisis histórico, estimación bayesiana exploratoria, simulador de impacto y ficha metodológica. No altera prioridades clínicas, elegibilidad ni el orden de asignación; el núcleo funciona sin él.

## 2. Problema que resuelve
Un centro pierde cerca de 1 de cada 5 horas de consulta por cancelaciones e inasistencias mientras la espera de especialistas supera 6 semanas, y la recuperación de cupos es manual y sin trazabilidad. Cupo360 identifica cupos liberados, determina a quién ofrecerlos con una regla clínica explicable, registra respuestas y deja trazabilidad completa.

## 3. Usuarios y flujo
- **Secretaria de admisión:** consulta la agenda → cambia estados (R1) → al cancelar con ≥ 60 min se libera un cupo (R2) → inicia la recuperación → el sistema ofrece al primer candidato elegible (R3, R4) → registra *Aceptó / Rechazó / No contestó* (R5) → la cita de reemplazo aparece en la agenda.
- **Jefa del centro:** panel de indicadores (solo lectura) y Cupo360 Lab.
- El selector de perfil es **simulado, no es autenticación**; el perfil «Jefa» es de solo lectura y la API responde 403 a sus mutaciones.

## 4. Arquitectura
Monolito modular. El frontend compilado se sirve desde FastAPI en el mismo origen.

```
backend/app/
  main.py          rutas HTTP (delgadas), manejo central de errores, perfiles, estáticos
  models.py        modelo SQLAlchemy + triggers de integridad
  db.py            motor SQLite (FK, WAL), tipo de fecha local, bloqueo de escritura
  clock.py         reloj de negocio centralizado
  importer.py      importación idempotente y validada
  services/        agenda (R1,R2,R6) · waitlist (R3,R4) · recovery (R5) · risk (R7) · reminders · dashboard
  lab/             analytics (descriptivo, Beta-Binomial, validación) · simulator · stats
backend/tests/     82 pruebas pytest
frontend/src/      React + TypeScript + Vite + Tailwind (sin librerías de gráficos: barras/SVG propios accesibles)
scripts/           run_local.sh · run_tests.sh · benchmark.py · restore_demo.py · build_zip.py
dataset/original/  archivos originales sin modificar (CSV, JSON, catálogos N231)
```

## 5. Decisiones tecnológicas
FastAPI/Pydantic/OpenAPI (Swagger en `/docs`); SQLAlchemy 2 con SQLite: sin servicios externos, reproducible, con FK, CHECK, índices parciales y triggers. Sin Redis, microservicios, LLM externos ni servicios de pago. Estadística sin SciPy (beta incompleta propia, verificada en pruebas).

## 6. Modelo de datos
```
centros 1─* profesionales        centros 1─* boxes        especialidades(codigo N231) 1─* profesionales
pacientes 1─* citas ─── cita_eventos (append-only)
citas 1─0..1 citas (cita_original_id → reemplazo; índice único parcial)
citas(cancelada) 1─0..1 cupos(cita_origen_id único) 1─* ofertas ─ lista_espera(espera_id)
cupos 1─* oferta_eventos (append-only)      citas.oferta_id → oferta aceptada que originó el reemplazo
pacientes 1─* lista_espera · historial_asistencia · recordatorios
catalogo_n231(tipo,codigo,valor) · perfiles · reloj · data_issues · import_runs
```
- **Estado de la cita** (`citas.estado`) ≠ **estado del proceso de recuperación** (`cupos.estado`: disponible, en_oferta, recuperado, sin_candidatos, expirado) ≠ **estado de la oferta** (`ofertas.estado`: pendiente, aceptada, rechazada, no_contesta, expirada, invalidada).
- El estado actual de la oferta vive en `ofertas`; su historia inmutable en `oferta_eventos`.
- Una cita cancelada nunca se sobrescribe ni se borra; el reemplazo es otra fila vinculada a la original y a la oferta.
- Fechas locales (America/Santiago) como texto `AAAA-MM-DD HH:MM:SS`, ordenable en SQL.

## 7. Ejecución local (sin Docker)
Requiere Python ≥ 3.10 y Node ≥ 18.
```bash
scripts/run_local.sh          # crea .venv, compila el frontend si falta y sirve en http://127.0.0.1:8360
scripts/run_tests.sh          # pruebas desde base limpia (cada prueba usa su propia base temporal)
.venv/bin/python scripts/benchmark.py --runs 100
```
Variables opcionales: `CUPO360_DB` (ruta de la base; por defecto `data/cupo360.db`), `CUPO360_DATASET`, `CUPO360_FRONTEND`. El arranque crea el esquema e importa **solo si la base está vacía**; nunca reinicia ni borra datos.
Desarrollo del frontend: `cd frontend && npm ci && npm run dev` (proxy a 8360).

## 8. Docker
```bash
docker compose up --build -d   # contenedor `cupo360-app`, volumen `cupo360_data`, publicado solo en 127.0.0.1:8360
```
Se verificó la construcción de la imagen y `GET /api/health` dentro del contenedor (ver §17). No se probó `docker compose up` con volumen persistente.

## 9. API
Swagger: `/docs` · OpenAPI: `/openapi.json`. Rutas principales (prefijo `/api`): `GET health`, `GET/POST reloj[/avanzar]`, `GET agenda`, `GET citas/{id}`, `POST citas/{id}/transicion`, `POST citas`, `GET cupos[/{id}]`, `POST cupos/{id}/recuperacion`, `POST ofertas/{id}/respuesta`, `GET ofertas`, `GET eventos`, `GET lista-espera`, `GET riesgo/{paciente}`, `GET/POST recordatorios`, `GET panel`, `GET calidad-datos`, `GET lab/descriptivo|bayes|validacion`, `POST lab/simulacion`.
Errores: JSON `{error, mensaje}` con 4xx claros (`transicion_invalida`, `conflicto_box`, `oferta_ya_resuelta`, …). Cabecera `X-Perfil` selecciona el actor simulado. **No existe ninguna ruta DELETE/PUT sobre ofertas, cupos ni eventos**, ni ruta de reinicialización.

## 10. Datos ficticios
Todos los identificadores (PAC-###, CIT-####, códigos DEIS 999001+) son inventados por el paquete. No se almacenan nombres, RUT, contactos ni datos clínicos. Los recordatorios son **simulados**: no se envía ningún mensaje.

## 11. Reloj de referencia
Reloj de negocio persistido en BD, inicial **2026-12-16 12:00 (America/Santiago)**, independiente de la fecha real del servidor. Solo avanza (`POST /api/reloj/avanzar` con minutos o instante destino; retroceder → 422). Al avanzar expiran los cupos cuyo inicio ya pasó. La interfaz muestra siempre «Entorno de demostración», «Datos ficticios» y la hora de simulación; la fecha seleccionada en la agenda es independiente. Las pruebas fijan el reloj en bases aisladas.

## 12. Supuestos y ambigüedades
- Fechas/horas locales sin zona en BD; la zona se documenta (no hay cambios de huso en el rango de datos).
- `no_asistio` solo desde la hora de inicio. Cancelar solo antes del inicio (después → usar inasistencia).
- Estados de conflicto de paciente (R4/R6): toda cita que no sea `cancelada` ni `no_asistio`.
- Cancelaciones históricas (5): sin hora → elegibilidad **indeterminada**, no se crean cupos ni se cuentan como liberados.
- R7: ventana `[ref − 90 días, ref]` por fecha, **ambos límites incluidos** (para 16-12-2026: desde 17-09-2026). Fuentes: historial CSV + citas operacionales en `no_asistio`; se deduplica por (paciente, fecha). Las 9 inasistencias del estado inicial de la agenda (16-12) se cuentan como operacionales.
- Solo se aceptan respuestas sobre una oferta `pendiente`; una segunda respuesta devuelve 409.
- Si al aceptar la elegibilidad dejó de cumplirse (p. ej. nueva cita solapada), la oferta pasa a `invalidada`, se conserva y se ofrece al siguiente (HTTP 409).
- «Pacientes con historial» en el Lab = con al menos un resultado asistió/no asistió (129); el CSV tiene 132 pacientes distintos (3 solo con cancelaciones).
- Registro repetido en el CSV: PAC-206 / 2026-11-02 / asistio aparece 2 veces; se conserva con `secuencia` y queda en `data_issues`.

## 13. Catálogos N231
Se cargan sin modificar (UTF-8 con BOM, `;`) a `catalogo_n231`. La clave de especialidad es `especialidad_codigo` (nunca el texto). Se conserva `nombre_dataset` («Traumatología», «Salud mental», «Medicina interna»…) y se expone `nombre_oficial` («Traumatología y Ortopedia», «Psiquiatría Adulto»…). Los códigos DEIS son ficticios. Se usan códigos de especialidad, consulta clínica, tipo de identificador, región y comuna, lo que facilita una eventual interoperabilidad; **no se afirma certificación ni cumplimiento normativo**.

## 14. Matriz de cumplimiento R1–R7
| Regla | Implementación | Prueba |
|---|---|---|
| R1 | `services/agenda.py` `TRANSICIONES`; validado en backend; UI solo muestra `acciones` devueltas por API; bitácora `cita_eventos` (anterior, nuevo, fecha, actor) | matriz 6×6 completa, terminales, acciones UI |
| R2 | `evaluar_liberacion`: ≥ 60 min libera; `no_asistio` no libera ni es anticipado; `cancelada_en` registrada; históricas indeterminadas | umbrales 61/60/59/30, no-show, históricas |
| R3 | ORDER BY `prioridad_rank, fecha_ingreso, id` en SQL; sin otras variables | CA1, lista general, no incluye riesgo |
| R4 | misma especialidad (código) + centro + sin cita solapada (intervalos) + entrada vigente + sin oferta previa; revalidada al aceptar; motivos de exclusión | CIT-0068, CIT-0088, conflicto posterior |
| R5 | cola de ofertas, ≤ 1 pendiente (índice único parcial), sin repetir (único cupo+paciente), avance automático, `sin_candidatos`, `expirado`, aceptación atómica con reemplazo vinculado, bitácora append-only (triggers) | CA2, aceptar, doble aceptación, expiración, agotar candidatos, sin DELETE |
| R6 | verificación de box/profesional/paciente con `[inicio,fin)` + triggers en BD | solapes, consecutivas, cancelada no ocupa, trigger |
| R7 | `services/risk.py`, determinista, independiente del Lab | CA5, ventana 90 d con límites, 1 inasistencia, suma operacional sin duplicar |

## 15. Matriz de aceptación
| CA | Resultado esperado | Estado |
|---|---|---|
| CA1 | PAC-022, PAC-014, PAC-031 | prueba con fixture aislada: pasa |
| CA2 | rechazo → PAC-014; 2 ofertas; 1.ª rechazada, 2.ª pendiente | pasa (vía API) |
| CA3 | cancelación a 30 min: sin cupo ni oferta | pasa |
| CA4 | atendida → no_asistio rechazada | pasa |
| CA5 | PAC-052 con marca (05-10 y 20-11) | pasa; visible en agenda del 16-12 |

## 16. Casos adicionales
CIT-0068 (PAC-022, PAC-014; PAC-070 excluido por CEN-02) y CIT-0088 (PAC-061 primero; PAC-060 excluido por CIT-0086) — ambos con pruebas automáticas y verificados en el navegador.

## 17. Resultados reales de pruebas
Ejecutado el 22-12-2026 con Python 3.12.3 / pytest 9.2.0 (`scripts/run_tests.sh`): ver línea final en el informe de entrega y repetir localmente. Última ejecución durante el desarrollo: **82 passed**. Además, un guion Playwright (fuera del repositorio) recorrió en Chromium el flujo CIT-0068 → rechazo → aceptación → agenda, el caso CIT-0088 y el perfil de solo lectura, sin errores de consola. `npm run build` compila sin errores TypeScript. Docker: imagen construida y `/api/health` respondió 200 en contenedor.
No cubierto por pruebas automáticas: la interfaz (solo verificación manual con navegador), accesibilidad con lector de pantalla, carga concurrente multi-proceso prolongada.

## 18. Benchmark (5.000 registros)
`.venv/bin/python scripts/benchmark.py` crea bases SQLite aisladas en un directorio temporal. Entorno: Linux 6.8, 4 CPU, Python 3.12.3, SQLite 3.45.1. Datos: original (40 entradas) vs 5.040 (5.000 sintéticas; 3.620 de Cardiología/CEN-01; **1.500 con conflicto horario antes del primer elegible**; fechas deliberadamente empatadas). Estrategia: una consulta con filtro centro+especialidad+vigente, `NOT EXISTS` de oferta previa y de cita solapada, `ORDER BY` el orden R3 y `LIMIT 1`, apoyada en el índice compuesto `ix_espera_cola` (el plan lo usa) e `ix_cita_paciente`.

| Operación (resultados reales, `docs/benchmark_resultados.json`) | Original (40) | 5.040 entradas |
|---|---|---|
| Primer candidato elegible, mediana / p95 (100 ejec.) | 0,195 / 0,267 ms | 2,123 / 3,081 ms |
| Informe completo de candidatos con motivos (20 ejec.) | 0,460 / 0,578 ms | 79,1 / 94,1 ms |
| Lista general paginada de 50 (20 ejec.) | 1,04 / 1,11 ms | 41,4 / 50,7 ms |

**El número de pacientes no cambia la regla de orden; solo el costo.** El primer elegible usa índice y `LIMIT`; el informe completo es lineal en entradas de la especialidad (79 ms con 3.620) y la lista general usa una función de ventana, por lo que conviene paginarla en la UI si crece. **Limitaciones:** medición local de un proceso en SQLite, datos sintéticos, caché caliente; no es garantía de rendimiento productivo. **Evolución a PostgreSQL:** mismo esquema y consultas (índices compuestos y parciales equivalentes), `SELECT … FOR UPDATE SKIP LOCKED` sobre el cupo para serializar aceptaciones, bitácoras con permisos de solo inserción por rol, migraciones con Alembic, autenticación institucional y particionado por centro/fecha si el volumen lo exige.

## 19. Cupo360 Lab
Pestañas: análisis histórico (396 registros, 51 no asistió; tasa **51 / (308 + 51) = 14,2 %**, verificada con los archivos; distinta del ≈ 20 % del enunciado), estimación bayesiana, simulador y metodología. Etiqueta permanente: *«Análisis exploratorio con datos ficticios. No constituye un modelo clínicamente validado»*.

## 20. Metodología estadística
Beta-Binomial: `x_i | p_i ~ Binomial(n_i, p_i)`, `p_i ~ Beta(α, β)`, `α = m·k`, `β = (1−m)·k`, posterior `Beta(α + x_i, β + n_i − x_i)`, media `(α + x_i)/(α + β + n_i)`. `m` = tasa global histórica (14,21 %); `k = 10` es un **supuesto** (sensibilidad 5/10/20). Intervalo de credibilidad 95 % por cuantiles de la posterior. Suavizar evita estimaciones extremas con 1–2 observaciones; se advierte «información insuficiente» con n < 3. Pacientes sin historial no reciben evaluación individual. Validación temporal opcional (corte 16-10-2026: entrenamiento 242, prueba 117 registros): Brier 0,1613 (modelo) vs 0,1645 (baseline de tasa histórica) — diferencia pequeña, muestra reducida; **no demuestra capacidad predictiva**. Simulador: fórmulas del enunciado; parámetros hipotéticos editables; una inasistencia no libera cupo; resultado = capacidad potencial, no atención ni ingreso (valor económico solo si el usuario lo ingresa, etiquetado hipotético). La marca R7 y la estimación bayesiana son independientes.

## 21. Limitaciones
Sin autenticación real; SQLite (un escritor a la vez); estado compartido si la demo es pública (sin aislamiento por sesión); fechas sin zona horaria explícita en BD; Lab sobre datos ficticios y sin covariables; interfaz validada manualmente en Chromium, no en otros navegadores ni con lector de pantalla; la lista general no está paginada en la UI.
**Garantías de concurrencia:** cada escritura toma el bloqueo de escritura de SQLite al inicio, de modo que «revalidar + insertar» se serializa entre hilos y procesos de la misma base (prueba con 4 aceptaciones simultáneas: 1 éxito, 3 conflictos). No aplica a múltiples réplicas ni a bases en red. La inmutabilidad de bitácoras la imponen triggers de la aplicación; **no protege frente a un administrador con acceso directo al archivo** (puede eliminar triggers).

## 22. Qué quedó fuera
Autenticación, integración con ficha clínica, mensajería real, paginación de la UI en listas largas, pruebas automáticas de interfaz, despliegue público, aislamiento por sesión, ajuste de zona horaria/DST.

## 23. Mejoras futuras
PostgreSQL + Alembic; autenticación y auditoría por rol; pruebas E2E automatizadas en CI; paginación en UI; notificaciones reales con consentimiento; recuperación en paralelo de varios cupos; validación estadística con datos reales y covariables bajo revisión clínica.

## 24. Uso y validación de IA
- **Qué se apoyó en IA:** todo el diseño y el código (backend, frontend, pruebas, scripts, este README) fue generado con asistencia de un modelo de lenguaje (Claude, vía Claude Code) a partir de un prompt maestro; decisiones de arquitectura, modelo de datos, interpretación de ambigüedades (§12) y metodología estadística las propuso el asistente.
- **Qué se ejecutó y verificó (automáticamente):** importación y conteos del dataset; 82 pruebas pytest; benchmark; compilación TypeScript/Vite; construcción de imagen Docker y health check; recorrido en Chromium con Playwright y revisión de capturas por el asistente.
- **Rediseño de interfaz (§26), verificado automáticamente:** 82 pruebas de backend sin cambios; `tsc` y build sin errores; recorrido completo con Playwright (cancelar CIT-0068, rechazo de PAC-022, aceptación de PAC-014, panel y perfil de la jefa) sin errores de consola; axe-core sin violaciones en 9 rutas × 4 anchos (1440, 1024, 890 y 390 px); sin desbordes horizontales; Lighthouse móvil en la agenda: accesibilidad 100 (antes 91) y rendimiento 85–86 (antes 81–84); lista de espera con 5.000 filas simuladas. **No** hubo revisión visual humana: las capturas las revisó el asistente.
- **Defectos hallados y corregidos durante la verificación:** SQLITE_BUSY bajo aceptaciones concurrentes (el bloqueo se tomaba tras una lectura); la agenda no se actualizaba al cambiar solo los parámetros de URL; el candidato con oferta pendiente se rotulaba «excluido».
- **Limitaciones identificadas:** ver §21. El orden de candidatos y la tasa 14,2 % coinciden con los valores esperados del paquete, pero las pruebas se escribieron junto con el código por el mismo asistente.
- **Validación humana:** **ninguna realizada todavía.** La revisión descrita es automatizada/por IA y no sustituye la validación del participante.
- **Comprobaciones manuales sugeridas antes de entregar:**
  1. Ejecutar `scripts/run_tests.sh` y confirmar que pasan.
  2. Recorrer la guía de §25 y comprobar cada resultado esperado.
  3. Leer `backend/app/services/` (R1–R7) y confirmar que la interpretación (§12) es la deseada.
  4. Revisar el ZIP: sin datos personales, sin bases de datos, tamaño < 50 MB.
  5. Probar en su navegador habitual y con teclado (Tab/Enter/Esc).
  6. Ajustar la sección de IA a lo que usted efectivamente revisó.

## 26. Rediseño de interfaz (rama `rediseno-ui`)
Se rediseñó solo el frontend (sistema de diseño propio, línea de tiempo en la agenda, pantalla de recuperación como puesto de trabajo, panel ordenado por preguntas, lenguaje en español sin jerga interna). El backend, la API, los datos y las reglas no cambiaron. Detalle, tokens y capturas antes/después en `docs/rediseno/` (`DISENO.md`, `antes/`, `despues/`). Esta rama no se desplegó: la demo pública sigue sirviendo el frontend anterior hasta que se reconstruya `frontend/dist`.

## 25. Guía rápida de demostración (3–5 min)
**Estado inicial esperado (base limpia):** reloj 16-12-2026 12:00; 153 citas (51/día): 62 confirmada, 39 atendida, 38 agendada, 9 no_asistio, 5 cancelada; 0 cupos, 0 ofertas; 40 en espera. **Si la base ya fue modificada**, restáurela: detenga el servidor y ejecute `CUPO360_ALLOW_RESET=1 .venv/bin/python scripts/restore_demo.py --yes-reset-demo` (respalda la base anterior; nunca se ejecuta sola ni está en la API). Para probar sin tocar la demo: `scripts/run_tests.sh` o `CUPO360_DB=/tmp/demo.db scripts/run_local.sh 8361`.

1. **Agenda → 16-12:** PAC-052 (CIT-0049, 14:00) muestra «▲ Riesgo R7 · 2» (inasistencias 05-10 y 20-11, dentro de 90 días).
2. **17-12**, buscar `CIT-0068` (Cardiología 10:00, confirmada) → **Cancelar**: el aviso indica que libera cupo (faltan 1320 min ≥ 60).
3. **Ir a recuperar el cupo → Iniciar recuperación:** candidato recomendado **PAC-022** (Alta, ingreso 28-11-2026); ver «Con exclusiones»: **PAC-070 excluido (CEN-02)**.
4. **Rechazó** → pasa **PAC-014**; **Aceptó** → se crea `CIT-R0001` confirmada.
5. **Agenda 17-12:** PAC-014 en reemplazo; `CIT-0068` sigue cancelada con «Ver reemplazo».
6. **Historial de ofertas:** 2 ofertas (rechazada, aceptada) y bitácora. **Panel:** 1 liberado, 1 recuperado, tasa 100 %.
7. **Cupo360 Lab:** estimación bayesiana (PAC-052 con IC 95 %) y simulador de escenarios.
8. **Caso CIT-0088** (Dermatología 11:00): al cancelar, **PAC-061** primero; **PAC-060** excluido por tener CIT-0086 a la misma hora.
9. «Avanzar reloj» permite mostrar expiración de cupos y R2 (p. ej. a 17-12 09:30 una cancelación de CIT-0068 no libera cupo).

## 27. Versión final (rama `version-final`)

Última iteración: la secretaria puede usar Cupo360 desde el primer minuto sin capacitación, y la jefa entiende qué se perdió, por qué y qué decidir.

### Navegación (7 → 4 pantallas) y ayuda dentro de la plataforma
| Pantalla | Quién | Qué resuelve |
|---|---|---|
| **Hoy** | Secretaria | «Ahora te toca» (≤ 3 tareas con motivo y plazo), «Qué esperar» del día y la agenda (columna por profesional; vista Lista). Absorbe la antigua Agenda. |
| **Llamadas** | Secretaria | Una cola: *Horas por llenar* (ofrecer en orden) y *Citas por confirmar* (hoy y mañana, agrupadas por persona), con guion, motivo y plazo útil. Absorbe Recuperación y Recordatorios. |
| **Lista de espera** | Secretaria | Orden real, motivo del orden y «Agendar» por persona. |
| **Resumen** | Jefa | Frase de la semana, horas liberadas/recuperadas/perdidas, causas, qué cambió, dónde actuar, historial de ofertas (CSV) y «¿y si recuperáramos más?». Absorbe Panel, Historial y Lab (la metodología queda en la **Ficha técnica**). |

Fijos: menú lateral con icono y texto (bajo 768 px, barra inferior), botón **Agendar hora** en las 3 pantallas de la secretaria, buscador único por código (atajo `/`), franja delgada de demostración (reloj, perfil, *Empezar de nuevo*, Ayuda). Cada pantalla, cita y hora liberada tiene su propia URL; las rutas antiguas redirigen.
**Ayuda** (`#/ayuda`): mapa del menú, paso a paso de las tareas, teclado, colores y glosario; recorrido de 3 pasos en el primer ingreso (repetible desde Ayuda) y «Probar un caso guiado» (parte en CIT-0052).

### Hallazgos corregidos
1. Las 5 canceladas importadas (CIT-0052, 0092, 0097, 0146, 0148) ya estaban canceladas a la fecha de referencia (16-12-2026 12:00) y empiezan ≥ 60 min después: por R2 liberan cupo. Se guardan con origen «importada» y su razonamiento en la bitácora; `LEEME.txt` y `ejemplos_aceptacion.json` no lo contradicen (CIT-0052 reproduce CA1/CA2). 2. Se puede agendar (panel de 3 pasos). 3. Ninguna pantalla abre vacía. 4. «Llegó» solo el mismo día (también en el servidor) y en agendadas registra confirmada + llegó en una operación. 5. Recordatorios agrupados: una llamada por persona. 6. Cada llamada registra *Vendrá / No vendrá / No contestó* y actúa (confirma o cancela y propone a quién ofrecer la hora). 7. Motivo de cancelación con lista corta. 8. Lab sin jerga en pantalla. 9. Una copia de datos por visita + *Empezar de nuevo*. 10–14. Títulos completos, filtros en una fila, scroll inicial correcto, fechas legibles, diálogo de cancelar con una sola frase de consecuencia.

### Decisiones y supuestos
- **Horario de atención (supuesto):** el paquete no trae horarios de profesionales; se dedujo de `agenda.csv`: lunes a viernes, 09:00–12:00 y 14:00–15:30, citas de 30 min. Es configurable en `backend/app/config.py` (`HORARIO_ATENCION`). Fuera de él la agenda dice «Sin horario informado».
- **Cancelaciones importadas:** ver hallazgo 1 (supuesto declarado).
- **Desempate R3:** prioridad → fecha de ingreso → **código de persona** (el id interno solo es el último desempate técnico). Se corrigió respecto de la versión anterior, que desempataba por orden de registro.
- **Qué esperar** (solo decide qué hacer; nunca cambia el orden de la lista de espera, la marca R7 ni quita horas): rango del 80 % para las ausencias del día (beta-binomial predictiva, previa uniforme) con los resultados desde el 1-oct-2026; para mañana con los datos iniciales: 48 citas, 19 sin confirmar, entre 6 y 15 ausencias. Tendencia: 10/152 (jun–ago) vs 33/153 (oct–dic), prueba exacta de Fisher p ≈ 0,0002; los periodos se eligieron después de ver los datos (se declara en la Ficha técnica). No se muestra riesgo en % por persona, mejor hora para llamar, comparaciones por especialidad/profesional ni sobreventa.
- **Validación semana a semana** (`scripts/backtest_que_esperar.py`): cobertura 100 % (34/34 días) para un nivel nominal del 80 %. Es poco informativa: el historial trae 1–7 resultados por día y en 12 de 34 días el rango fue trivial; no es una muestra de la agenda de este centro. No se ensanchó nada.
- **Sin teléfonos ni nombres** en los datos: se muestra «Teléfono no disponible en la demostración» y nunca se simula una llamada; los botones solo registran lo que la secretaria informa.
- **Perfil jefa:** solo lectura, rechazado también en el servidor (403), incluido el reloj.
- **Una copia por visita:** el cliente envía `X-Sesion`; el servidor crea `data/sesiones/<id>.db` copiando una plantilla. *Empezar de nuevo* crea otra copia y **no borra** nada (R5 intacta). Sin esa cabecera (API directa y pruebas) se usa la base principal.

### Pruebas y medidas (reales, ejecutadas el 23-12-2026)
- `pytest`: **266 pasan** (82 anteriores + 184 nuevas en `backend/tests/test_final.py`: CA1–CA5, todas las transiciones R1, cancelar a 61/60/59/30 min, orden con empates/otro centro/otra especialidad/choque horario, bordes de 90 días, dos aceptaciones simultáneas, bitácora no editable, estimación que no altera el orden, jefa 403, sesiones, agendar, llamadas, resumen).
- 7 recorridos en navegador real (Chromium, Playwright) sobre la versión compilada: oferta CIT-0052 → PAC-022 rechaza → PAC-014 acepta (2 ofertas, cita nueva, Resumen actualizado sin salir de Llamadas); PAC-052 «No vendrá» libera la hora y propone a PAC-022; agendar desde un hueco vacío (se verifica que abre el panel con los datos del hueco; el flujo completo de 3 pasos se verificó aparte en las pruebas del panel y por API); llegada de una agendada = dos transiciones; jueves visto en miércoles sin «Llegó» y desde las 09:00; la jefa ve el Resumen, sin términos prohibidos y sin poder escribir; 390 px sin desborde y todo por teclado. axe-core: 0 violaciones en las 6 pantallas × 3 anchos (1366, 888, 390).
- Rendimiento con 5.040 personas en espera (`docs/final/RENDIMIENTO.md`): lista paginada ≈ 65–72 ms, primera oferta ≈ 27 ms, `/llamadas` ≈ 250–290 ms, `/hoy/tareas` ≈ 100–116 ms (tras optimizar desde 884 y 609 ms). Sin red ni concurrencia.
- Capturas de cada pantalla en escritorio, 888 px y móvil: `docs/final/capturas/`.

### Lo que no está resuelto (honesto)
- **No se hizo prueba de usabilidad con una persona ajena al proyecto.** Lo más cercano es la revisión con navegador y teclado descrita arriba.
- El scroll inicial de *Hoy* se queda arriba (para ver «Ahora te toca» y «Qué esperar»); la línea de la hora actual marca dónde vamos. Solo baja a la hora actual si no hay tareas. Es una desviación consciente de «hoy abre en la hora actual».
- `GET /llamadas` queda cerca de 300 ms con 5.000 personas y crecería con más horas liberadas simultáneas.
- Sin revisión visual humana en todos los estados (diálogos a 888/390 px sin capturas).
- Fuera de alcance: inicio de sesión real, envío de llamadas o mensajes, integración con ficha clínica.
