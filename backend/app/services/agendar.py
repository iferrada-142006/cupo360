"""Agendar hora: horas posibles, validación con mensajes claros y creación atómica (R4/R6 + cierre de espera)."""
from datetime import datetime, timedelta, date
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from .. import config
from ..db import lock_write
from ..errors import DomainError, NotFound, Conflict
from ..models import Cita, CitaEvento, Cupo, EsperaEntrada, Especialidad, Profesional, Paciente, Box, Centro, Catalogo
from . import agenda
from .common import hora, fecha_larga, dia_rel, DIAS, plural

FINALES_CUPO = ("recuperado", "expirado")


def _hm(s: str):
    h, m = s.split(":")
    return int(h) * 60 + int(m)


def en_horario(ini: datetime, dur: int) -> bool:
    if ini.weekday() not in config.DIAS_ATENCION:
        return False
    a, b = ini.hour * 60 + ini.minute, ini.hour * 60 + ini.minute + dur
    return any(_hm(x) <= a and b <= _hm(y) for x, y in config.HORARIO_ATENCION)


def slots_del_dia(d: date) -> list[datetime]:
    out = []
    if d.weekday() not in config.DIAS_ATENCION:
        return out
    for x, y in config.HORARIO_ATENCION:
        t = _hm(x)
        while t + config.SLOT_MIN <= _hm(y):
            out.append(datetime(d.year, d.month, d.day, t // 60, t % 60))
            t += config.SLOT_MIN
    return out


def profesionales(s: Session) -> list[dict]:
    """Profesional → box habitual (el más usado en la agenda; sin inventar datos)."""
    rows = s.execute(text("SELECT profesional_id, box, COUNT(*) n FROM citas GROUP BY profesional_id, box ORDER BY profesional_id, n DESC")).all()
    box = {}
    for p, b, _ in rows:
        box.setdefault(p, b)
    esp = {e.codigo: e.nombre_oficial for e in s.scalars(select(Especialidad))}
    return [{"id": p.id, "especialidad_codigo": p.especialidad_codigo, "especialidad": esp[p.especialidad_codigo], "centro_id": p.centro_id,
             "box": box.get(p.id)} for p in s.scalars(select(Profesional).order_by(Profesional.id))]


def _ocupados(s: Session, ini: datetime, fin: datetime):
    return s.scalars(select(Cita).where(Cita.estado != "cancelada", Cita.inicio < fin, Cita.fin > ini)).all()


def _cupos_vivos(s: Session, ini: datetime, fin: datetime):
    return s.scalars(select(Cupo).where(Cupo.estado.notin_(FINALES_CUPO), Cupo.inicio < fin, Cupo.fin > ini)).all()


def espera_info(s: Session, esp: str, centro: str) -> dict:
    r = s.execute(text("""SELECT COUNT(*) FROM lista_espera WHERE centro_id=:c AND especialidad_codigo=:e AND estado='vigente'"""), {"c": centro, "e": esp}).scalar()
    primera = s.execute(text("""SELECT paciente_id FROM lista_espera WHERE centro_id=:c AND especialidad_codigo=:e AND estado='vigente'
                                ORDER BY prioridad_rank, fecha_ingreso, paciente_id, id LIMIT 1"""), {"c": centro, "e": esp}).scalar()
    return {"n": r, "primera": primera}


def siguiente_libre(s: Session, now: datetime, *, box=None, prof=None, desde: datetime, dur=config.SLOT_MIN, centro="CEN-01") -> datetime | None:
    """Primer inicio libre (en horario, futuro) para ese box o profesional a partir de `desde` (hasta 14 días)."""
    d = desde.date()
    for _ in range(14):
        for t in slots_del_dia(d):
            if t < desde or t <= now:
                continue
            fin = t + timedelta(minutes=dur)
            oc = _ocupados(s, t, fin)
            if box and any(o.box == box and o.centro_id == centro for o in oc):
                continue
            if prof and any(o.profesional_id == prof for o in oc):
                continue
            return t
        d += timedelta(days=1)
    return None


def horas_posibles(s: Session, now: datetime, especialidad: str, desde: date, hasta: date, paciente_id: str | None = None, limite: int = 60) -> dict:
    profs = [p for p in profesionales(s) if p["especialidad_codigo"] == especialidad and p["box"]]
    if not profs:
        raise NotFound("La especialidad", especialidad)
    esp_nombre = profs[0]["especialidad"]
    out = []
    dur = config.SLOT_MIN
    for i in range((hasta - desde).days + 1):
        d = desde + timedelta(days=i)
        for t in slots_del_dia(d):
            if t <= now:
                continue
            fin = t + timedelta(minutes=dur)
            oc = _ocupados(s, t, fin)
            cupos = _cupos_vivos(s, t, fin)
            pac_ocupado = bool(paciente_id and any(o.paciente_id == paciente_id for o in oc))
            if pac_ocupado:
                continue
            for p in profs:
                if any(o.box == p["box"] or o.profesional_id == p["id"] for o in oc):
                    continue
                if any(c.profesional_id == p["id"] or c.box == p["box"] for c in cupos):
                    continue   # cupo liberado: se ofrece en orden desde Llamadas, no se agenda directo
                out.append({"inicio": t.isoformat(sep=" "), "fin": fin.isoformat(sep=" "), "profesional_id": p["id"], "box": p["box"],
                            "texto": f"{DIAS[t.weekday()].capitalize()} {t.day} de {fecha_larga_mes(t)} a las {hora(t)}, box {p['box']}"})
            if len(out) >= limite * 4:
                break
    out.sort(key=lambda x: (x["inicio"], x["profesional_id"]))
    out = out[:limite]
    centro = profs[0]["centro_id"]
    return {"especialidad_codigo": especialidad, "especialidad": esp_nombre, "centro_id": centro, "items": out,
            "espera": espera_info(s, especialidad, centro), "horario": horario_texto()}


def fecha_larga_mes(t: datetime) -> str:
    return fecha_larga(t.date().isoformat()).split(" de ")[1]


def horario_texto() -> str:
    return "Lunes a viernes, " + " y ".join(f"{a}–{b}" for a, b in config.HORARIO_ATENCION)


def _alt_msg(s, now, *, box=None, prof=None, inicio: datetime, centro):
    sig = siguiente_libre(s, now, box=box, prof=prof, desde=inicio, centro=centro)
    if not sig:
        return "", None
    cuando = f"a las {hora(sig)}" if sig.date() == inicio.date() else f"{dia_rel(sig, now)} a las {hora(sig)}"
    return f" La siguiente libre es {cuando}.", sig


def agendar(s: Session, *, paciente_id: str, profesional_id: str, inicio: datetime, actor: str, now: datetime,
            tipo_consulta_codigo: str = "1", box: str | None = None, motivo_espera: str | None = None) -> dict:
    lock_write(s)
    prof = s.get(Profesional, profesional_id)
    if not prof:
        raise NotFound("El profesional", profesional_id)
    if not s.get(Paciente, paciente_id):
        raise NotFound("La persona", paciente_id)
    box = box or next((p["box"] for p in profesionales(s) if p["id"] == profesional_id), None)
    dur = config.SLOT_MIN
    fin = inicio + timedelta(minutes=dur)
    if inicio <= now:
        sig = siguiente_libre(s, now, prof=profesional_id, desde=now)
        raise DomainError("hora_pasada", "Esa hora ya pasó." + (f" Elige una desde las {hora(sig)}." if sig and sig.date() == now.date() else ""),
                          status=409, alternativa=sig.isoformat(sep=" ") if sig else None)
    if not en_horario(inicio, dur):
        raise DomainError("sin_horario", f"Sin horario informado a esa hora. Atención: {horario_texto().lower()}.", status=409)
    for cu in _cupos_vivos(s, inicio, fin):
        if cu.profesional_id == profesional_id or cu.box == box:
            raise DomainError("cupo_liberado", "Esa hora quedó libre por una cancelación y se ofrece en orden a las personas que esperan. Ve a Llamadas para ofrecerla.",
                              status=409, cupo_id=cu.id)
    for o in _ocupados(s, inicio, fin):
        if o.centro_id == prof.centro_id and o.box == box:
            msg, sig = _alt_msg(s, now, box=box, inicio=inicio, centro=prof.centro_id)
            raise DomainError("conflicto_box", f"El box {box} ya está ocupado a esa hora.{msg}", status=409, alternativa=sig.isoformat(sep=" ") if sig else None)
        if o.profesional_id == profesional_id:
            msg, sig = _alt_msg(s, now, prof=profesional_id, inicio=inicio, centro=prof.centro_id)
            raise DomainError("conflicto_profesional", f"{profesional_id} ya tiene otra hora a esa hora.{msg}", status=409, alternativa=sig.isoformat(sep=" ") if sig else None)
        if o.paciente_id == paciente_id:
            esp = s.get(Especialidad, o.especialidad_codigo).nombre_oficial
            raise DomainError("conflicto_paciente", f"{paciente_id} ya tiene hora de {esp} a las {hora(o.inicio)}.", status=409, cita_id=o.id)
    # personas esperando esta especialidad: advertir si se usa una hora nunca antes usada sin ser alguien de la lista
    en_espera = s.scalars(select(EsperaEntrada).where(EsperaEntrada.paciente_id == paciente_id, EsperaEntrada.especialidad_codigo == prof.especialidad_codigo,
                                                      EsperaEntrada.centro_id == prof.centro_id, EsperaEntrada.estado == "vigente")
                          .order_by(EsperaEntrada.prioridad_rank, EsperaEntrada.fecha_ingreso, EsperaEntrada.id)).first()
    info = espera_info(s, prof.especialidad_codigo, prof.centro_id)
    otros = info["n"] - (1 if en_espera else 0)
    if otros > 0 and not en_espera and not motivo_espera:
        esp = s.get(Especialidad, prof.especialidad_codigo).nombre_oficial
        raise DomainError("hay_espera", f"Hay {plural(info['n'], 'persona esperando', 'personas esperando')} {esp}. La primera es {info['primera']}.",
                          status=409, espera=info)
    nota = "Cita creada desde Agendar hora" + (f" | Cierra la espera #{en_espera.id} de {paciente_id}" if en_espera else "")
    if motivo_espera:
        nota += f" | Se agendó sin usar la lista de espera. Motivo: {motivo_espera}"
    try:
        c = agenda.crear_cita(s, cita_id=None, inicio=inicio, duracion_min=dur, profesional_id=profesional_id, box=box, paciente_id=paciente_id,
                              tipo_consulta_codigo=tipo_consulta_codigo, actor=actor, now=now, nota=nota)
    except Conflict as e:
        msg, sig = _alt_msg(s, now, prof=profesional_id, inicio=inicio, centro=prof.centro_id)
        raise DomainError(e.code, f"Esa hora se ocupó mientras agendabas.{msg}", status=409, alternativa=sig.isoformat(sep=" ") if sig else None)
    cerro = None
    if en_espera:
        en_espera.estado, en_espera.cita_asignada_id = "asignada", c.id
        cerro = en_espera.id
    s.flush()
    return {"id": c.id, "estado": c.estado, "inicio": c.inicio.isoformat(sep=" "), "profesional_id": profesional_id, "box": box,
            "espera_cerrada_id": cerro, "resumen": f"{paciente_id}, {s.get(Especialidad, c.especialidad_codigo).nombre_oficial}, {dia_rel(inicio, now) if (inicio.date()-now.date()).days<2 else 'el ' + DIAS[inicio.weekday()] + ' ' + str(inicio.day)} a las {hora(inicio)}, box {box}, {profesional_id}"}
