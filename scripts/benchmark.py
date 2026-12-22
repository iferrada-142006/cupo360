"""Benchmark reproducible: motor de candidatos con el dataset original vs 5.000 entradas sintéticas.
Usa bases SQLite aisladas en un directorio temporal. Uso: .venv/bin/python scripts/benchmark.py [--runs 100]"""
import argparse, json, os, platform, random, statistics, sqlite3, sys, tempfile, time
from datetime import datetime
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
from sqlalchemy import text
from app.bootstrap import init_db
from app.models import Cupo, Cita
from app.services import waitlist

ap = argparse.ArgumentParser(); ap.add_argument("--runs", type=int, default=100); ap.add_argument("--n", type=int, default=5000)
a = ap.parse_args()


def pct(v, p):
    v = sorted(v); return v[min(len(v) - 1, int(round(p * (len(v) - 1))))]


def stats(f, runs):
    t = []
    for _ in range(runs):
        t0 = time.perf_counter(); f(); t.append((time.perf_counter() - t0) * 1000)
    return {"ejecuciones": runs, "mediana_ms": round(statistics.median(t), 3), "p95_ms": round(pct(t, .95), 3), "max_ms": round(max(t), 3)}


def cupo_obj(s):
    c = s.get(Cita, "CIT-0068")
    return Cupo(id=999, cita_origen_id=c.id, centro_id=c.centro_id, especialidad_codigo=c.especialidad_codigo, profesional_id=c.profesional_id,
                box=c.box, inicio=c.inicio, fin=c.fin, liberado_en=datetime(2026, 12, 16, 12), estado="disponible")


def medir(SF, etiqueta, runs):
    with SF() as s:
        cu = cupo_obj(s)
        n = s.execute(text("SELECT COUNT(*) FROM lista_espera")).scalar()
        res = {"etiqueta": etiqueta, "entradas_espera": n}
        res["primer_elegible"] = stats(lambda: waitlist.primer_elegible(s, cu), runs)
        res["informe_candidatos_completo"] = stats(lambda: waitlist.candidatos(s, cu), max(10, runs // 5))
        res["lista_general_pagina_50"] = stats(lambda: waitlist.listar(s, datetime(2026, 12, 16, 12), centro="CEN-01", esp=cu.especialidad_codigo, limit=50), max(10, runs // 5))
        first = waitlist.primer_elegible(s, cu)
        res["primer_elegible_resultado"] = first["paciente_id"] if first else None
        res["plan_primer_elegible"] = [r[3] for r in s.execute(text("EXPLAIN QUERY PLAN " + waitlist.SQL_FIRST.text), waitlist._p(cu, 999)).all()]
        return res


def main():
    out = {"entorno": {"python": platform.python_version(), "sqlite": sqlite3.sqlite_version, "so": platform.platform(), "cpus": os.cpu_count(),
                       "nota": "medición local en SQLite de un único proceso; NO es una garantía de rendimiento productivo"}, "resultados": []}
    tmp = tempfile.mkdtemp(prefix="cupo360_bench_")
    _, SF, _ = init_db(os.path.join(tmp, "orig.db"))
    out["resultados"].append(medir(SF, "dataset original", a.runs))

    eng, SF, _ = init_db(os.path.join(tmp, "n5000.db"))
    rnd = random.Random(360)
    with SF.begin() as s:
        # pacientes sintéticos
        pacs = [f"SYN-{i:05d}" for i in range(a.n)]
        s.execute(text("INSERT INTO pacientes (id, tipo_identificador) VALUES (:i,'7')"), [{"i": p} for p in pacs])
        rows = []
        for i, p in enumerate(pacs):
            # 70 % en Cardiología/CEN-01 para estresar el caso relevante; el resto repartido
            if rnd.random() < .7:
                cen, esp = "CEN-01", "3"
            else:
                cen, esp = rnd.choice(["CEN-01", "CEN-02"]), rnd.choice(["3", "12", "18", "30", "48", "53"])
            pr = rnd.choices(["Alta", "Media", "Baja"], [.2, .45, .35])[0]
            f = f"2026-{rnd.randint(8, 12):02d}-{rnd.randint(1, 28):02d}"   # muchas fechas empatadas a propósito
            rows.append({"p": p, "e": esp, "c": cen, "pr": pr, "r": {"Alta": 1, "Media": 2, "Baja": 3}[pr], "f": f})
        s.execute(text("""INSERT OR IGNORE INTO lista_espera (paciente_id, especialidad_codigo, centro_id, prioridad, prioridad_rank, fecha_ingreso, estado)
                          VALUES (:p,:e,:c,:pr,:r,:f,'vigente')"""), rows)
        # conflictos de agenda: los 1.500 primeros candidatos de la cola de Cardiología/CEN-01 tienen otra cita a las 10:00 (17-12)
        top = s.execute(text("""SELECT paciente_id FROM lista_espera WHERE centro_id='CEN-01' AND especialidad_codigo='3' AND paciente_id LIKE 'SYN-%'
                                ORDER BY prioridad_rank, fecha_ingreso, id LIMIT 1500""")).scalars().all()
        for i in range(0, len(top), 1):
            pass
        for i in range(len(top)):
            s.execute(text("INSERT OR IGNORE INTO profesionales (id, centro_id, especialidad_codigo) VALUES (:p,'CEN-01','3')"), {"p": f"SYNP-{i}"})
            s.execute(text("INSERT OR IGNORE INTO boxes (centro_id, codigo) VALUES ('CEN-01',:b)"), {"b": f"SYNB-{i}"})
            s.execute(text("""INSERT INTO citas (id,centro_id,inicio,fin,duracion_min,profesional_id,box,especialidad_codigo,tipo_consulta_codigo,paciente_id,estado,origen,creada_en)
               VALUES (:id,'CEN-01','2026-12-17 10:00:00','2026-12-17 10:30:00',30,:p,:b,'3','1',:pac,'confirmada','agenda_original','2026-12-16 12:00:00')"""),
                      {"id": f"SYNC-{i}", "p": f"SYNP-{i}", "b": f"SYNB-{i}", "pac": top[i]})
        s.execute(text("ANALYZE"))
    r = medir(SF, f"{a.n} entradas sintéticas (1.500 con conflicto horario previo al primer elegible)", a.runs)
    with SF() as s:
        r["entradas_cardiologia_cen01"] = s.execute(text("SELECT COUNT(*) FROM lista_espera WHERE centro_id='CEN-01' AND especialidad_codigo='3'")).scalar()
        r["citas_con_conflicto_sintetico"] = 1500
    out["resultados"].append(r)
    out["estrategia"] = ("Una consulta SQL con filtro centro+especialidad+vigente, NOT EXISTS (oferta previa) y NOT EXISTS (cita solapada), "
                         "ORDER BY prioridad_rank, fecha_ingreso, id LIMIT 1, apoyada en ix_espera_cola (centro, especialidad, estado, rank, fecha, id) e ix_cita_paciente.")
    json.dump(out, open(os.path.join(os.path.dirname(__file__), "..", "docs", "benchmark_resultados.json"), "w"), indent=2, ensure_ascii=False)
    print(json.dumps(out, indent=2, ensure_ascii=False))


main()
