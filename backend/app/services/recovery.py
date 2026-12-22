"""R5 — recuperación de cupos: ofertas, respuestas, avance automático y aceptación atómica.

Cada función de escritura toma el bloqueo de escritura de SQLite al inicio (serializa carreras) y corre
dentro de UNA transacción que gestiona el llamador (commit/rollback). Los fallos "blandos" (la aceptación ya no es
válida, cupo expirado, etc.) devuelven `error_code` y SE PERSISTEN, para no perder la bitácora.
"""
from datetime import datetime
from sqlalchemy import select
from sqlalchemy.orm import Session
from ..db import lock_write
from ..errors import DomainError, NotFound, Conflict
from ..models import Cupo, Oferta, EsperaEntrada, Cita, CitaEvento, Especialidad
from . import waitlist, agenda
from .common import log_evento, fmt_dt

RESPUESTAS = {"acepta", "rechaza", "no_contesta"}


def get_cupo(s: Session, cupo_id: int) -> Cupo:
    c = s.get(Cupo, cupo_id)
    if not c:
        raise NotFound("El cupo", cupo_id)
    return c


def expirar_vencidos(s: Session, now: datetime) -> int:
    """Cupos cuyo inicio ya pasó y no fueron recuperados → 'expirado'. No inventa respuestas de pacientes."""
    n = 0
    for c in s.scalars(select(Cupo).where(Cupo.estado.in_(("disponible", "en_oferta", "sin_candidatos")), Cupo.inicio <= now)).all():
        for o in s.scalars(select(Oferta).where(Oferta.cupo_id == c.id, Oferta.estado == "pendiente")).all():
            o.estado = "expirada"
            log_evento(s, c.id, "oferta_expirada", f"Oferta #{o.id} expiró sin respuesta: el cupo comenzó a las {fmt_dt(c.inicio)}.", now, "sistema", o.id)
        c.estado = "expirado"
        log_evento(s, c.id, "cupo_expirado", f"El cupo expiró (inicio {fmt_dt(c.inicio)} ≤ hora actual {fmt_dt(now)}).", now, "sistema")
        n += 1
    return n


def hay_vencidos(s: Session, now: datetime) -> bool:
    return s.scalar(select(Cupo.id).where(Cupo.estado.in_(("disponible", "en_oferta", "sin_candidatos")), Cupo.inicio <= now).limit(1)) is not None


def _siguiente(s: Session, cupo: Cupo, actor: str, now: datetime) -> Oferta | None:
    cand = waitlist.primer_elegible(s, cupo)
    if not cand:
        cupo.estado = "sin_candidatos"
        log_evento(s, cupo.id, "sin_candidatos", "No quedan candidatos elegibles para este cupo.", now, actor)
        return None
    pos = waitlist.posicion_en_cola(s, cand, cupo.especialidad_codigo)
    esp = s.get(Especialidad, cupo.especialidad_codigo).nombre_oficial
    n_prev = s.query(Oferta).filter(Oferta.cupo_id == cupo.id).count()
    expl = waitlist.explicar(cand, pos, esp, cupo.centro_id)
    o = Oferta(cupo_id=cupo.id, espera_id=cand["id"], paciente_id=cand["paciente_id"], estado="pendiente", generada_en=now, actor=actor,
               prioridad_snapshot=cand["prioridad"], fecha_ingreso_snapshot=cand["fecha_ingreso"], posicion_cola=pos,
               posicion_candidatos=1, explicacion=expl)
    s.add(o)
    s.flush()
    cupo.estado = "en_oferta"
    log_evento(s, cupo.id, "oferta_generada", f"Oferta #{o.id} para {o.paciente_id} (#{n_prev + 1} de este cupo). {expl}", now, actor, o.id)
    return o


def iniciar(s: Session, cupo_id: int, actor: str, now: datetime) -> dict:
    lock_write(s)
    expirar_vencidos(s, now)
    cupo = get_cupo(s, cupo_id)
    if cupo.estado == "expirado":
        return {"error_code": "cupo_expirado", "message": "El cupo ya comenzó o expiró: no se puede ofrecer.", "cupo_id": cupo_id}
    if cupo.estado == "recuperado":
        raise Conflict("cupo_recuperado", "El cupo ya fue recuperado.")
    if cupo.estado == "en_oferta":
        raise Conflict("oferta_pendiente", "El cupo ya tiene una oferta pendiente; registre su respuesta.")
    o = _siguiente(s, cupo, actor, now)
    return {"cupo_id": cupo.id, "estado_cupo": cupo.estado, "oferta_id": o.id if o else None,
            "mensaje": o.explicacion if o else "No hay candidatos elegibles para este cupo."}


def responder(s: Session, oferta_id: int, respuesta: str, actor: str, now: datetime) -> dict:
    lock_write(s)
    if respuesta not in RESPUESTAS:
        raise DomainError("respuesta_invalida", f"Respuesta inválida '{respuesta}'. Válidas: {sorted(RESPUESTAS)}.")
    expirar_vencidos(s, now)
    o = s.get(Oferta, oferta_id)
    if not o:
        raise NotFound("La oferta", oferta_id)
    cupo = s.get(Cupo, o.cupo_id)
    if o.estado != "pendiente":
        if o.estado == "expirada":
            return {"error_code": "cupo_expirado", "message": "La oferta expiró porque el cupo ya comenzó.", "oferta_id": oferta_id}
        raise Conflict("oferta_ya_resuelta", f"La oferta #{oferta_id} ya fue resuelta ({o.estado}); no admite otra respuesta.")

    o.respuesta, o.respondida_en = respuesta, now
    if respuesta in ("rechaza", "no_contesta"):
        o.estado = "rechazada" if respuesta == "rechaza" else "no_contesta"
        log_evento(s, cupo.id, f"oferta_{respuesta}", f"{o.paciente_id} respondió '{respuesta}' a la oferta #{o.id}.", now, actor, o.id)
        sig = _siguiente(s, cupo, actor, now)
        return {"oferta_id": o.id, "estado_oferta": o.estado, "siguiente_oferta_id": sig.id if sig else None,
                "siguiente_paciente": sig.paciente_id if sig else None, "estado_cupo": cupo.estado}

    # --- acepta: revalidar elegibilidad y disponibilidad ---
    motivo = None
    if cupo.estado != "en_oferta":
        motivo = f"El cupo ya no está disponible (estado: {cupo.estado})."
    elif now >= cupo.inicio:
        motivo = "El cupo ya comenzó."
    else:
        motivo = waitlist.revalidar(s, o, cupo)
    if motivo is None:
        orig = s.get(Cita, cupo.cita_origen_id)
        if orig.estado != "cancelada":
            motivo = "La cita original ya no está cancelada."
    if motivo is not None:
        o.estado = "invalidada"
        log_evento(s, cupo.id, "aceptacion_invalidada", f"Aceptación de {o.paciente_id} no aplicada en la oferta #{o.id}: {motivo}", now, actor, o.id)
        sig = _siguiente(s, cupo, actor, now) if cupo.estado == "en_oferta" else None
        return {"error_code": "aceptacion_invalida", "message": motivo, "oferta_id": o.id, "estado_oferta": o.estado,
                "siguiente_oferta_id": sig.id if sig else None, "estado_cupo": cupo.estado}

    o.estado = "aceptada"
    orig = s.get(Cita, cupo.cita_origen_id)
    nueva = agenda.crear_cita(s, cita_id=None, inicio=cupo.inicio, duracion_min=orig.duracion_min, profesional_id=cupo.profesional_id,
                              box=cupo.box, paciente_id=o.paciente_id, tipo_consulta_codigo=orig.tipo_consulta_codigo, actor=actor, now=now,
                              estado="confirmada", origen="reemplazo", cita_original_id=orig.id, oferta_id=o.id,
                              nota=f"Cita de reemplazo de {orig.id}; confirmada porque la aceptación explícita de la oferta #{o.id} acredita la confirmación.")
    e = s.get(EsperaEntrada, o.espera_id)
    e.estado, e.cita_asignada_id = "asignada", nueva.id
    cupo.estado, cupo.cita_reemplazo_id = "recuperado", nueva.id
    log_evento(s, cupo.id, "oferta_aceptada", f"{o.paciente_id} aceptó la oferta #{o.id}. Se creó {nueva.id} (reemplazo de {orig.id}); {orig.id} permanece cancelada.", now, actor, o.id)
    return {"oferta_id": o.id, "estado_oferta": "aceptada", "cita_nueva_id": nueva.id, "cita_original_id": orig.id, "estado_cupo": "recuperado"}
