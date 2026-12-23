"""Llamadas: cola única (horas por llenar + citas por confirmar), tareas «Ahora te toca» y respuestas de confirmación."""
from datetime import datetime, timedelta
from types import SimpleNamespace
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from ..db import lock_write
from ..errors import DomainError, NotFound
from ..models import Cita, Cupo, Oferta, Recordatorio, Especialidad, Centro, Paciente
from . import agenda, risk, waitlist, esperar
from .common import dia_rel, hora, fecha_larga, plural, DIAS

RESULTADOS = {"vendra", "no_vendra", "no_contesta"}
PERSONAS_CITA_UTIL = 60  # minutos antes de la hora: plazo útil para ofrecerla a otra persona


def _cuando(d: datetime, now: datetime) -> str:
    rel = dia_rel(d, now)
    return f"{rel} a las {hora(d)}" if rel in ("hoy", "mañana") else f"{rel} a las {hora(d)}"


def _horas_restantes(inicio: datetime, now: datetime) -> str:
    mins = int((inicio - now).total_seconds() // 60)
    if mins < 60:
        return f"Quedan {mins} minutos para ofrecerla."
    h = mins // 60
    if h < 48:
        return f"Quedan {plural(h, 'hora', 'horas')} para ofrecerla."
    return f"Quedan {plural(h // 24, 'día', 'días')} para ofrecerla."


def _por_que(cand: list[dict], nombre_esp: str) -> str:
    """Motivo de orden en una frase, comparando con la siguiente persona elegible."""
    if not cand:
        return ""
    a = cand[0]
    base = f"Tiene prioridad {a['prioridad']} y espera desde el {fecha_larga(a['fecha_ingreso'])}."
    if len(cand) > 1:
        b = cand[1]
        if b["prioridad"] == a["prioridad"]:
            base += f" {b['paciente_id']} también es {b['prioridad']}, pero ingresó después, el {fecha_larga(b['fecha_ingreso'])}."
        else:
            base += f" {b['paciente_id']} sigue con prioridad {b['prioridad']}."
    return base


def _otros_motivo(c: dict) -> str:
    cod = c["motivo_codigo"]
    if cod == "otro_centro":
        return "Espera en el otro centro"
    if cod == "conflicto_horario":
        return f"Ya tiene otra hora a ese horario ({c['conflicto']})"
    if cod == "oferta_previa":
        return "Ya se le ofreció esta hora"
    if cod == "no_vigente":
        return "Ya tiene hora asignada"
    if cod == "oferta_pendiente":
        return "Es a quien se llama ahora"
    return c["motivo"]


def info_cupo(s: Session, cu: Cupo, now: datetime, esp_nombres: dict, completo=True) -> dict:
    """Una «hora por llenar». Usa una vista acotada de candidatos (consultas con LIMIT): el costo no crece con el tamaño de la lista de espera."""
    rc = waitlist.resumen_candidatos(s, cu, n_elegibles=4, max_excluidos=20, con_excluidos=completo)
    elegibles = rc["elegibles"]
    pend = s.scalars(select(Oferta).where(Oferta.cupo_id == cu.id, Oferta.estado == "pendiente")).first()
    previas = s.scalars(select(Oferta).where(Oferta.cupo_id == cu.id).order_by(Oferta.id)).all()
    pendiente_cand = ({"paciente_id": pend.paciente_id, "prioridad": pend.prioridad_snapshot, "fecha_ingreso": pend.fecha_ingreso_snapshot} if pend else None)
    cola_para_motivo = ([pendiente_cand] if pendiente_cand else []) + elegibles
    nombre = esp_nombres[cu.especialidad_codigo]
    persona = pend.paciente_id if pend else (elegibles[0]["paciente_id"] if elegibles else None)
    d = {
        "cupo_id": cu.id, "cita_origen_id": cu.cita_origen_id, "origen": cu.origen, "estado": cu.estado,
        "especialidad_codigo": cu.especialidad_codigo, "especialidad": nombre, "centro_id": cu.centro_id,
        "profesional_id": cu.profesional_id, "box": cu.box, "inicio": cu.inicio.isoformat(sep=" "), "fin": cu.fin.isoformat(sep=" "),
        "cuando": _cuando(cu.inicio, now), "minutos_restantes": int((cu.inicio - now).total_seconds() // 60),
        "titulo": f"{nombre}, {dia_rel(cu.inicio, now) if dia_rel(cu.inicio, now) in ('hoy', 'mañana') else dia_rel(cu.inicio, now)} a las {hora(cu.inicio)}, box {cu.box}",
        "plazo": _horas_restantes(cu.inicio, now),
        "personas_pueden": rc["n_elegibles"] + (1 if pendiente_cand else 0),
        "persona": persona, "oferta_pendiente": ({"id": pend.id, "paciente_id": pend.paciente_id, "generada_en": pend.generada_en.isoformat(sep=" "),
                                                  "prioridad": pend.prioridad_snapshot, "fecha_ingreso": pend.fecha_ingreso_snapshot} if pend else None),
        "por_que": _por_que(cola_para_motivo, nombre),
        "intentos": [{"paciente_id": o.paciente_id, "estado": o.estado, "respondida_en": o.respondida_en.isoformat(sep=" ") if o.respondida_en else None} for o in previas if o.estado != "pendiente"],
        "n_ofertas": len(previas),
    }
    if completo:
        sig = elegibles if pend else elegibles[1:]
        d["siguientes"] = [{"paciente_id": c["paciente_id"], "prioridad": c["prioridad"], "fecha_ingreso": c["fecha_ingreso"],
                            "razon": f"Prioridad {c['prioridad']}, espera desde el {fecha_larga(c['fecha_ingreso'])}."} for c in sig[:3]]
        d["no_pueden"] = [{"paciente_id": c["paciente_id"], "motivo": _otros_motivo(c), "codigo": c["motivo_codigo"]} for c in rc["excluidos"]]
        d["no_pueden_total"] = rc["n_excluidos"]   # la lista trae como máximo 20; este es el total real
        d["tipicas"] = esperar.llamadas_tipicas(s, cu.especialidad_codigo, nombre)
        if not persona:
            d["sin_nadie"] = ("Nadie de la lista de espera puede tomar esta hora." if not d["no_pueden"] else
                              "Nadie puede tomar esta hora: " + "; ".join(f"{x['paciente_id']}: {x['motivo'].lower()}" for x in d["no_pueden"][:3]) + ".")
    return d


def _cita_por_confirmar(c: Cita, rm: dict, ultimo: Recordatorio | None, intentos: int, now: datetime, esp: dict) -> dict:
    r = rm.get(c.paciente_id)
    marca = bool(r and r["marca_riesgo"])
    limite = c.inicio - timedelta(minutes=PERSONAS_CITA_UTIL)
    if marca and c.estado == "agendada":
        why = f"No ha confirmado. {r['frase']}"
    elif marca:
        why = f"Está confirmada, pero {r['frase'][0].lower() + r['frase'][1:]}"
    elif c.estado == "agendada":
        why = "Aún no ha confirmado."
    else:
        why = "Falta confirmar."
    return {"cita_id": c.id, "inicio": c.inicio.isoformat(sep=" "), "cuando": _cuando(c.inicio, now), "especialidad": esp[c.especialidad_codigo],
            "profesional_id": c.profesional_id, "box": c.box, "estado": c.estado, "marca_riesgo": marca, "motivo": why,
            "limite_util": limite.isoformat(sep=" ") if limite > now else None,
            "limite_texto": (f"Si avisa antes de las {hora(limite)}, alcanzas a ofrecer su hora." if limite > now and limite.date() == now.date()
                             else f"Si avisa antes de {_cuando(limite, now).replace('el ', 'del ', 1) if _cuando(limite, now).startswith('el ') else _cuando(limite, now)}, alcanzas a ofrecer su hora." if limite > now
                             else "Ya casi es la hora: si no viene, igual conviene saberlo."),
            "ultimo_intento": ({"en": ultimo.registrado_en.isoformat(sep=" "), "resultado": ultimo.resultado} if ultimo and ultimo.resultado == "no_contesta" else None),
            "intentos": intentos}


def por_confirmar(s: Session, now: datetime, dias: int = 2) -> dict:
    esp = {e.codigo: e.nombre_oficial for e in s.scalars(select(Especialidad))}
    rm = risk.risk_map(s, now)
    fin_ventana = datetime.combine((now + timedelta(days=dias - 1)).date(), datetime.max.time())
    citas = s.scalars(select(Cita).where(Cita.estado.in_(("agendada", "confirmada")), Cita.inicio > now).order_by(Cita.inicio, Cita.id)).all()
    ult: dict[str, Recordatorio] = {}
    cnt: dict[str, int] = {}
    ya_vendra: set[str] = set()
    for r in s.scalars(select(Recordatorio).where(Recordatorio.resultado.isnot(None)).order_by(Recordatorio.id)):
        ult[r.cita_id] = r
        cnt[r.cita_id] = cnt.get(r.cita_id, 0) + (1 if r.resultado == "no_contesta" else 0)
        if r.resultado == "vendra":
            ya_vendra.add(r.cita_id)
    cand = []
    for c in citas:
        marca = bool(rm.get(c.paciente_id) and rm[c.paciente_id]["marca_riesgo"])
        if c.estado == "confirmada" and not marca:
            continue
        if c.id in ya_vendra:
            continue
        cand.append(c)
    en_ventana = [c for c in cand if c.inicio <= fin_ventana]
    mas = len(cand) - len(en_ventana)
    grupos: dict[str, list[Cita]] = {}
    for c in en_ventana:
        grupos.setdefault(c.paciente_id, []).append(c)
    out = []
    for pac, cs in grupos.items():
        filas = [_cita_por_confirmar(c, rm, ult.get(c.id), cnt.get(c.id, 0), now, esp) for c in cs]
        marca = any(f["marca_riesgo"] for f in filas)
        n = len(cs)
        txt = None
        if n > 1:
            dias_t = []
            for c in sorted(cs, key=lambda c: c.inicio):
                d = dia_rel(c.inicio, now)
                if d not in dias_t:
                    dias_t.append(d)
            donde = dias_t[0] if len(dias_t) == 1 else f"{dias_t[0]} y {dias_t[-1]}" if len(dias_t) == 2 else f"{dias_t[0]} y {dias_t[-1]}"
            txt = f"Tiene {n} horas {'' if len(dias_t) == 1 else 'entre '}{donde}. Confírmalas todas juntas."
        out.append({"paciente_id": pac, "citas": filas, "marca_riesgo": marca, "texto_grupo": txt, "frase_historial": esperar.frase_historial(s, pac, now),
                    "proxima": cs[0].inicio.isoformat(sep=" ")})
    out.sort(key=lambda g: (not g["marca_riesgo"], g["proxima"], g["paciente_id"]))
    return {"items": out, "total_citas": sum(len(g["citas"]) for g in out), "mas_dias": mas}


def cola(s: Session, now: datetime, dias: int = 2) -> dict:
    esp = {e.codigo: e.nombre_oficial for e in s.scalars(select(Especialidad))}
    cupos = s.scalars(select(Cupo).where(Cupo.estado.in_(("disponible", "en_oferta", "sin_candidatos")), Cupo.inicio > now).order_by(Cupo.inicio, Cupo.id)).all()
    horas = [info_cupo(s, cu, now, esp) for cu in cupos]
    pc = por_confirmar(s, now, dias)
    return {"ahora": now.isoformat(sep=" "), "horas_por_llenar": horas, "por_confirmar": pc["items"], "por_confirmar_total_citas": pc["total_citas"],
            "por_confirmar_mas_dias": pc["mas_dias"], "contador": len(horas) + len(pc["items"]),
            "telefono": "Teléfono no disponible en la demostración"}


def contador(s: Session, now: datetime) -> int:
    n_cupos = s.scalar(select(func.count()).select_from(Cupo).where(Cupo.estado.in_(("disponible", "en_oferta", "sin_candidatos")), Cupo.inicio > now))
    return n_cupos + len(por_confirmar(s, now)["items"])


def tareas(s: Session, now: datetime, maximo: int = 3) -> dict:
    esp = {e.codigo: e.nombre_oficial for e in s.scalars(select(Especialidad))}
    rm = risk.risk_map(s, now)
    t = []
    for cu in s.scalars(select(Cupo).where(Cupo.estado.in_(("disponible", "en_oferta")), Cupo.inicio > now).order_by(Cupo.inicio)):
        info = info_cupo(s, cu, now, esp, completo=False)
        if not info["persona"]:
            continue
        t.append({"tipo": "ofrecer", "plazo_en": cu.inicio, "cupo_id": cu.id, "paciente_id": info["persona"], "boton": "Llamar", "ruta": f"#/llamadas?cupo={cu.id}",
                  "texto": f"Ofrece la hora de {esp[cu.especialidad_codigo]} de {dia_rel(cu.inicio, now)} a las {hora(cu.inicio)}. "
                           + ("Primera en la lista" if not info["oferta_pendiente"] else "Persona a quien llamar") + f": {info['persona']}.",
                  "plazo": info["plazo"], "razon": {"regla": "R3", "orden": [info["persona"]], "por_que": info["por_que"], "cupo_id": cu.id, "minutos_restantes": info["minutos_restantes"]}})
    pc = por_confirmar(s, now, dias=1)
    for g in pc["items"]:
        for f in g["citas"]:
            ini = datetime.fromisoformat(f["inicio"])
            lim = ini - timedelta(minutes=PERSONAS_CITA_UTIL)
            t.append({"tipo": "confirmar", "plazo_en": lim if lim > now else ini, "cita_id": f["cita_id"], "paciente_id": g["paciente_id"], "boton": "Llamar",
                      "ruta": f"#/llamadas?persona={g['paciente_id']}",
                      "texto": f"Confirma a {g['paciente_id']}. {f['motivo']} {f['limite_texto']}",
                      "plazo": f["limite_texto"], "razon": {"regla": "R7" if f["marca_riesgo"] else "sin_confirmar", "motivo": f["motivo"], "cita_id": f["cita_id"]}})
            break  # una tarea por persona
    for c in s.scalars(select(Cita).where(Cita.estado.in_(("agendada", "confirmada")), Cita.inicio <= now, func.substr(Cita.inicio, 1, 10) == now.date().isoformat())
                       .order_by(Cita.inicio)):
        t.append({"tipo": "registrar", "plazo_en": now - timedelta(minutes=1), "cita_id": c.id, "paciente_id": c.paciente_id, "boton": "Registrar", "ruta": f"#/hoy?cita={c.id}",
                  "texto": f"{c.paciente_id} tenía hora a las {hora(c.inicio)} y no se ha registrado si llegó.", "plazo": "Ya pasó la hora.",
                  "razon": {"regla": "R1", "motivo": "La hora ya comenzó y la cita sigue sin llegada registrada.", "cita_id": c.id}})
    orden_tipo = {"registrar": 0, "ofrecer": 1, "confirmar": 2}
    t.sort(key=lambda x: (x["plazo_en"], orden_tipo[x["tipo"]]))
    top = t[:maximo]
    for i, x in enumerate(top, 1):
        x["orden"] = i
        x["plazo_en"] = x["plazo_en"].isoformat(sep=" ")
    return {"ahora": now.isoformat(sep=" "), "items": top, "total": len(t)}


def registrar_confirmacion(s: Session, cita_ids: list[str], resultado: str, actor: str, now: datetime, motivo: str | None = None) -> dict:
    """Una llamada de confirmación → una operación: registra el resultado y actúa sobre cada cita."""
    lock_write(s)
    if resultado not in RESULTADOS:
        raise DomainError("resultado_invalido", f"Resultado inválido '{resultado}'. Válidos: {sorted(RESULTADOS)}.")
    if not cita_ids:
        raise DomainError("sin_citas", "Indica al menos una cita.")
    citas = []
    for cid in cita_ids:
        c = s.get(Cita, cid)
        if not c:
            raise NotFound("La cita", cid)
        citas.append(c)
    if len({c.paciente_id for c in citas}) != 1:
        raise DomainError("varias_personas", "Una llamada corresponde a una sola persona.")
    out, cupos = [], []
    for c in citas:
        if c.estado not in ("agendada", "confirmada") or c.inicio <= now:
            raise DomainError("sin_confirmacion", f"La cita {c.id} ya no se puede gestionar por llamada (estado {c.estado}).", status=409)
        s.add(Recordatorio(cita_id=c.id, paciente_id=c.paciente_id, registrado_en=now, actor=actor, canal="simulado", resultado=resultado,
                           nota={"vendra": "Dijo que vendrá", "no_vendra": "Avisó que no vendrá", "no_contesta": "No contestó"}[resultado]))
        r = {"cita_id": c.id, "resultado": resultado}
        if resultado == "vendra" and c.estado == "agendada":
            agenda.transicionar(s, c.id, "confirmada", actor, now, "Confirmada por llamada")
            r["estado"] = "confirmada"
        elif resultado == "no_vendra":
            tr = agenda.transicionar(s, c.id, "cancelada", actor, now, "Avisó por llamada que no vendrá", motivo or "no_lo_dijo")
            r.update(estado="cancelada", libera_cupo=tr["libera_cupo"], cupo_id=tr["cupo_id"], motivo_liberacion=tr.get("motivo"))
            if tr["cupo_id"]:
                cupos.append(tr["cupo_id"])
        out.append(r)
    sugerido = None
    if cupos:
        cu = s.get(Cupo, cupos[0])
        cand = waitlist.primer_elegible(s, cu)
        sugerido = {"cupo_id": cu.id, "paciente_id": cand["paciente_id"] if cand else None}
    return {"paciente_id": citas[0].paciente_id, "resultado": resultado, "citas": out, "cupos_liberados": cupos, "ofrecer_ahora": sugerido}
