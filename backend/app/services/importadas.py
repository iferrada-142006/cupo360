"""Hallazgo 1: cancelaciones importadas (sin hora de cancelación) con inicio futuro respecto a la fecha de referencia.

Las citas canceladas del archivo original ya estaban canceladas al momento de la fecha de referencia (16-12-2026 12:00).
Si su inicio es al menos 60 min posterior a esa referencia, la cancelación ocurrió con >= 60 min de anticipación
(el instante real de cancelación fue ANTERIOR o igual a la referencia): por R2 liberan cupo.
Se guarda origen «importada» y el razonamiento en la bitácora. Idempotente.
"""
from datetime import timedelta
from sqlalchemy import select
from sqlalchemy.orm import Session
from .. import clock, config
from ..models import Cita, Cupo
from .common import log_evento, fmt_dt


def liberar_importadas(s: Session) -> int:
    ref = clock.initial()
    limite = ref + timedelta(minutes=config.MIN_RELEASE_MINUTES)
    con_cupo = set(s.scalars(select(Cupo.cita_origen_id)))
    n = 0
    for c in s.scalars(select(Cita).where(Cita.estado == "cancelada", Cita.cancelada_en.is_(None), Cita.inicio >= limite).order_by(Cita.inicio, Cita.id)):
        if c.id in con_cupo:
            continue
        cu = Cupo(cita_origen_id=c.id, centro_id=c.centro_id, especialidad_codigo=c.especialidad_codigo, profesional_id=c.profesional_id,
                  box=c.box, inicio=c.inicio, fin=c.fin, liberado_en=ref, estado="disponible", origen="importada")
        s.add(cu)
        s.flush()
        log_evento(s, cu.id, "cupo_liberado",
                   f"Cupo liberado por cancelación importada de {c.id}: ya estaba cancelada al {fmt_dt(ref)} (fecha de referencia) y la hora "
                   f"({fmt_dt(c.inicio)}) comienza al menos {config.MIN_RELEASE_MINUTES} min después, por lo que la cancelación fue con anticipación suficiente (R2). "
                   "Cancelada antes de empezar a usar Cupo360.", ref, "importacion")
        n += 1
    return n
