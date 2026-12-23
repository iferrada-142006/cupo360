"""Rendimiento de la API con N personas en lista de espera (por defecto 5.000). Base temporal, datos ficticios.

Mide (mediana de 5 repeticiones, ms, TestClient en proceso, SQLite en archivo):
  a) GET /api/cupos/{id} (candidatos)      b) POST /api/cupos/{id}/recuperacion (primera oferta)
  c) GET /api/lista-espera?limit=50 (sin filtro y con filtro)      d) GET /api/llamadas y GET /api/hoy/tareas
Uso: .venv/bin/python scripts/bench_espera.py [--n 5000] [--json]"""
import argparse, json, os, platform, random, statistics, sys, tempfile, time
from datetime import date, timedelta
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.main import create_app

ap = argparse.ArgumentParser(); ap.add_argument("--n", type=int, default=5000); ap.add_argument("--reps", type=int, default=5); ap.add_argument("--json", action="store_true")
a = ap.parse_args()
SEC = {"X-Perfil": "PERF-SEC"}
random.seed(360)

tmp = tempfile.mkdtemp(prefix="bench_cupo360_")
app = create_app(os.path.join(tmp, "bench.db"))
c = TestClient(app)
SF = app.state.SF

# ---- datos ficticios: N entradas, varias especialidades, ambos centros, prioridades y fechas variadas
ESP = [("3", 0.40), ("12", 0.15), ("18", 0.10), ("30", 0.10), ("48", 0.10), ("53", 0.15)]   # Cardiología concentra la carga (el cupo medido es de Cardiología)
with SF.begin() as s:
    n_pac = max(200, int(a.n * 0.7))
    s.execute(text("INSERT OR IGNORE INTO pacientes (id, tipo_identificador) VALUES (:i,'7')"), [{"i": f"PAC-B{i:05d}"} for i in range(n_pac)])
    filas, vistos = [], set()
    while len(filas) < a.n:
        pac, esp = f"PAC-B{random.randrange(n_pac):05d}", random.choices([e for e, _ in ESP], [w for _, w in ESP])[0]
        centro = "CEN-01" if random.random() < 0.8 else "CEN-02"
        f = (date(2026, 12, 15) - timedelta(days=random.randrange(0, 200))).isoformat()
        k = (pac, esp, centro, f)
        if k in vistos:
            continue
        vistos.add(k)
        pr = random.choices(["Alta", "Media", "Baja"], [0.2, 0.4, 0.4])[0]
        filas.append({"p": pac, "e": esp, "c": centro, "pr": pr, "r": {"Alta": 1, "Media": 2, "Baja": 3}[pr], "f": f})
    s.execute(text("INSERT INTO lista_espera (paciente_id,especialidad_codigo,centro_id,prioridad,prioridad_rank,fecha_ingreso,estado) VALUES (:p,:e,:c,:pr,:r,:f,'vigente')"), filas)
    # algunos con citas que chocan con el horario de los cupos de Cardiología del 17-12 (10:00-10:30 y siguientes): profesional/box propios para cada uno
    cardio = [f["p"] for f in filas if f["e"] == "3" and f["c"] == "CEN-01"]
    choque = random.sample(sorted(set(cardio)), min(150, len(set(cardio))))
    for i, pac in enumerate(choque):
        s.execute(text("INSERT OR IGNORE INTO boxes (centro_id,codigo) VALUES ('CEN-01',:b)"), {"b": f"BB{i:03d}"})
        s.execute(text("INSERT OR IGNORE INTO profesionales (id,centro_id,especialidad_codigo) VALUES (:p,'CEN-01','3')"), {"p": f"PROF-B{i:03d}"})
        ini = ["2026-12-17 09:45:00", "2026-12-17 10:00:00", "2026-12-17 10:15:00", "2026-12-17 11:15:00", "2026-12-17 11:30:00"][i % 5]
        fin = (__import__("datetime").datetime.fromisoformat(ini) + timedelta(minutes=30)).strftime("%Y-%m-%d %H:%M:%S")
        s.execute(text("""INSERT INTO citas (id,centro_id,inicio,fin,duracion_min,profesional_id,box,especialidad_codigo,tipo_consulta_codigo,paciente_id,estado,origen,creada_en)
                          VALUES (:id,'CEN-01',:i,:f,30,:p,:b,'3','1',:pac,'agendada','agenda_original','2026-12-16 12:00:00')"""),
                  {"id": f"CIT-B{i:04d}", "i": ini, "f": fin, "p": f"PROF-B{i:03d}", "b": f"BB{i:03d}", "pac": pac})
    s.execute(text("ANALYZE"))

# ---- cupos: cancela 6 citas de Cardiología (libera cupo) además de las 5 importadas
cands = [i["id"] for i in c.get("/api/agenda?fecha=2026-12-17&especialidad=3").json()["items"] if i["estado"] in ("agendada", "confirmada") and i["id"].startswith("CIT-0")][:6]
cupos = [c.post(f"/api/citas/{x}/transicion", json={"estado": "cancelada"}, headers=SEC).json()["cupo_id"] for x in cands]
assert all(cupos)


def med(f, reps=a.reps):
    t = []
    for _ in range(reps):
        t0 = time.perf_counter(); r = f(); t.append((time.perf_counter() - t0) * 1000)
        assert getattr(r, "status_code", 200) == 200, r.text
    return round(statistics.median(t), 1)


n_total = c.get("/api/lista-espera?limit=1").json()["total"]
out = {"entradas_espera": n_total, "repeticiones": a.reps}
out["a_cupo_candidatos_ms"] = med(lambda: c.get(f"/api/cupos/{cupos[0]}"))
det = c.get(f"/api/cupos/{cupos[0]}").json()
out["a_candidatos_devueltos"] = len(det["candidatos"]); out["a_respuesta_bytes"] = len(c.get(f"/api/cupos/{cupos[0]}").content)
# (b) primera oferta: un cupo distinto en cada repetición
it = iter(cupos[1:1 + a.reps])
out["b_primera_oferta_ms"] = med(lambda: c.post(f"/api/cupos/{next(it)}/recuperacion", headers=SEC))
out["c_lista_espera_limit50_ms"] = med(lambda: c.get("/api/lista-espera?limit=50"))
out["c_lista_espera_filtrada_ms"] = med(lambda: c.get("/api/lista-espera?limit=50&centro=CEN-01&especialidad=3&prioridad=Alta"))
out["c_lista_espera_pagina_profunda_ms"] = med(lambda: c.get("/api/lista-espera?limit=50&offset=2000"))
out["c_lista_espera_busqueda_ms"] = med(lambda: c.get("/api/lista-espera?limit=50&q=PAC-B01"))
out["d_llamadas_ms"] = med(lambda: c.get("/api/llamadas"))
out["d_hoy_tareas_ms"] = med(lambda: c.get("/api/hoy/tareas"))
out["d_contadores_ms"] = med(lambda: c.get("/api/contadores"))
out["horas_por_llenar"] = len(c.get("/api/llamadas").json()["horas_por_llenar"])
out["maquina"] = f"{platform.system()} {platform.release()}, {platform.machine()}, {os.cpu_count()} CPU, Python {platform.python_version()}"
if os.environ.get("BENCH_PROFILE"):   # perfil de la cola de llamadas dentro del proceso (sin HTTP)
    import cProfile, pstats
    from app.services import llamadas
    from datetime import datetime
    with SF() as ss:
        pr = cProfile.Profile(); pr.enable(); llamadas.cola(ss, datetime(2026, 12, 16, 12), 2); pr.disable()
    pstats.Stats(pr).sort_stats("cumtime").print_stats(14)
print(json.dumps(out, ensure_ascii=False, indent=2))
