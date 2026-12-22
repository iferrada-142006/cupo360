"""Panel de gestión. Todos los filtros temporales usan la FECHA PROGRAMADA (inicio) de la cita o del cupo,
no la fecha del evento de gestión. Los eventos de gestión (ofertas) se atribuyen al cupo al que pertenecen."""
from datetime import datetime
from sqlalchemy import text
from sqlalchemy.orm import Session


def _rate(num, den):
    return None if not den else round(num / den, 4)


def panel(s: Session, desde: str | None = None, hasta: str | None = None) -> dict:
    p = {"d": desde or "0000-01-01", "h": (hasta or "9999-12-31")}
    one = lambda q: s.execute(text(q), p).scalar() or 0  # noqa
    rng_c = "substr(inicio,1,10) BETWEEN :d AND :h"
    c = lambda cond="1=1": one(f"SELECT COUNT(*) FROM citas WHERE {rng_c} AND {cond}")  # noqa
    cupos = lambda cond="1=1": one(f"SELECT COUNT(*) FROM cupos WHERE {rng_c} AND {cond}")  # noqa
    of = lambda cond="1=1": one(f"SELECT COUNT(*) FROM ofertas o JOIN cupos u ON u.id=o.cupo_id WHERE substr(u.inicio,1,10) BETWEEN :d AND :h AND {cond}")  # noqa

    liberados = cupos()
    recuperados = cupos("estado='recuperado'")
    k = {
        "citas_origen": c("origen='agenda_original'"),
        "citas_reemplazo": c("origen='reemplazo'"),
        "citas_activas": c("estado IN ('agendada','confirmada','llego')"),
        "citas_atendidas": c("estado='atendida'"),
        "cancelaciones": c("estado='cancelada'"),
        "cancelaciones_sin_hora": c("estado='cancelada' AND cancelada_en IS NULL"),
        "inasistencias": c("estado='no_asistio'"),
        "cupos_liberados_verificados": liberados,
        "cupos_recuperados": recuperados,
        "cupos_pendientes": cupos("estado IN ('disponible','en_oferta')"),
        "cupos_en_oferta": cupos("estado='en_oferta'"),
        "cupos_expirados": cupos("estado='expirado'"),
        "cupos_sin_candidatos": cupos("estado='sin_candidatos'"),
        "ofertas_total": of(),
        "ofertas_aceptadas": of("o.estado='aceptada'"),
        "ofertas_rechazadas": of("o.estado='rechazada'"),
        "ofertas_sin_respuesta": of("o.estado IN ('no_contesta','expirada')"),
        "ofertas_no_contesta": of("o.estado='no_contesta'"),
        "ofertas_expiradas": of("o.estado='expirada'"),
        "ofertas_pendientes": of("o.estado='pendiente'"),
        "ofertas_invalidadas": of("o.estado='invalidada'"),
    }
    tasa = _rate(recuperados, liberados)
    # Capacidad: se agrupa por SLOT ORIGINAL (cita de agenda original); el reemplazo NO suma capacidad nueva.
    cap = s.execute(text(f"""SELECT COUNT(*) AS slots, COALESCE(SUM(duracion_min),0) AS min_total,
          COALESCE(SUM(CASE WHEN estado IN ('cancelada','no_asistio') THEN duracion_min END),0) AS min_perdidos_estado,
          COALESCE(SUM(CASE WHEN estado='cancelada' THEN duracion_min END),0) AS min_cancel,
          COALESCE(SUM(CASE WHEN estado='no_asistio' THEN duracion_min END),0) AS min_noshow
          FROM citas WHERE origen='agenda_original' AND {rng_c}"""), p).mappings().one()
    rec_min = one(f"SELECT COALESCE(SUM(ROUND((julianday(fin)-julianday(inicio))*1440)),0) FROM cupos WHERE estado='recuperado' AND {rng_c}")
    lib_min = one(f"SELECT COALESCE(SUM(ROUND((julianday(fin)-julianday(inicio))*1440)),0) FROM cupos WHERE {rng_c}")
    capacidad = {
        "slots_agenda_original": cap["slots"], "horas_programadas": round(cap["min_total"] / 60, 2),
        "horas_perdidas_por_estado": round(cap["min_perdidos_estado"] / 60, 2),
        "pct_horas_perdidas": _rate(cap["min_perdidos_estado"], cap["min_total"]),
        "horas_canceladas": round(cap["min_cancel"] / 60, 2), "horas_inasistencia": round(cap["min_noshow"] / 60, 2),
        "horas_liberadas_verificadas": round(lib_min / 60, 2), "horas_recuperadas": round(rec_min / 60, 2),
    }
    por_esp = [dict(r) for r in s.execute(text(f"""
        SELECT e.codigo AS especialidad_codigo, e.nombre_oficial, COUNT(u.id) AS liberados,
               SUM(CASE WHEN u.estado='recuperado' THEN 1 ELSE 0 END) AS recuperados
        FROM especialidades e LEFT JOIN cupos u ON u.especialidad_codigo=e.codigo AND substr(u.inicio,1,10) BETWEEN :d AND :h
        GROUP BY e.codigo ORDER BY e.codigo"""), p).mappings()]
    for r in por_esp:
        r["recuperados"] = r["recuperados"] or 0
        r["tasa_recuperacion"] = _rate(r["recuperados"], r["liberados"])
    estados = [dict(r) for r in s.execute(text(f"SELECT estado, COUNT(*) AS n FROM citas WHERE {rng_c} GROUP BY estado ORDER BY n DESC"), p).mappings()]
    cupos_con_oferta = one(f"SELECT COUNT(DISTINCT o.cupo_id) FROM ofertas o JOIN cupos u ON u.id=o.cupo_id WHERE substr(u.inicio,1,10) BETWEEN :d AND :h")
    embudo = [
        {"etapa": "Cupos liberados verificados", "n": liberados},
        {"etapa": "Cupos con al menos una oferta", "n": cupos_con_oferta},
        {"etapa": "Ofertas generadas", "n": k["ofertas_total"]},
        {"etapa": "Ofertas aceptadas", "n": k["ofertas_aceptadas"]},
        {"etapa": "Cupos recuperados", "n": recuperados},
    ]
    return {
        "filtro": {"desde": desde, "hasta": hasta, "criterio": "fecha programada (inicio) de la cita o del cupo"},
        "indicadores": k,
        "tasa_recuperacion": {"valor": tasa, "numerador": recuperados, "denominador": liberados,
                              "texto": "No aplica (no hay cupos liberados verificados)" if tasa is None else f"{tasa * 100:.1f} %"},
        "capacidad": capacidad, "estados": estados, "por_especialidad": por_esp, "embudo": embudo,
        "aclaraciones": [
            "Cancelaciones ≠ cupos liberados: solo las cancelaciones con ≥ 60 min de anticipación y hora registrada liberan cupo (R2).",
            f"Las {k['cancelaciones_sin_hora']} cancelaciones históricas no tienen hora de cancelación: su elegibilidad es indeterminada y no se cuentan como cupos liberados.",
            "Cupos recuperados ≠ pacientes atendidos: un cupo recuperado solo crea una cita de reemplazo; la atención ocurre después.",
            "Agenda original ≠ citas de reemplazo: la capacidad se mide por slot original; el reemplazo no suma capacidad.",
            "Eventos gestionados (cupos, ofertas) ≠ registros históricos (historial de asistencia del CSV).",
        ],
    }
