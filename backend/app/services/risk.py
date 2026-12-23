"""R7 — marca de riesgo de inasistencia (determinista, independiente de todo modelo estadístico).

Ventana: [referencia - 90 días, referencia], AMBOS límites incluidos, por fecha calendario.
Fuentes (sin duplicar): historial_asistencia (CSV) + citas operacionales en estado no_asistio.
Se deduplica por (paciente, fecha). NUNCA modifica la prioridad clínica.
"""
from datetime import datetime, timedelta
from sqlalchemy import text
from sqlalchemy.orm import Session
from .. import config
from .common import fecha_larga, lista_es


def _window(now: datetime):
    ref = now.date()
    return (ref - timedelta(days=config.RISK_WINDOW_DAYS)).isoformat(), ref.isoformat()


def risk_map(s: Session, now: datetime, paciente: str | None = None) -> dict[str, dict]:
    ini, fin = _window(now)
    flt_h = "AND paciente_id = :p" if paciente else ""
    flt_c = "AND paciente_id = :p" if paciente else ""
    params = {"ini": ini, "fin": fin, "p": paciente}
    rows = s.execute(text(f"""
        SELECT paciente_id, fecha, 'historial' AS fuente FROM historial_asistencia
          WHERE estado_final = 'no_asistio' AND fecha BETWEEN :ini AND :fin {flt_h}
        UNION ALL
        SELECT paciente_id, substr(inicio, 1, 10), 'agenda' FROM citas
          WHERE estado = 'no_asistio' AND substr(inicio, 1, 10) BETWEEN :ini AND :fin {flt_c}
        """), params).all()
    out: dict[str, dict] = {}
    seen = set()
    for p, f, src in rows:
        if (p, f) in seen:
            continue
        seen.add((p, f))
        o = out.setdefault(p, {"paciente_id": p, "inasistencias": 0, "fechas": [], "fuentes": set()})
        o["inasistencias"] += 1
        o["fechas"].append(f)
        o["fuentes"].add(src)
    for o in out.values():
        o["fechas"].sort()
        o["fuentes"] = sorted(o["fuentes"])
        o["marca_riesgo"] = o["inasistencias"] >= config.RISK_MIN_NOSHOWS
        o["ventana"] = {"desde": ini, "hasta": fin, "limites_incluidos": True}
        o["explicacion"] = _explain(o)
        o["frase"] = frase(o["inasistencias"], o["fechas"])
    return out


def frase(n: int, fechas: list[str]) -> str:
    """Texto para personas: «Faltó 2 veces en los últimos 90 días: 5 de octubre y 20 de noviembre»."""
    if not n:
        return f"No faltó a ninguna hora en los últimos {config.RISK_WINDOW_DAYS} días."
    veces = "1 vez" if n == 1 else f"{n} veces"
    return f"Faltó {veces} en los últimos {config.RISK_WINDOW_DAYS} días: {lista_es([fecha_larga(f) for f in fechas])}."


def _explain(o):
    n = o["inasistencias"]
    base = f"{n} inasistencia{'s' if n != 1 else ''} en los últimos {config.RISK_WINDOW_DAYS} días ({', '.join(o['fechas'])})"
    return base + (f"; umbral R7: {config.RISK_MIN_NOSHOWS} o más → con marca de riesgo." if o["marca_riesgo"]
                   else f"; por debajo del umbral R7 ({config.RISK_MIN_NOSHOWS}) → sin marca.")


def risk_for(s: Session, paciente: str, now: datetime) -> dict:
    ini, fin = _window(now)
    return risk_map(s, now, paciente).get(paciente) or {
        "paciente_id": paciente, "inasistencias": 0, "fechas": [], "fuentes": [], "marca_riesgo": False,
        "ventana": {"desde": ini, "hasta": fin, "limites_incluidos": True},
        "explicacion": f"Sin inasistencias en los últimos {config.RISK_WINDOW_DAYS} días; sin marca.",
        "frase": frase(0, [])}
