"""Simulador de impacto operacional. Parámetros HIPOTÉTICOS; el resultado es capacidad potencial, no atención efectiva."""
from sqlalchemy import text
from sqlalchemy.orm import Session
from ..errors import DomainError

ESCENARIOS_BASE = {
    "conservador": {"citas_mes": 1000, "tasa_perdida": 0.20, "proporcion_elegible": 0.40, "tasa_recuperacion": 0.20, "duracion_min": 30},
    "base":        {"citas_mes": 1000, "tasa_perdida": 0.20, "proporcion_elegible": 0.55, "tasa_recuperacion": 0.35, "duracion_min": 30},
    "optimista":   {"citas_mes": 1000, "tasa_perdida": 0.20, "proporcion_elegible": 0.70, "tasa_recuperacion": 0.50, "duracion_min": 30},
}


def calcular(p: dict, valor_hora: float | None = None) -> dict:
    for k in ("tasa_perdida", "proporcion_elegible", "tasa_recuperacion"):
        if not 0 <= p[k] <= 1:
            raise DomainError("parametro_invalido", f"{k} debe estar entre 0 y 1.")
    if p["citas_mes"] < 0 or p["duracion_min"] <= 0:
        raise DomainError("parametro_invalido", "citas_mes debe ser ≥ 0 y duracion_min > 0.")
    perdidas = p["citas_mes"] * p["tasa_perdida"]
    elegibles = perdidas * p["proporcion_elegible"]
    recuperables = elegibles * p["tasa_recuperacion"]
    horas = recuperables * p["duracion_min"] / 60
    r = {"parametros": p, "perdidas_mes": perdidas, "cupos_elegibles_mes": elegibles, "cupos_recuperables_mes": recuperables,
         "horas_recuperables_mes": horas, "cupos_recuperables_anio": 12 * recuperables, "horas_recuperables_anio": 12 * horas}
    if valor_hora is not None:
        r["valor_hipotetico_anio"] = 12 * horas * valor_hora  # valor hipotético ingresado por el usuario, NO ingreso real
    return r


def simular(s: Session, escenarios: dict | None, valor_hora: float | None = None) -> dict:
    esc = escenarios or ESCENARIOS_BASE
    obs = s.execute(text("""SELECT COUNT(*) n, SUM(estado='cancelada') c, SUM(estado='no_asistio') ns FROM citas WHERE origen='agenda_original'""")).mappings().one()
    h = s.execute(text("SELECT COUNT(*) n, SUM(estado_final='no_asistio') ns, SUM(estado_final='cancelada') c FROM historial_asistencia")).mappings().one()
    return {
        "etiqueta": "Simulación con supuestos hipotéticos; no es una predicción ni un resultado observado.",
        "observado": {"agenda_original": {"citas": obs["n"], "canceladas": obs["c"], "no_asistio": obs["ns"], "nota": "estado inicial de 3 días; las citas futuras aún no tienen desenlace"},
                      "historial_6_meses": {"registros": h["n"], "no_asistio": h["ns"], "canceladas": h["c"],
                                            "tasa_cancelacion_o_inasistencia": (h["ns"] + h["c"]) / h["n"] if h["n"] else None}},
        "formulas": ["Pérdidas = citas × tasa_pérdida", "Cupos elegibles = pérdidas × proporción_elegible", "Cupos recuperables = elegibles × tasa_recuperación",
                     "Horas recuperables = cupos recuperables × duración / 60", "Proyección anual = 12 × mensual"],
        "supuestos": "Una inasistencia NO libera cupo; la proporción elegible representa pérdidas con ≥ 60 min de anticipación. Capacidad potencial ≠ atención realizada ≠ ingreso.",
        "escenarios": {k: calcular(v, valor_hora) for k, v in esc.items()},
    }
