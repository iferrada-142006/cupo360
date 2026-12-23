"""Validación semana a semana de «Qué esperar» (rango del 80 %) con el historial de asistencia (datos ficticios).

Para cada día laboral de cada semana (lunes 19-oct-2026 ... lunes 14-dic-2026): usa SOLO resultados con fecha estrictamente anterior a ese
día y desde el 1-oct-2026 (x ausencias de n resultados), calcula `esperar.rango(m, x, n)` para las m citas con resultado de ese día y comprueba
si las ausencias reales caen dentro. Escribe frontend/src/lib/backtest.json.
Uso: .venv/bin/python scripts/backtest_que_esperar.py [--sin-escribir]"""
import argparse, csv, json, os, sys
from collections import defaultdict
from datetime import date, timedelta
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "backend"))
from app.services import esperar

ap = argparse.ArgumentParser(); ap.add_argument("--sin-escribir", action="store_true"); a = ap.parse_args()
DESDE_BASE, SEMANA_1, ULTIMA = esperar.DESDE_BASE, date(2026, 10, 19), date(2026, 12, 14)

dia = defaultdict(lambda: [0, 0])     # fecha -> [resultados, ausencias]
with open(os.path.join(ROOT, "dataset", "original", "historial_asistencia.csv"), encoding="utf-8") as f:
    for r in csv.DictReader(f):
        if r["estado_final"] in ("asistio", "no_asistio"):
            dia[r["fecha"]][0] += 1
            dia[r["fecha"]][1] += r["estado_final"] == "no_asistio"


def previos(d: date) -> tuple[int, int]:
    """(ausencias, resultados) con fecha >= 1-oct y estrictamente anterior a d."""
    iso = d.isoformat()
    n = sum(v[0] for k, v in dia.items() if DESDE_BASE <= k < iso)
    x = sum(v[1] for k, v in dia.items() if DESDE_BASE <= k < iso)
    return x, n


semanas, filas = [], []
lunes = SEMANA_1
while lunes <= ULTIMA:
    dentro = evaluados = 0
    for k in range(5):
        d = lunes + timedelta(days=k)
        m, real = dia.get(d.isoformat(), [0, 0])
        if m == 0:
            continue                       # sin resultados ese día en el historial: no hay nada que comprobar
        x, n = previos(d)
        lo, hi, _ = esperar.rango(m, x, n, esperar.NIVEL)
        ok = lo <= real <= hi
        evaluados += 1; dentro += ok
        filas.append({"dia": d.isoformat(), "m": m, "real": real, "lo": lo, "hi": hi, "dentro": ok, "trivial": lo == 0 and hi == m})
    semanas.append({"semana": lunes.isoformat(), "dias": evaluados, "dentro": dentro, "cobertura": round(dentro / evaluados, 3) if evaluados else None})
    lunes += timedelta(days=7)

N = len(filas)
dentro = sum(f["dentro"] for f in filas)
cob = dentro / N
ampl = sum(f["hi"] - f["lo"] for f in filas) / N
nt = [f for f in filas if not f["trivial"]]
cob_nt = (sum(f["dentro"] for f in nt) / len(nt)) if nt else None
ampl_rel = sum((f["hi"] - f["lo"]) / f["m"] for f in filas) / N
for f in filas:
    print(f"{f['dia']}  citas con resultado={f['m']}  ausencias reales={f['real']}  rango=[{f['lo']},{f['hi']}]  {'dentro' if f['dentro'] else 'FUERA'}{'  (rango trivial 0..m)' if f['trivial'] else ''}")
print(f"\nCobertura global: {dentro}/{N} = {cob:.1%} (nivel nominal {esperar.NIVEL:.0%}); amplitud media {ampl:.2f} ausencias ({ampl_rel:.0%} de las citas del día)")
print(f"Días con rango informativo (no 0..m): {len(nt)}; cobertura en ellos: {cob_nt:.1%}" if nt else "")
for s_ in semanas:
    print(f"  semana {s_['semana']}: {s_['dentro']}/{s_['dias']}")

nota = ("Mide qué tan bien funciona el método de «Qué esperar» mirando hacia atrás: para cada día laboral de las semanas del 19-oct al 14-dic-2026 con resultados en el historial, "
        "se calculó el rango del 80 % usando solo resultados anteriores a ese día (desde el 1 de octubre) y se comprobó si las ausencias reales cayeron dentro. "
        f"Límites: el historial de 6 meses es una muestra pequeña (en promedio {sum(f['m'] for f in filas)/N:.1f} citas con resultado por día evaluado), no es la agenda completa de este centro "
        f"(el rango se calcula aquí para esas pocas citas, no para las ~50 de un día real) y en {N - len(nt)} de {N} días el rango resultó trivial (0 hasta todas las citas), "
        f"lo que infla la cobertura; incluso en los demás el rango abarca en promedio {ampl_rel:.0%} de las citas del día, así que acertar es fácil con tan pocas citas. Los días 16-dic en adelante no tienen historial y no se evalúan. Es una verificación de orden de magnitud, no una garantía.")
res = {"nivel": esperar.NIVEL, "desde": SEMANA_1.isoformat(), "hasta": ULTIMA.isoformat(), "cobertura": round(cob, 3), "dias_evaluados": N,
       "amplitud_media": round(ampl, 2), "semanas": semanas, "cobertura_dias_informativos": round(cob_nt, 3) if cob_nt is not None else None,
       "dias_informativos": len(nt), "nota": nota}
if not a.sin_escribir:
    with open(os.path.join(ROOT, "frontend", "src", "lib", "backtest.json"), "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2); f.write("\n")
    print("\nEscrito frontend/src/lib/backtest.json")
