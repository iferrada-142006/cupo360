"""Resumen para la jefa del centro (solo lectura): horas liberadas, recuperadas y perdidas, causas, cambio y dónde actuar."""
import csv
import io
from datetime import datetime, timedelta, date
from sqlalchemy import text, select
from sqlalchemy.orm import Session
from . import esperar
from .agenda import MOTIVOS_CANCELACION
from .common import fecha_larga, plural, MESES, DIAS

MIN_PORCENTAJE = 10  # con menos de 10 casos se muestra «3 de 5», no porcentaje


def periodo(now: datetime, alcance: str, desde: str | None, hasta: str | None) -> tuple[str, str, str]:
    if desde and hasta:
        return desde, hasta, f"Del {fecha_larga(desde)} al {fecha_larga(hasta)}"
    if alcance == "hoy":
        d = now.date().isoformat()
        return d, d, "Hoy"
    if alcance == "todo":
        return "0000-01-01", "9999-12-31", "Todo el período"
    lunes = now.date() - timedelta(days=now.weekday())
    return lunes.isoformat(), (lunes + timedelta(days=6)).isoformat(), "Esta semana"


def _x_de_y(n: int, d: int) -> str:
    if d == 0:
        return "—"
    return f"{n} de {d}" if d < MIN_PORCENTAJE else f"{round(100 * n / d)} %"


def resumen(s: Session, now: datetime, alcance="semana", desde=None, hasta=None) -> dict:
    d, h, etiqueta = periodo(now, alcance, desde, hasta)
    p = {"d": d, "h": h}
    esp = {r[0]: r[1] for r in s.execute(text("SELECT codigo, nombre_oficial FROM especialidades"))}
    cupos = s.execute(text("""SELECT u.id, u.cita_origen_id, u.especialidad_codigo, u.inicio, u.estado, u.origen, c.paciente_id, c.motivo_cancelacion,
                                     (SELECT COUNT(*) FROM oferta_eventos e WHERE e.cupo_id=u.id AND e.tipo='sin_candidatos') AS sin_cand,
                                     (SELECT COUNT(*) FROM ofertas o WHERE o.cupo_id=u.id) AS n_of
                              FROM cupos u JOIN citas c ON c.id=u.cita_origen_id WHERE substr(u.inicio,1,10) BETWEEN :d AND :h ORDER BY u.inicio"""), p).mappings().all()
    caso = lambda **k: k  # noqa
    liberadas = [caso(tipo="liberada", cupo_id=r["id"], cita_id=r["cita_origen_id"], especialidad=esp[r["especialidad_codigo"]], inicio=r["inicio"],
                      detalle=("Cancelada antes de empezar a usar Cupo360" if r["origen"] == "importada" else "Cancelada con anticipación"),
                      estado=r["estado"]) for r in cupos]
    recuperadas = [x for x in liberadas if x["estado"] == "recuperado"]
    por_ofrecer = [x for x in liberadas if x["estado"] in ("disponible", "en_oferta", "sin_candidatos")]
    expirados = [r for r in cupos if r["estado"] == "expirado"]
    sin_nadie = [r for r in expirados if r["sin_cand"]]
    vencidos = [r for r in expirados if not r["sin_cand"]]
    noshow = s.execute(text("""SELECT id, paciente_id, especialidad_codigo, inicio FROM citas WHERE estado='no_asistio' AND substr(inicio,1,10) BETWEEN :d AND :h ORDER BY inicio"""), p).mappings().all()
    tardias = s.execute(text("""SELECT id, paciente_id, especialidad_codigo, inicio, motivo_cancelacion FROM citas WHERE estado='cancelada' AND cancelada_en IS NOT NULL
                                AND (julianday(inicio)-julianday(cancelada_en))*1440 < 60 AND substr(inicio,1,10) BETWEEN :d AND :h ORDER BY inicio"""), p).mappings().all()
    perdidas = ([caso(tipo="perdida", cita_id=r["id"], especialidad=esp[r["especialidad_codigo"]], inicio=r["inicio"], detalle="No asistió") for r in noshow] +
                [caso(tipo="perdida", cita_id=r["id"], especialidad=esp[r["especialidad_codigo"]], inicio=r["inicio"], detalle="Canceló con menos de 1 hora") for r in tardias] +
                [caso(tipo="perdida", cupo_id=r["id"], cita_id=r["cita_origen_id"], especialidad=esp[r["especialidad_codigo"]], inicio=r["inicio"],
                      detalle="Se pasó la hora sin que nadie la tomara") for r in expirados])
    nl, nr, npf = len(liberadas), len(recuperadas), len(perdidas)
    if nl:
        frase = (f"Se {'liberó 1 hora' if nl == 1 else f'liberaron {nl} horas'} {'' if alcance == 'todo' else ('esta semana' if alcance == 'semana' else 'hoy')}. "
                 f"{'Se recuperó 1' if nr == 1 else f'Se recuperaron {nr}'} y quedan {len(por_ofrecer)} por ofrecer.").replace("  ", " ").replace(" .", ".")
    else:
        frase = "En este período no se liberó ninguna hora."
    motivos = s.execute(text("""SELECT COALESCE(motivo_cancelacion,'sin_dato') m, COUNT(*) n FROM citas WHERE estado='cancelada' AND substr(inicio,1,10) BETWEEN :d AND :h GROUP BY m ORDER BY n DESC"""), p).all()
    meses = []
    for r in s.execute(text("""SELECT substr(fecha,1,7) mes, SUM(estado_final='no_asistio') x, COUNT(*) n FROM historial_asistencia WHERE estado_final IN ('asistio','no_asistio') GROUP BY mes ORDER BY mes""")):
        meses.append({"mes": r[0], "etiqueta": MESES[int(r[0][5:]) - 1].capitalize(), "ausencias": int(r[1]), "resultados": r[2], "tasa": round(r[1] / r[2], 4),
                      "incompleto": r[0] in ("2026-06", "2026-12")})
    act = []
    for r in s.execute(text("""SELECT e.codigo, e.nombre_oficial,
        (SELECT COUNT(*) FROM cupos u WHERE u.especialidad_codigo=e.codigo AND u.estado IN ('disponible','en_oferta','sin_candidatos','expirado') AND substr(u.inicio,1,10) BETWEEN :d AND :h) sin_recuperar,
        (SELECT COUNT(*) FROM lista_espera w WHERE w.especialidad_codigo=e.codigo AND w.estado='vigente') esperando FROM especialidades e ORDER BY e.nombre_oficial"""), p):
        if r[2]:
            act.append({"especialidad": r[1], "especialidad_codigo": r[0], "sin_recuperar": r[2], "esperando": r[3],
                        "texto": f"{r[1]}: {plural(r[2], 'hora sin recuperar', 'horas sin recuperar')} y {plural(r[3], 'persona esperando', 'personas esperando')}."})
    return {
        "periodo": {"desde": d, "hasta": h, "alcance": alcance, "etiqueta": etiqueta}, "frase": frase,
        "cifras": {"liberadas": {"n": nl, "casos": liberadas, "nota": "Incluye cancelaciones anteriores al uso de Cupo360" if any(x["detalle"].startswith("Cancelada antes") for x in liberadas) else None},
                   "recuperadas": {"n": nr, "casos": recuperadas, "texto": _x_de_y(nr, nl)},
                   "perdidas": {"n": npf, "casos": perdidas},
                   "por_ofrecer": {"n": len(por_ofrecer), "casos": por_ofrecer}},
        "causas": {"inasistencias": len(noshow), "cancelaciones_tardias": len(tardias), "vencidas_sin_respuesta": len(vencidos), "sin_nadie": len(sin_nadie),
                   "motivos_cancelacion": [{"codigo": m, "etiqueta": MOTIVOS_CANCELACION.get(m, "Sin registro (antes de Cupo360)"), "n": n} for m, n in motivos]},
        "cambio": {"por_mes": meses, **esperar.tendencia(s, now)},
        "donde_actuar": act,
        "pocos_casos": nl < MIN_PORCENTAJE,
    }


def ofertas(s: Session, cupo_id=None, paciente_id=None, respuesta=None, desde=None, hasta=None, limit=200, offset=0) -> dict:
    w, p = ["1=1"], {"lim": limit, "off": offset}
    if cupo_id:
        w.append("o.cupo_id=:c"); p["c"] = cupo_id
    if paciente_id:
        w.append("o.paciente_id LIKE :p"); p["p"] = f"%{paciente_id.upper()}%"
    if respuesta:
        w.append("o.estado=:r"); p["r"] = respuesta
    if desde:
        w.append("substr(o.generada_en,1,10)>=:d"); p["d"] = desde
    if hasta:
        w.append("substr(o.generada_en,1,10)<=:h"); p["h"] = hasta
    rows = s.execute(text(f"""SELECT o.id, o.cupo_id, o.paciente_id, o.estado, o.generada_en, o.respondida_en, o.actor, sp.nombre_oficial AS especialidad, u.inicio AS hora_cupo
        FROM ofertas o JOIN cupos u ON u.id=o.cupo_id JOIN especialidades sp ON sp.codigo=u.especialidad_codigo
        WHERE {' AND '.join(w)} ORDER BY o.id DESC LIMIT :lim OFFSET :off"""), p).mappings().all()
    tot = s.execute(text(f"SELECT COUNT(*) FROM ofertas o WHERE {' AND '.join(w)}"), p).scalar()
    resp = {"aceptada": "Aceptó", "rechazada": "Rechazó", "no_contesta": "No contestó", "expirada": "Se pasó la hora", "pendiente": "Esperando respuesta", "invalidada": "No se pudo aplicar"}
    return {"total": tot, "items": [{**dict(r), "respuesta_texto": resp.get(r["estado"], r["estado"])} for r in rows]}


def ofertas_csv(s: Session, **kw) -> str:
    items = ofertas(s, limit=100000, **kw)["items"]
    b = io.StringIO()
    wr = csv.writer(b)
    wr.writerow(["oferta", "hora_ofrecida", "especialidad", "persona", "se_llamo_el", "respuesta", "respondio_el", "registrado_por"])
    for i in items:
        wr.writerow([i["id"], i["hora_cupo"], i["especialidad"], i["paciente_id"], i["generada_en"], i["respuesta_texto"], i["respondida_en"] or "", i["actor"]])
    return b.getvalue()


def que_pasaria(s: Session, de10: int) -> dict:
    """Una sola pregunta: de cada 10 horas liberadas, ¿cuántas recuperamos? → horas de atención al mes (cálculo con supuestos)."""
    de10 = max(0, min(10, de10))
    cancel = [r[0] for r in s.execute(text("""SELECT COUNT(*) FROM historial_asistencia WHERE estado_final='cancelada' AND substr(fecha,1,7) BETWEEN '2026-07' AND '2026-11' GROUP BY substr(fecha,1,7)"""))]
    prom = sum(cancel) / len(cancel) if cancel else 0
    horas = prom * de10 / 10 * 0.5
    return {"de_cada_10": de10, "horas_al_mes": round(horas, 1), "liberadas_al_mes": round(prom, 1),
            "texto": f"Si de cada 10 horas liberadas recuperamos {de10}, serían unas {round(horas, 1)} horas de atención más al mes.".replace(".", ",", 1) if False else
                     f"Si de cada 10 horas liberadas recuperamos {de10}, serían unas {str(round(horas, 1)).replace('.', ',')} horas de atención más al mes.",
            "aviso": "Es un cálculo con supuestos, no un resultado.",
            "supuestos": [f"Se liberan unas {round(prom)} horas al mes (promedio de cancelaciones de julio a noviembre en el historial).",
                          "Todas las cancelaciones se hicieron con 1 hora o más de anticipación.", "Cada hora dura 30 minutos."]}
