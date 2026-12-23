"""«Qué esperar»: estadística expresada como frases de decisión (qué se espera, qué hacer, qué tan seguro).

Todo es EXPLICATIVO: nunca modifica el orden de la lista de espera (R3), ni la marca R7, ni quita cupos.
Método (solo en la Ficha técnica): beta-binomial predictiva con previa uniforme, resultados desde el 1-oct-2026.
"""
import math
from datetime import datetime, timedelta
from sqlalchemy import text, select
from sqlalchemy.orm import Session
from ..models import Cita, Especialidad, Oferta, Cupo
from .common import plural

DESDE_BASE = "2026-10-01"
NIVEL = 0.80


def _lbeta(a, b):
    return math.lgamma(a) + math.lgamma(b) - math.lgamma(a + b)


def betabin_pmf(m: int, a: float, b: float) -> list[float]:
    """P(K=k) para k=0..m, K ~ BetaBinomial(m, a, b)."""
    out = []
    for k in range(m + 1):
        lc = math.lgamma(m + 1) - math.lgamma(k + 1) - math.lgamma(m - k + 1)
        out.append(math.exp(lc + _lbeta(k + a, m - k + b) - _lbeta(a, b)))
    return out


def rango(m: int, x: int, n: int, nivel: float = NIVEL) -> tuple[int, int, float]:
    """Intervalo central de nivel `nivel` para el nº de ausencias entre m citas, con x ausencias en n resultados previos."""
    pmf = betabin_pmf(m, 1 + x, 1 + n - x)
    lo_q, hi_q = (1 - nivel) / 2, 1 - (1 - nivel) / 2
    cum, lo, hi = 0.0, 0, m
    for k, p in enumerate(pmf):
        cum += p
        if cum >= lo_q:
            lo = k
            break
    cum = 0.0
    for k, p in enumerate(pmf):
        cum += p
        if cum >= hi_q:
            hi = k
            break
    return lo, hi, sum(pmf[lo:hi + 1])


def base_resultados(s: Session, ahora: datetime, hasta_exclusivo: str | None = None, desde: str = DESDE_BASE) -> tuple[int, int]:
    """(ausencias, resultados) desde `desde`: historial CSV + citas ya resueltas de días anteriores al día actual."""
    tope = hasta_exclusivo or ahora.date().isoformat()
    x, n = s.execute(text("""SELECT COALESCE(SUM(estado_final='no_asistio'),0), COUNT(*) FROM historial_asistencia
                             WHERE estado_final IN ('asistio','no_asistio') AND fecha >= :d AND fecha < :t"""), {"d": desde, "t": tope}).one()
    x2, n2 = s.execute(text("""SELECT COALESCE(SUM(estado='no_asistio'),0), COUNT(*) FROM citas
                               WHERE estado IN ('atendida','no_asistio') AND substr(inicio,1,10) >= :d AND substr(inicio,1,10) < :t"""), {"d": desde, "t": tope}).one()
    return int(x + x2), int(n + n2)


def prediccion_dia(s: Session, ahora: datetime, fecha: str) -> dict:
    x, n = base_resultados(s, ahora)
    filas = s.execute(text("""SELECT estado, COUNT(*) FROM citas WHERE substr(inicio,1,10)=:f GROUP BY estado"""), {"f": fecha}).all()
    por = {e: c for e, c in filas}
    citas = sum(c for e, c in por.items() if e != "cancelada")
    sin_resolver = por.get("agendada", 0) + por.get("confirmada", 0)
    ya_faltaron = por.get("no_asistio", 0)
    sin_confirmar = por.get("agendada", 0)
    d = datetime.fromisoformat(fecha)
    cuando = "hoy" if d.date() == ahora.date() else "mañana" if (d.date() - ahora.date()).days == 1 else f"el {d.day}-{d.month:02d}"
    cuando_cap = cuando.capitalize()
    res = {"fecha": fecha, "citas": citas, "sin_confirmar": sin_confirmar, "sin_resolver": sin_resolver, "ya_faltaron": ya_faltaron,
           "base": {"ausencias": x, "resultados": n, "desde": DESDE_BASE}, "nivel": NIVEL}
    if citas == 0:
        res.update(frase="No hay citas ese día.", rango=None, que_hacer=None, seguridad=None)
    else:
        lo, hi, cob = rango(sin_resolver, x, n) if sin_resolver else (0, 0, 1.0)
        lo, hi = lo + ya_faltaron, hi + ya_faltaron
        res["rango"] = {"min": lo, "max": hi, "cobertura": round(cob, 3)}
        verbo = "hay" if cuando != "hoy" else "hay"
        quedan = f" Ya faltaron {plural(ya_faltaron, 'persona', 'personas')}." if ya_faltaron and cuando == "hoy" else ""
        conv = ((" Conviene confirmar a la persona que aún no responde." if sin_confirmar == 1 else f" Conviene confirmar las {sin_confirmar} que aún no responden.")
                if sin_confirmar else " Todas las citas están confirmadas.")
        res["frase"] = f"{cuando_cap} {verbo} {plural(citas, 'cita', 'citas')}. Lo más probable es que falten entre {lo} y {hi} personas.{quedan}{conv}"
        res["seguridad"] = f"Acierta cerca de 8 de cada 10 veces según las ausencias desde octubre ({x} de {n})."
    res["como_lo_sabemos"] = [
        f"Contamos {n} citas con resultado desde el 1 de octubre; {x} terminaron en ausencia.",
        f"Aplicamos esa proporción a las {sin_resolver} citas de {fecha[8:10]}-{fecha[5:7]} que aún no se resuelven.",
        "No sabemos quién faltará: ninguna cita se descarta ni cambia de lugar por esta estimación.",
    ]
    return res


def frase_historial(s: Session, paciente_id: str, ahora: datetime) -> str | None:
    """«Faltó a 2 de sus últimas 3 citas.» a partir de sus últimos resultados."""
    rows = s.execute(text("""SELECT fecha, estado_final FROM historial_asistencia WHERE paciente_id=:p AND estado_final IN ('asistio','no_asistio')
                             UNION ALL SELECT substr(inicio,1,10), CASE estado WHEN 'no_asistio' THEN 'no_asistio' ELSE 'asistio' END
                             FROM citas WHERE paciente_id=:p AND estado IN ('atendida','no_asistio') ORDER BY 1 DESC LIMIT 3"""), {"p": paciente_id}).all()
    if not rows:
        return None
    ultimos = sorted(rows, reverse=True)[:3]
    k = sum(1 for _, e in ultimos if e == "no_asistio")
    if not k:
        return None
    return f"Faltó a {k} de {'su última cita' if len(ultimos) == 1 else f'sus últimas {len(ultimos)} citas'}."


def _lnchoose(n, k):
    return math.lgamma(n + 1) - math.lgamma(k + 1) - math.lgamma(n - k + 1)


def fisher_dos_colas(a: int, b: int, c: int, d: int) -> float:
    """Prueba exacta de Fisher (dos colas) para la tabla [[a, b], [c, d]]."""
    n1, n2, k = a + b, c + d, a + c
    n = n1 + n2

    def pmf(x):
        return math.exp(_lnchoose(n1, x) + _lnchoose(n2, k - x) - _lnchoose(n, k))
    p0 = pmf(a)
    return min(1.0, sum(pmf(x) for x in range(max(0, k - n2), min(n1, k) + 1) if pmf(x) <= p0 * (1 + 1e-9)))


def _una_de_cada(rate: float) -> str:
    return f"1 de cada {max(2, round(1 / rate))}" if rate else "casi ninguna"


def tendencia(s: Session, ahora: datetime) -> dict:
    def cnt(d, h):
        return s.execute(text("""SELECT COALESCE(SUM(estado_final='no_asistio'),0), COUNT(*) FROM historial_asistencia
                                 WHERE estado_final IN ('asistio','no_asistio') AND fecha BETWEEN :d AND :h"""), {"d": d, "h": h}).one()
    x1, n1 = cnt("2026-06-01", "2026-08-31")
    x2, n2 = cnt("2026-10-01", "2026-12-31")
    x2, n2 = int(x2), int(n2)
    p = fisher_dos_colas(int(x2), n2 - int(x2), int(x1), n1 - int(x1)) if n1 and n2 else None
    r1, r2 = (x1 / n1 if n1 else 0), (x2 / n2 if n2 else 0)
    if p is None:
        cierre = ""
    elif p < 0.01:
        cierre = " Es muy difícil que sea casualidad."
    elif p < 0.05:
        cierre = " Probablemente no es casualidad."
    else:
        cierre = " Con estos datos no se puede descartar que sea casualidad."
    return {"frase": f"Desde octubre falta {_una_de_cada(r2)} personas. Entre junio y agosto faltaba {_una_de_cada(r1)}.{cierre}".replace("falta 1 de cada", "falta 1 de cada"),
            "antes": {"desde": "2026-06-01", "hasta": "2026-08-31", "ausencias": int(x1), "resultados": n1, "tasa": round(r1, 4)},
            "ahora": {"desde": "2026-10-01", "hasta": "2026-12-31", "ausencias": x2, "resultados": n2, "tasa": round(r2, 4)},
            "p_fisher": p,
            "nota_tecnica": "Periodos elegidos después de ver los datos (junio–agosto y octubre–diciembre); la prueba exacta de Fisher no corrige esa elección."}


def llamadas_tipicas(s: Session, esp: str, nombre: str) -> dict:
    """«Suele tomar 2 o 3 llamadas llenar una hora de X» solo con >= 20 ofertas respondidas de esa especialidad."""
    resp = s.execute(text("""SELECT COUNT(*) FROM ofertas o JOIN cupos u ON u.id=o.cupo_id
                             WHERE u.especialidad_codigo=:e AND o.estado IN ('aceptada','rechazada','no_contesta')"""), {"e": esp}).scalar()
    if resp < 20:
        return {"suficiente": False, "texto": "Aún estamos aprendiendo cuántas llamadas se necesitan.", "respondidas": resp}
    por = [r[0] for r in s.execute(text("""SELECT COUNT(o.id) FROM cupos u JOIN ofertas o ON o.cupo_id=u.id
                                           WHERE u.especialidad_codigo=:e AND u.estado='recuperado' GROUP BY u.id ORDER BY 1"""), {"e": esp})]
    if not por:
        return {"suficiente": False, "texto": "Aún estamos aprendiendo cuántas llamadas se necesitan.", "respondidas": resp}
    q = lambda f: por[min(len(por) - 1, int(f * len(por)))]  # noqa
    a, b = q(0.25), q(0.75)
    rango_t = f"{a}" if a == b else f"{a} o {b}"
    return {"suficiente": True, "texto": f"Suele tomar {rango_t} llamadas llenar una hora de {nombre}.", "respondidas": resp}
