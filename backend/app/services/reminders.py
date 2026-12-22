"""Recordatorios priorizados. Este orden aplica SOLO a recordatorios; no afecta lista de espera ni cupos.
Orden: marca R7 → cita más próxima → más inasistencias recientes → id de cita. Los recordatorios son SIMULADOS."""
from datetime import datetime, timedelta
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from ..db import lock_write
from ..errors import DomainError, NotFound
from ..models import Cita, Recordatorio
from . import risk


def pendientes(s: Session, now: datetime, horizonte_horas: int = 72) -> list[dict]:
    rm = risk.risk_map(s, now)
    citas = s.scalars(select(Cita).where(Cita.estado.in_(("agendada", "confirmada")), Cita.inicio > now,
                                         Cita.inicio <= now + timedelta(hours=horizonte_horas))).all()
    done = {r[0]: r[1] for r in s.execute(select(Recordatorio.cita_id, func.max(Recordatorio.registrado_en)).group_by(Recordatorio.cita_id))}
    out = []
    for c in citas:
        r = rm.get(c.paciente_id)
        n = r["inasistencias"] if r else 0
        out.append({"cita_id": c.id, "paciente_id": c.paciente_id, "inicio": c.inicio.isoformat(sep=" "), "estado": c.estado,
                    "profesional_id": c.profesional_id, "box": c.box, "especialidad_codigo": c.especialidad_codigo,
                    "marca_riesgo": bool(r and r["marca_riesgo"]), "inasistencias": n,
                    "explicacion": r["explicacion"] if r else "Sin inasistencias recientes.",
                    "recordatorio_registrado_en": done[c.id].isoformat(sep=" ") if c.id in done else None})
    out.sort(key=lambda x: (not x["marca_riesgo"], x["inicio"], -x["inasistencias"], x["cita_id"]))
    for i, x in enumerate(out, 1):
        x["orden"] = i
    return out


def registrar(s: Session, cita_id: str, actor: str, now: datetime, nota: str | None) -> Recordatorio:
    lock_write(s)
    c = s.get(Cita, cita_id)
    if not c:
        raise NotFound("La cita", cita_id)
    if c.estado not in ("agendada", "confirmada") or c.inicio <= now:
        raise DomainError("sin_recordatorio", "Solo se registran recordatorios para citas activas futuras (agendada/confirmada).")
    r = Recordatorio(cita_id=cita_id, paciente_id=c.paciente_id, registrado_en=now, actor=actor, canal="simulado", nota=nota)
    s.add(r)
    s.flush()
    return r
