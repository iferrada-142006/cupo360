"""Buscador único por código de persona o de cita: abre una ficha con citas, espera, inasistencias y ofertas."""
from datetime import datetime
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from ..models import Cita, EsperaEntrada, Oferta, Cupo, Especialidad, Paciente
from . import risk, esperar
from .common import fecha_larga


def buscar(s: Session, q: str, now: datetime) -> dict:
    q = (q or "").strip().upper()
    if len(q) < 2:
        return {"q": q, "tipo": "vacio", "resultados": []}
    pac = [r[0] for r in s.execute(text("SELECT id FROM pacientes WHERE id LIKE :q ORDER BY id LIMIT 8"), {"q": f"%{q}%"})]
    cit = [r[0] for r in s.execute(text("SELECT id FROM citas WHERE id LIKE :q ORDER BY id LIMIT 8"), {"q": f"%{q}%"})]
    return {"q": q, "tipo": "lista", "resultados": [{"tipo": "persona", "id": i} for i in pac] + [{"tipo": "cita", "id": i} for i in cit]}


def ficha_paciente(s: Session, pid: str, now: datetime) -> dict:
    pid = pid.upper()
    if not s.get(Paciente, pid):
        return None
    esp = {e.codigo: e.nombre_oficial for e in s.scalars(select(Especialidad))}
    r = risk.risk_for(s, pid, now)
    citas = s.scalars(select(Cita).where(Cita.paciente_id == pid).order_by(Cita.inicio.desc())).all()
    espera = s.scalars(select(EsperaEntrada).where(EsperaEntrada.paciente_id == pid)).all()
    ofs = s.execute(text("""SELECT o.id, o.cupo_id, o.estado, o.generada_en, o.respondida_en, u.inicio, u.especialidad_codigo FROM ofertas o JOIN cupos u ON u.id=o.cupo_id
                            WHERE o.paciente_id=:p ORDER BY o.id DESC"""), {"p": pid}).mappings().all()
    return {"paciente_id": pid, "riesgo": {"marca": r["marca_riesgo"], "inasistencias": r["inasistencias"], "fechas": r["fechas"], "frase": r["frase"]},
            "frase_historial": esperar.frase_historial(s, pid, now),
            "citas": [{"id": c.id, "inicio": c.inicio.isoformat(sep=" "), "estado": c.estado, "especialidad": esp[c.especialidad_codigo], "box": c.box, "profesional_id": c.profesional_id} for c in citas],
            "espera": [{"id": e.id, "especialidad": esp[e.especialidad_codigo], "especialidad_codigo": e.especialidad_codigo, "centro_id": e.centro_id, "prioridad": e.prioridad,
                        "desde": e.fecha_ingreso, "desde_texto": fecha_larga(e.fecha_ingreso), "estado": e.estado, "cita_asignada_id": e.cita_asignada_id} for e in espera],
            "ofertas": [{"id": o["id"], "cupo_id": o["cupo_id"], "estado": o["estado"], "generada_en": o["generada_en"], "respondida_en": o["respondida_en"],
                         "hora": o["inicio"], "especialidad": esp[o["especialidad_codigo"]]} for o in ofs]}
