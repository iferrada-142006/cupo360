"""R3 (priorización) y R4 (elegibilidad).

Orden clínico: prioridad (Alta<Media<Baja) → fecha de ingreso más antigua → id de la entrada (desempate estable).
NO interviene edad, género, riesgo de inasistencia ni ninguna otra variable.
El orden se resuelve en la base de datos (índice compuesto `ix_espera_cola`); crecer a 5.000 personas no cambia la regla.
"""
from datetime import datetime
from sqlalchemy import text
from sqlalchemy.orm import Session
from .common import fmt_fecha

ORDER = "e.prioridad_rank, e.fecha_ingreso, e.id"

SQL_FIRST = text(f"""
SELECT e.id, e.paciente_id, e.prioridad, e.fecha_ingreso, e.centro_id
FROM lista_espera e
WHERE e.centro_id = :centro AND e.especialidad_codigo = :esp AND e.estado = 'vigente'
  AND NOT EXISTS (SELECT 1 FROM ofertas o WHERE o.cupo_id = :cupo AND o.paciente_id = e.paciente_id)
  AND NOT EXISTS (SELECT 1 FROM citas ci WHERE ci.paciente_id = e.paciente_id
                  AND ci.estado NOT IN ('cancelada','no_asistio') AND ci.inicio < :fin AND ci.fin > :ini)
ORDER BY {ORDER} LIMIT 1""")

SQL_POS = text("""
SELECT COUNT(*) + 1 FROM lista_espera x
WHERE x.centro_id = :centro AND x.especialidad_codigo = :esp AND x.estado = 'vigente'
  AND (x.prioridad_rank, x.fecha_ingreso, x.id) < (:rank, :fecha, :id)""")

SQL_REPORT = text(f"""
SELECT e.id, e.paciente_id, e.centro_id, e.prioridad, e.prioridad_rank, e.fecha_ingreso, e.estado,
  (SELECT o.id FROM ofertas o WHERE o.cupo_id = :cupo AND o.paciente_id = e.paciente_id) AS oferta_previa,
  (SELECT o.estado FROM ofertas o WHERE o.cupo_id = :cupo AND o.paciente_id = e.paciente_id) AS oferta_previa_estado,
  (SELECT ci.id FROM citas ci WHERE ci.paciente_id = e.paciente_id AND ci.estado NOT IN ('cancelada','no_asistio')
     AND ci.inicio < :fin AND ci.fin > :ini LIMIT 1) AS conflicto
FROM lista_espera e WHERE e.especialidad_codigo = :esp
ORDER BY (e.centro_id = :centro) DESC, e.centro_id, {ORDER}""")


def _p(cupo_like, cupo_id):
    return {"centro": cupo_like.centro_id, "esp": cupo_like.especialidad_codigo, "ini": cupo_like.inicio, "fin": cupo_like.fin, "cupo": cupo_id}


def primer_elegible(s: Session, cupo) -> dict | None:
    """Primer candidato elegible con UNA consulta (sin N+1)."""
    r = s.execute(SQL_FIRST, _p(cupo, cupo.id)).mappings().first()
    return dict(r) if r else None


def posicion_en_cola(s: Session, cand: dict, esp: str) -> int:
    rank = {"Alta": 1, "Media": 2, "Baja": 3}[cand["prioridad"]]
    return s.execute(SQL_POS, {"centro": cand["centro_id"], "esp": esp, "rank": rank, "fecha": cand["fecha_ingreso"], "id": cand["id"]}).scalar()


def explicar(cand: dict, posicion: int, esp_nombre: str, centro: str) -> str:
    return (f"{cand['paciente_id']} tiene prioridad {cand['prioridad']}, ingresó el {fmt_fecha(cand['fecha_ingreso'])} y cumple las "
            f"condiciones de especialidad ({esp_nombre}), centro ({centro}) y disponibilidad horaria. "
            f"Ocupa la posición {posicion} del orden general de espera de la especialidad en el centro.")


def candidatos(s: Session, cupo) -> list[dict]:
    """Informe completo para un cupo: elegibles en orden + excluidos con su motivo (UNA consulta)."""
    rows = s.execute(SQL_REPORT, _p(cupo, cupo.id)).mappings().all()
    out, pos_cola, pos_el = [], 0, 0
    for r in rows:
        d = dict(r)
        d["fecha_ingreso_fmt"] = fmt_fecha(d["fecha_ingreso"])
        d["posicion_cola"] = None
        d["posicion_candidatos"] = None
        if d["centro_id"] != cupo.centro_id:
            d.update(elegible=False, motivo=f"Pertenece al centro {d['centro_id']}; el cupo es de {cupo.centro_id}.", motivo_codigo="otro_centro")
        else:
            if d["estado"] == "vigente":
                pos_cola += 1
                d["posicion_cola"] = pos_cola
            if d["estado"] != "vigente":
                d.update(elegible=False, motivo="Su entrada de espera ya no está vigente (cupo asignado).", motivo_codigo="no_vigente")
            elif d["oferta_previa"] and d["oferta_previa_estado"] == "pendiente":
                d.update(elegible=False, motivo=f"Candidato actual: tiene la oferta #{d['oferta_previa']} pendiente de respuesta.", motivo_codigo="oferta_pendiente")
            elif d["oferta_previa"]:
                d.update(elegible=False, motivo=f"Ya recibió la oferta #{d['oferta_previa']} por este cupo ({d['oferta_previa_estado'].replace('_', ' ')}); no se repite.", motivo_codigo="oferta_previa")
            elif d["conflicto"]:
                d.update(elegible=False, motivo=f"Tiene la cita {d['conflicto']} que se solapa con el intervalo del cupo.", motivo_codigo="conflicto_horario")
            else:
                pos_el += 1
                d.update(elegible=True, motivo="Cumple especialidad, centro y disponibilidad horaria.", motivo_codigo="elegible", posicion_candidatos=pos_el)
        d.pop("oferta_previa", None); d.pop("oferta_previa_estado", None)
        out.append(d)
    return out


def revalidar(s: Session, oferta, cupo) -> str | None:
    """R4 en el momento de aceptar: devuelve el motivo de invalidez o None. No cuenta la propia oferta como 'previa'."""
    r = s.execute(text("""SELECT e.estado,
       (SELECT ci.id FROM citas ci WHERE ci.paciente_id = :pac AND ci.estado NOT IN ('cancelada','no_asistio')
          AND ci.inicio < :fin AND ci.fin > :ini LIMIT 1) AS conflicto,
       e.especialidad_codigo, e.centro_id FROM lista_espera e WHERE e.id = :eid"""),
        {"pac": oferta.paciente_id, "fin": cupo.fin, "ini": cupo.inicio, "eid": oferta.espera_id}).mappings().first()
    if not r or r["estado"] != "vigente":
        return "La entrada de lista de espera ya no está vigente."
    if r["especialidad_codigo"] != cupo.especialidad_codigo or r["centro_id"] != cupo.centro_id:
        return "La entrada ya no coincide con la especialidad o el centro del cupo."
    if r["conflicto"]:
        return f"El paciente tiene ahora la cita {r['conflicto']} que se solapa con el cupo."
    return None


def listar(s: Session, now: datetime, centro=None, esp=None, prioridad=None, estado=None, q=None, orden="cola", limit=500, offset=0) -> dict:
    """Orden GENERAL de espera (no es el orden de candidatos de un cupo)."""
    where, p = ["1=1"], {"lim": limit, "off": offset}
    for col, v, k in (("e.centro_id", centro, "c"), ("e.especialidad_codigo", esp, "e"), ("e.prioridad", prioridad, "p"), ("e.estado", estado, "s")):
        if v:
            where.append(f"{col} = :{k}")
            p[k] = v
    if q:
        where.append("e.paciente_id LIKE :q")
        p["q"] = f"%{q.upper()}%"
    order = {"cola": ORDER, "antiguedad": "e.fecha_ingreso, e.id", "paciente": "e.paciente_id, e.id"}.get(orden, ORDER)
    # posición general calculada con una función de ventana (sin N+1)
    rows = s.execute(text(f"""
      SELECT * FROM (
        SELECT e.id, e.prioridad_rank, e.paciente_id, e.especialidad_codigo, sp.nombre_oficial, sp.nombre_dataset, e.centro_id, e.prioridad, e.fecha_ingreso, e.estado,
               e.cita_asignada_id,
               CASE WHEN e.estado = 'vigente' THEN ROW_NUMBER() OVER (PARTITION BY e.centro_id, e.especialidad_codigo, e.estado ORDER BY {ORDER}) END AS posicion_cola
        FROM lista_espera e JOIN especialidades sp ON sp.codigo = e.especialidad_codigo
      ) e WHERE {' AND '.join(where)} ORDER BY {order if orden != 'cola' else 'e.centro_id, e.especialidad_codigo, e.posicion_cola IS NULL, e.posicion_cola, e.id'} LIMIT :lim OFFSET :off"""),
        p).mappings().all()
    total = s.execute(text(f"SELECT COUNT(*) FROM lista_espera e WHERE {' AND '.join(where)}"), p).scalar()
    out = []
    for r in rows:
        d = dict(r)
        d["fecha_ingreso_fmt"] = fmt_fecha(d["fecha_ingreso"])
        d["antiguedad_dias"] = (now.date() - datetime.fromisoformat(d["fecha_ingreso"]).date()).days
        out.append(d)
    return {"total": total, "items": out}
