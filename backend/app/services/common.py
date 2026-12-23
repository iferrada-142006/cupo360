from datetime import datetime
from sqlalchemy.orm import Session
from ..models import Cita, Especialidad, OfertaEvento

ESTADOS_ACTIVOS = ("agendada", "confirmada", "llego")  # citas activas
NO_OCUPAN = ("cancelada", "no_asistio")                # no generan conflicto de paciente (R4)


def fmt_fecha(iso: str) -> str:
    """AAAA-MM-DD -> DD-MM-AAAA"""
    return f"{iso[8:10]}-{iso[5:7]}-{iso[:4]}"


def fmt_dt(d: datetime) -> str:
    return d.strftime("%d-%m-%Y %H:%M")


def log_evento(s: Session, cupo_id: int, tipo: str, detalle: str, now: datetime, actor: str, oferta_id: int | None = None):
    s.add(OfertaEvento(cupo_id=cupo_id, oferta_id=oferta_id, tipo=tipo, detalle=detalle, ocurrido_en=now, actor=actor))


def esp_nombres(s: Session) -> dict[str, dict]:
    return {e.codigo: {"codigo": e.codigo, "nombre_oficial": e.nombre_oficial, "nombre_dataset": e.nombre_dataset}
            for e in s.query(Especialidad).all()}


MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]


def fecha_larga(iso: str) -> str:
    """AAAA-MM-DD -> '5 de octubre'"""
    return f"{int(iso[8:10])} de {MESES[int(iso[5:7]) - 1]}"


def lista_es(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " y " + items[-1] if items else ""


def dia_rel(d, now) -> str:
    """'hoy' / 'mañana' / 'el jueves 17'"""
    delta = (d.date() - now.date()).days
    if delta == 0:
        return "hoy"
    if delta == 1:
        return "mañana"
    return f"el {DIAS[d.weekday()]} {d.day}"


def hora(d) -> str:
    return d.strftime("%H:%M")


def plural(n: int, uno: str, otros: str) -> str:
    return f"{n} {uno if n == 1 else otros}"
