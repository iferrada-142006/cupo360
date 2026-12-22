"""Cupo360 Lab — análisis descriptivo, estimación Beta-Binomial exploratoria y validación temporal.
EXPLORATORIO, datos ficticios; no es un modelo clínicamente validado. No altera R3/R4/R7."""
from collections import Counter, defaultdict
from datetime import datetime
from sqlalchemy import select
from sqlalchemy.orm import Session
from ..models import HistorialAsistencia
from ..services import risk
from .stats import beta_ppf

ETIQUETA = ("Análisis exploratorio con datos ficticios. No constituye un modelo clínicamente validado.")
K_SENS = (5, 10, 20)
INFO_MIN = 3  # menos de 3 observaciones → advertencia de información insuficiente


def _hist(s: Session, ref: str):
    return [(r.paciente_id, r.fecha, r.estado_final) for r in s.scalars(select(HistorialAsistencia)) if r.fecha <= ref]


def _rate(x, n):
    return None if not n else x / n


def descriptivo(s: Session, now: datetime) -> dict:
    ref = now.date().isoformat()
    h = _hist(s, ref)
    cnt = Counter(e for _, _, e in h)
    a, ns, c = cnt["asistio"], cnt["no_asistio"], cnt["cancelada"]
    por_mes = defaultdict(Counter)
    for _, f, e in h:
        por_mes[f[:7]][e] += 1
    meses = [{"mes": m, "asistio": v["asistio"], "no_asistio": v["no_asistio"], "cancelada": v["cancelada"],
              "tasa_inasistencia": _rate(v["no_asistio"], v["asistio"] + v["no_asistio"])} for m, v in sorted(por_mes.items())]
    ns_pac = Counter(p for p, _, e in h if e == "no_asistio")
    pacs = {p for p, _, _ in h}
    dist = Counter(min(ns_pac.get(p, 0), 4) for p in pacs)
    rm = risk.risk_map(s, now)
    return {
        "etiqueta": ETIQUETA, "fuente": "historial_asistencia.csv", "fecha_referencia": ref,
        "total_registros": len(h), "pacientes_distintos": len(pacs), "asistencias": a, "inasistencias": ns, "cancelaciones": c,
        "tasa_inasistencia": {"valor": _rate(ns, a + ns), "numerador": ns, "denominador": a + ns,
                              "formula": "no_asistio / (asistio + no_asistio); las cancelaciones se informan aparte"},
        "nota_tasa": "Esta tasa observada NO es el ~20 % de horas perdidas del enunciado, que incluye cancelaciones y es otro concepto.",
        "perdida_incl_cancelaciones": {"valor": _rate(ns + c, len(h)), "numerador": ns + c, "denominador": len(h)},
        "por_mes": meses,
        "frecuencia_por_paciente": [{"inasistencias": ("4 o más" if k == 4 else str(k)), "pacientes": dist.get(k, 0)} for k in range(5)],
        "pacientes_r7": sum(1 for v in rm.values() if v["marca_riesgo"]),
        "nota_r7": "Pacientes con marca R7 (≥2 inasistencias en 90 días, historial + operación). Regla determinista, independiente del modelo bayesiano.",
        "variables_no_disponibles": "El historial no incluye especialidad, profesional ni tipo de paciente; no se hacen cruces por esas variables.",
    }


def _prior(h, k):
    ok = [e for _, _, e in h if e in ("asistio", "no_asistio")]
    m = sum(1 for e in ok if e == "no_asistio") / len(ok) if ok else 0.0
    return m, m * k, (1 - m) * k


def _post(x, n, al, be):
    a, b = al + x, be + n - x
    return {"media": a / (a + b), "ic95": [beta_ppf(0.025, a, b), beta_ppf(0.975, a, b)], "alpha": a, "beta": b}


def bayes(s: Session, now: datetime, k: float = 10, limit: int = 500) -> dict:
    ref = now.date().isoformat()
    h = _hist(s, ref)
    m, al, be = _prior(h, k)
    xs, ns = Counter(), Counter()
    for p, _, e in h:
        if e in ("asistio", "no_asistio"):
            ns[p] += 1
            xs[p] += e == "no_asistio"
    sens = {kk: _prior(h, kk) for kk in K_SENS}
    rm = risk.risk_map(s, now)
    items = []
    for p in ns:
        post = _post(xs[p], ns[p], al, be)
        items.append({"paciente_id": p, "n": ns[p], "x": xs[p], "tasa_empirica": xs[p] / ns[p], "media_posterior": post["media"],
                      "ic95": post["ic95"], "info_insuficiente": ns[p] < INFO_MIN,
                      "advertencia": f"Solo {ns[p]} observación(es): estimación muy influida por la previa." if ns[p] < INFO_MIN else None,
                      "marca_r7": bool(rm.get(p, {}).get("marca_riesgo")),
                      "sensibilidad": {str(kk): _post(xs[p], ns[p], a2, b2)["media"] for kk, (_, a2, b2) in sens.items()}})
    items.sort(key=lambda r: (-r["media_posterior"], r["paciente_id"]))
    return {
        "etiqueta": ETIQUETA, "modelo": "Beta-Binomial", "fecha_referencia": ref,
        "previa": {"media_m": m, "k": k, "alpha": al, "beta": be, "origen": "m = tasa global de no_asistio entre asistio/no_asistio con fecha ≤ referencia; k es un SUPUESTO metodológico, no un parámetro clínico."},
        "formulas": {"posterior": "p_i | datos ~ Beta(alpha + x_i, beta + n_i − x_i)", "media": "(alpha + x_i) / (alpha + beta + n_i)", "ic": "intervalo de credibilidad 95 % (cuantiles 2,5 % y 97,5 % de la posterior)"},
        "pacientes_con_historial": len(items), "pacientes_info_insuficiente": sum(1 for r in items if r["info_insuficiente"]),
        "sensibilidad_k": {str(kk): {"alpha": a, "beta": b} for kk, (_, a, b) in sens.items()},
        "separacion": "La marca oficial R7 y esta estimación son independientes: la estimación nunca modifica prioridad clínica, elegibilidad ni orden de asignación.",
        "sin_historial": "Pacientes sin historial no reciben evaluación individual; la media previa solo es una referencia poblacional.",
        "items": items[:limit],
    }


def validacion(s: Session, now: datetime, corte: str = "2026-10-16", k: float = 10) -> dict:
    ref = now.date().isoformat()
    h = [r for r in _hist(s, ref) if r[2] in ("asistio", "no_asistio")]
    train = [r for r in h if r[1] < corte]
    test = [r for r in h if r[1] >= corte]
    out = {"etiqueta": ETIQUETA, "corte": corte, "k": k, "n_entrenamiento": len(train), "n_prueba": len(test),
           "inasistencias_prueba": sum(1 for r in test if r[2] == "no_asistio")}
    if len(train) < 20 or len(test) < 20:
        return {**out, "valida": False, "mensaje": "Datos insuficientes para una validación temporal razonable."}
    m, al, be = _prior(train, k)  # parámetros SOLO con registros anteriores al corte (sin fuga temporal)
    xs, ns = Counter(), Counter()
    for p, _, e in train:
        ns[p] += 1
        xs[p] += e == "no_asistio"
    brier_m = brier_b = 0.0
    for p, _, e in test:
        y = 1.0 if e == "no_asistio" else 0.0
        pm = (al + xs[p]) / (al + be + ns[p])
        brier_m += (pm - y) ** 2
        brier_b += (m - y) ** 2
    n = len(test)
    return {**out, "valida": True, "tasa_base_entrenamiento": m, "brier_modelo": brier_m / n, "brier_baseline": brier_b / n,
            "mejora_relativa": 1 - (brier_m / n) / (brier_b / n) if brier_b else None,
            "baseline": "tasa histórica global de entrenamiento para todos los pacientes",
            "limitaciones": ["Muestra pequeña y ficticia; la diferencia puede ser ruido.", "Un único corte temporal.",
                             "Brier score evalúa calibración/probabilidad, no capacidad clínica.", "No es evidencia de capacidad predictiva validada."]}
