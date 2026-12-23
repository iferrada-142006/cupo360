"""Agenda: R1 (transiciones), R2 (liberación de cupos), R6 (integridad de agenda)."""
from datetime import datetime, timedelta
from sqlalchemy import select, func, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from .. import config
from ..db import lock_write
from ..errors import DomainError, NotFound, Conflict
from ..models import Cita, CitaEvento, Cupo, Profesional, Box, Paciente
from .common import log_evento, fmt_dt

TRANSICIONES = {
    "agendada": {"confirmada", "cancelada", "no_asistio"},
    "confirmada": {"llego", "cancelada", "no_asistio"},
    "llego": {"atendida"},
    "atendida": set(), "cancelada": set(), "no_asistio": set(),   # terminales
}
TERMINALES = {"atendida", "cancelada", "no_asistio"}
ETIQUETA = {"confirmada": "Confirmar", "llego": "Registrar llegada", "atendida": "Registrar atención",
            "cancelada": "Cancelar", "no_asistio": "Registrar inasistencia"}


MOTIVOS_CANCELACION = {
    "enfermedad": "Enfermedad", "trabajo_estudio": "Trabajo o estudio", "transporte": "Transporte",
    "ya_se_atendio": "Ya se atendió", "error_agenda": "Error de agenda", "otro": "Otro", "no_lo_dijo": "No lo dijo"}


def acciones_ui(c: Cita, now: datetime) -> dict:
    """Tabla única de acciones de un clic (principal + secundaria) según estado y momento."""
    mismo_dia = c.inicio.date() == now.date()
    ya_empezo = now >= c.inicio
    P = lambda a, e: {"accion": a, "etiqueta": e}  # noqa
    if c.estado in ("agendada", "confirmada") and ya_empezo and not mismo_dia:
        # Hallazgo 4: «Llegó» solo existe el mismo día; una hora de un día anterior sin resolver solo admite registrar la inasistencia.
        return {"principal": P("no_asistio", "No asistió"), "secundaria": None}
    if c.estado == "agendada":
        if ya_empezo:
            return {"principal": P("llego", "Llegó"), "secundaria": P("no_asistio", "No asistió")}
        if mismo_dia:
            return {"principal": P("llego", "Llegó"), "secundaria": P("cancelar", "Cancelar"), "tambien": P("confirmar", "Confirmar")}
        if c.inicio.date() - now.date() == timedelta(days=1):
            return {"principal": P("confirmar", "Confirmar"), "secundaria": P("cancelar", "Cancelar")}
        return {"principal": P("confirmar", "Confirmar"), "secundaria": P("cancelar", "Cancelar")}
    if c.estado == "confirmada":
        if ya_empezo:
            return {"principal": P("llego", "Llegó"), "secundaria": P("no_asistio", "No asistió")}
        if mismo_dia:
            return {"principal": P("llego", "Llegó"), "secundaria": P("cancelar", "Cancelar")}
        return {"principal": None, "secundaria": P("cancelar", "Cancelar")}
    if c.estado == "llego":
        return {"principal": P("atendida", "Atendida"), "secundaria": None}
    return {"principal": P("ver", "Ver detalle"), "secundaria": None}


def acciones_disponibles(c: Cita, now: datetime) -> list[dict]:
    """Acciones que la UI puede mostrar: R1 + condiciones temporales."""
    out = []
    for nuevo in ("confirmada", "llego", "atendida", "cancelada", "no_asistio"):
        if nuevo not in TRANSICIONES[c.estado]:
            continue
        if nuevo == "no_asistio" and now < c.inicio:
            continue
        if nuevo == "cancelada" and now >= c.inicio:
            continue
        if nuevo == "llego" and c.inicio.date() != now.date():
            continue
        out.append({"estado": nuevo, "etiqueta": ETIQUETA[nuevo]})
    return out


def evaluar_liberacion(inicio: datetime, ahora: datetime) -> dict:
    """R2: libera cupo solo si faltan >= 60 minutos (60 libera; 59 no)."""
    mins = int((inicio - ahora).total_seconds() // 60)
    libera = mins >= config.MIN_RELEASE_MINUTES
    return {"minutos_anticipacion": mins, "libera_cupo": libera,
            "motivo": (f"Faltan {mins} min (mínimo {config.MIN_RELEASE_MINUTES}): la cancelación libera el cupo." if libera
                       else f"Faltan {mins} min (mínimo {config.MIN_RELEASE_MINUTES}): la cancelación NO libera cupo.")}


def get_cita(s: Session, cita_id: str) -> Cita:
    c = s.get(Cita, cita_id)
    if not c:
        raise NotFound("La cita", cita_id)
    return c


def transicionar(s: Session, cita_id: str, nuevo: str, actor: str, now: datetime, nota: str | None = None, motivo: str | None = None) -> dict:
    lock_write(s)
    if motivo is not None and motivo not in MOTIVOS_CANCELACION:
        raise DomainError("motivo_invalido", f"Motivo de cancelación inválido '{motivo}'.", validos=sorted(MOTIVOS_CANCELACION))
    c = get_cita(s, cita_id)
    anterior = c.estado
    if nuevo not in TRANSICIONES:
        raise DomainError("estado_invalido", f"Estado desconocido '{nuevo}'.")
    if nuevo not in TRANSICIONES[anterior]:
        raise DomainError("transicion_invalida",
                          f"Transición no permitida: {anterior} → {nuevo}."
                          + (" El estado actual es terminal." if anterior in TERMINALES else ""),
                          estado_actual=anterior, permitidas=sorted(TRANSICIONES[anterior]))
    if nuevo == "no_asistio" and now < c.inicio:
        raise DomainError("inasistencia_anticipada",
                          f"No se puede registrar inasistencia antes de la hora de inicio ({fmt_dt(c.inicio)}); la hora actual es {fmt_dt(now)}.")
    if nuevo == "llego" and c.inicio.date() != now.date():
        raise DomainError("llegada_otro_dia", f"Solo se registra la llegada el mismo día de la hora ({fmt_dt(c.inicio)}); hoy es {now:%d-%m-%Y}.")
    res: dict = {"cita_id": cita_id, "estado_anterior": anterior, "estado_nuevo": nuevo, "libera_cupo": False, "cupo_id": None}
    if nuevo == "cancelada":
        if now >= c.inicio:
            raise DomainError("cancelacion_tardia", "La cita ya comenzó: no se puede cancelar; registre inasistencia si corresponde.")
        ev = evaluar_liberacion(c.inicio, now)
        res.update(ev)
        c.cancelada_en = now
        c.motivo_cancelacion = motivo or "no_lo_dijo"
        nota = (nota + " | " if nota else "") + f"Motivo: {MOTIVOS_CANCELACION[c.motivo_cancelacion]} | " + ev["motivo"]
    c.estado = nuevo
    s.add(CitaEvento(cita_id=cita_id, estado_anterior=anterior, estado_nuevo=nuevo, ocurrido_en=now, actor=actor, nota=nota))
    if nuevo == "cancelada" and res["libera_cupo"]:
        cupo = Cupo(cita_origen_id=c.id, centro_id=c.centro_id, especialidad_codigo=c.especialidad_codigo,
                    profesional_id=c.profesional_id, box=c.box, inicio=c.inicio, fin=c.fin, liberado_en=now, estado="disponible")
        s.add(cupo)
        s.flush()
        log_evento(s, cupo.id, "cupo_liberado", f"Cupo liberado por cancelación de {c.id}. {res['motivo']}", now, actor)
        res["cupo_id"] = cupo.id
    s.flush()
    return res


def registrar_llegada(s: Session, cita_id: str, actor: str, now: datetime) -> dict:
    """«Llegó» en un clic: si la cita está agendada registra confirmada + llego como dos transiciones en una sola operación."""
    lock_write(s)
    c = get_cita(s, cita_id)
    pasos = []
    if c.estado == "llego":
        return {"cita_id": cita_id, "estado_nuevo": "llego", "transiciones": [], "repetida": True}
    if c.estado == "agendada":
        pasos.append(transicionar(s, cita_id, "confirmada", actor, now, "Confirmada al registrar la llegada"))
    pasos.append(transicionar(s, cita_id, "llego", actor, now))
    return {"cita_id": cita_id, "estado_nuevo": "llego", "transiciones": [(p["estado_anterior"], p["estado_nuevo"]) for p in pasos], "repetida": False}


def verificar_solapes(s: Session, *, centro_id, box, profesional_id, paciente_id, inicio, fin, excluir: str | None = None):
    """R6: intervalos [inicio, fin). Dos citas consecutivas NO se solapan. Las canceladas no ocupan capacidad."""
    q = select(Cita).where(Cita.estado != "cancelada", Cita.inicio < fin, Cita.fin > inicio)
    if excluir:
        q = q.where(Cita.id != excluir)
    for o in s.scalars(q):
        if o.centro_id == centro_id and o.box == box:
            raise Conflict("conflicto_box", f"El box {box} ya está ocupado por {o.id} ({fmt_dt(o.inicio)}–{o.fin:%H:%M}).")
        if o.profesional_id == profesional_id:
            raise Conflict("conflicto_profesional", f"El profesional {profesional_id} ya tiene la cita {o.id} en ese horario.")
        if o.paciente_id == paciente_id:
            raise Conflict("conflicto_paciente", f"El paciente {paciente_id} ya tiene la cita {o.id} en ese horario.")


def crear_cita(s: Session, *, cita_id: str | None, inicio: datetime, duracion_min: int, profesional_id: str, box: str,
               paciente_id: str, tipo_consulta_codigo: str, actor: str, now: datetime, estado: str = "agendada",
               origen: str = "agenda_original", cita_original_id=None, oferta_id=None, nota=None) -> Cita:
    """Crea una cita validando R6 dentro de la transacción de escritura en curso."""
    prof = s.get(Profesional, profesional_id)
    if not prof:
        raise NotFound("El profesional", profesional_id)
    if not s.get(Box, (prof.centro_id, box)):
        raise NotFound("El box", box)
    if not s.get(Paciente, paciente_id):
        raise NotFound("El paciente", paciente_id)
    if duracion_min <= 0:
        raise DomainError("duracion_invalida", "La duración debe ser positiva.")
    fin = inicio + timedelta(minutes=duracion_min)
    verificar_solapes(s, centro_id=prof.centro_id, box=box, profesional_id=profesional_id, paciente_id=paciente_id, inicio=inicio, fin=fin)
    if cita_id is None:
        if origen == "reemplazo":
            n = s.scalar(select(func.count()).select_from(Cita).where(Cita.origen == "reemplazo")) + 1
            cita_id = f"CIT-R{n:04d}"
        else:
            n = s.scalar(select(func.count()).select_from(Cita).where(Cita.origen == "agenda_original", Cita.id.like("CIT-N%"))) + 1
            cita_id = f"CIT-N{n:04d}"
    c = Cita(id=cita_id, centro_id=prof.centro_id, inicio=inicio, fin=fin, duracion_min=duracion_min, profesional_id=profesional_id,
             box=box, especialidad_codigo=prof.especialidad_codigo, tipo_consulta_codigo=tipo_consulta_codigo, paciente_id=paciente_id,
             estado=estado, origen=origen, cita_original_id=cita_original_id, oferta_id=oferta_id, creada_en=now)
    s.add(c)
    try:
        s.flush()
    except IntegrityError as e:  # respaldo: triggers R6 / unicidad en la BD
        raise Conflict("conflicto_agenda", f"La base de datos rechazó la cita: {e.orig}") from e
    s.add(CitaEvento(cita_id=c.id, estado_anterior=None, estado_nuevo=estado, ocurrido_en=now, actor=actor, nota=nota or "Cita creada"))
    return c
