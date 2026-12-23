# Rendimiento con 5.000 personas en lista de espera

Medido el 2026-12-23 con `scripts/bench_espera.py` (base temporal, datos ficticios). Máquina: Linux 6.8, x86_64, 4 CPU, Python 3.12.3.
Método: 5.040 entradas de espera (40 originales + 5.000 sintéticas: 6 especialidades con Cardiología al 40 %, 80 % CEN-01 / 20 % CEN-02,
prioridades 20/40/40 %, fechas en 200 días, 150 personas con una cita que choca con el horario del cupo), 11 cupos liberados.
Cada número es la mediana de 5 repeticiones, en milisegundos, vía `TestClient` en proceso (sin red; en un servidor real suma el tiempo de red).

| Medida | Antes | Después |
|---|---|---|
| (a) `GET /cupos/{id}` (informe completo de candidatos, 1.957 filas, 689 KB) | 218 | 203–227 (sin cambio, ver nota) |
| (b) `POST /cupos/{id}/recuperacion` (primera oferta) | 24,5 | 26–29 |
| (c) `GET /lista-espera?limit=50` | 72 | 64–72 |
| (c) `GET /lista-espera` con filtro centro+especialidad+prioridad | 43 | 39–46 |
| (c) página profunda (`offset=2000`) / búsqueda por código | 66 / 66 | 64–80 / 58–73 |
| (d) `GET /llamadas` (11 horas por llenar + 22 grupos por confirmar) | **884** | **250–290** |
| (d) `GET /hoy/tareas` | **609** | **100–116** |
| `GET /contadores` | 91 | 93–101 |

Lo que se cambió: `llamadas.info_cupo` llamaba a `waitlist.candidatos` (informe de TODA la lista de la especialidad) una vez por cada hora por llenar.
Ahora usa `waitlist.resumen_candidatos`: los 4 primeros elegibles con `LIMIT`, el conteo de elegibles y hasta 20 excluidos relevantes (misma regla y mismo orden,
verificado por prueba contra el informe completo). El contrato se mantiene; se agrega `no_pueden_total` (la lista `no_pueden` queda en 20 como máximo).
`GET /citas/{id}/si-cancela` usa la misma vista acotada. Las reglas R3/R4 no cambiaron.

Notas honestas:
- `GET /llamadas` sigue siendo lo más lento (≈ 0,25–0,29 s) y queda cerca del umbral de 300 ms; su tiempo restante se reparte entre las consultas por hora (≈ 13 ms cada una) y el armado de los grupos por confirmar (≈ 130 ms, `risk_map` y `frase_historial`, que no dependen de la lista de espera). Con más cupos liberados a la vez crecería de forma lineal.
- (a) devuelve a propósito todos los candidatos (con su motivo de exclusión) para la ficha de un cupo; con 5.000 personas son ~700 KB. Está bajo 300 ms, por eso no se tocó; si la lista creciera mucho más convendría paginarlo.
- SQLite en un solo archivo, un proceso; no se midió concurrencia ni la latencia real de red/navegador. Los datos sintéticos son aleatorios y la distribución real puede dar otros tiempos.
