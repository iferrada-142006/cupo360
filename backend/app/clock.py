"""Reloj de negocio centralizado e independiente de la fecha real del servidor.

Estado persistido en la tabla `reloj` (zona America/Santiago, hora local sin tz). Solo avanza.
Las pruebas pueden fijar el reloj con `set_now` en bases aisladas.
"""
from datetime import datetime, timedelta
from sqlalchemy.orm import Session
from . import config
from .errors import DomainError
from .models import Reloj


def now(s: Session) -> datetime:
    r = s.get(Reloj, 1)
    return r.ahora


def advance(s: Session, *, minutos: int | None = None, hasta: datetime | None = None) -> datetime:
    r = s.get(Reloj, 1)
    nuevo = r.ahora + timedelta(minutes=minutos) if minutos is not None else hasta
    if nuevo is None or nuevo <= r.ahora:
        raise DomainError("reloj_no_retrocede", "El reloj de demostración solo puede avanzar; no se permite retroceder ni quedar igual.")
    r.ahora = nuevo.replace(microsecond=0)
    return r.ahora


def set_now(s: Session, value: datetime):
    """Solo para pruebas / restauración explícita de la demo."""
    s.get(Reloj, 1).ahora = value.replace(microsecond=0)


def initial() -> datetime:
    return datetime.fromisoformat(config.REFERENCE_NOW)
