"""Persistencia, importación idempotente, panel, Lab y simulador."""
import threading
from datetime import datetime
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, func
from conftest import SEC, cancelar, set_clock
from app.main import create_app
from app.importer import run_import
from app.models import Cita, EsperaEntrada, HistorialAsistencia
from app.lab import simulator, analytics
from app.lab.stats import beta_cdf, beta_ppf
from app.errors import DomainError


def test_datos_originales_verificados(client, SF):
    with SF() as s:
        assert s.scalar(select(func.count()).select_from(Cita)) == 153
        assert s.scalar(select(func.count()).select_from(EsperaEntrada)) == 40
        assert s.scalar(select(func.count()).select_from(HistorialAsistencia)) == 396
    p = client.get("/api/panel").json()
    assert {e["estado"]: e["n"] for e in p["estados"]} == {"confirmada": 62, "atendida": 39, "agendada": 38, "no_asistio": 9, "cancelada": 5}
    for f in ("2026-12-16", "2026-12-17", "2026-12-18"):
        assert client.get(f"/api/agenda?fecha={f}").json()["total"] == 51


def test_reimportacion_idempotente(SF):
    with SF.begin() as s:
        r = run_import(s)
    assert r["ya_importado"] is True
    with SF() as s:
        assert s.scalar(select(func.count()).select_from(Cita)) == 153


def test_persistencia_tras_reinicio(tmp_path):
    db = str(tmp_path / "p.db")
    c1 = TestClient(create_app(db))
    cupo = cancelar(c1, "CIT-0068").json()["cupo_id"]
    oid = c1.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    c1.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "rechaza"}, headers=SEC)
    c1.post("/api/reloj/avanzar", json={"minutos": 30}, headers=SEC)
    c2 = TestClient(create_app(db))   # "reinicio": nueva app sobre la misma base
    assert c2.get("/api/citas/CIT-0068").json()["estado"] == "cancelada"
    assert len(c2.get(f"/api/ofertas?cupo_id={cupo}").json()["items"]) == 2
    assert c2.get("/api/reloj").json()["ahora"] == "2026-12-16 12:30:00"   # la inicialización no reinicia el reloj ni los datos


def test_panel_denominador_cero(client):
    p = client.get("/api/panel").json()
    assert p["tasa_recuperacion"]["valor"] == 0.0   # 5 cupos importados liberados, ninguno recuperado aún
    assert all(e["tasa_recuperacion"] is None for e in p["por_especialidad"] if e["liberados"] == 0)


def test_panel_cancelaciones_vs_cupos(client):
    cancelar(client, "CIT-0068")
    p = client.get("/api/panel").json()["indicadores"]
    assert p["cancelaciones"] == 6 and p["cupos_liberados_verificados"] == 6 and p["cancelaciones_sin_hora"] == 5


def test_aceptacion_concurrente_una_sola_cita(tmp_path):
    """Dos aceptaciones simultáneas de la misma oferta: solo una crea cita (SQLite serializa escritores)."""
    db = str(tmp_path / "c.db")
    app = create_app(db)
    c = TestClient(app)
    cupo = cancelar(c, "CIT-0068").json()["cupo_id"]
    oid = c.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    codes = []

    def go():
        codes.append(TestClient(app).post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "acepta"}, headers=SEC).status_code)
    ts = [threading.Thread(target=go) for _ in range(4)]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert sorted(codes) == [200, 409, 409, 409]
    with app.state.SF() as s:
        assert s.scalar(select(func.count()).select_from(Cita).where(Cita.origen == "reemplazo")) == 1


def test_lab_descriptivo_cifras(client):
    d = client.get("/api/lab/descriptivo").json()
    assert (d["total_registros"], d["asistencias"], d["inasistencias"], d["cancelaciones"]) == (396, 308, 51, 37)
    assert d["tasa_inasistencia"]["denominador"] == 359 and abs(d["tasa_inasistencia"]["valor"] - 51 / 359) < 1e-12
    assert d["pacientes_r7"] >= 1


def test_lab_bayes_formulas_y_separacion(client):
    b = client.get("/api/lab/bayes?k=10").json()
    m, al, be = b["previa"]["media_m"], b["previa"]["alpha"], b["previa"]["beta"]
    assert abs(m - 51 / 359) < 1e-12 and abs(al - m * 10) < 1e-9 and abs(be - (1 - m) * 10) < 1e-9
    p = next(i for i in b["items"] if i["paciente_id"] == "PAC-052")
    assert abs(p["media_posterior"] - (al + p["x"]) / (al + be + p["n"])) < 1e-12
    assert p["ic95"][0] < p["media_posterior"] < p["ic95"][1]
    assert set(p["sensibilidad"]) == {"5", "10", "20"}
    assert any(i["info_insuficiente"] for i in b["items"])
    assert "no es un modelo clínicamente validado" in b["etiqueta"] or "No constituye" in b["etiqueta"]


def test_lab_no_afecta_orden_clinico(client):
    antes = client.get("/api/lista-espera").json()["items"]
    client.get("/api/lab/bayes"); client.post("/api/lab/simulacion", json={})
    assert client.get("/api/lista-espera").json()["items"] == antes


def test_lab_validacion_temporal_sin_fuga(client):
    v = client.get("/api/lab/validacion?corte=2026-10-16").json()
    assert v["valida"] and v["n_entrenamiento"] + v["n_prueba"] == 359
    assert 0 <= v["brier_modelo"] <= 1 and 0 <= v["brier_baseline"] <= 1
    assert client.get("/api/lab/validacion?corte=2026-12-15").json()["valida"] is False   # prueba demasiado chica


def test_beta_numerica():
    assert abs(beta_cdf(0.5, 2, 2) - 0.5) < 1e-9
    assert abs(beta_ppf(0.5, 2, 2) - 0.5) < 1e-9
    assert abs(beta_cdf(0.3, 1, 1) - 0.3) < 1e-9


def test_simulador_formulas_y_limites(client):
    p = {"citas_mes": 1000, "tasa_perdida": 0.2, "proporcion_elegible": 0.5, "tasa_recuperacion": 0.4, "duracion_min": 30}
    r = simulator.calcular(p, valor_hora=10000)
    assert r["perdidas_mes"] == 200 and r["cupos_elegibles_mes"] == 100 and r["cupos_recuperables_mes"] == 40
    assert r["horas_recuperables_mes"] == 20 and r["horas_recuperables_anio"] == 240 and r["valor_hipotetico_anio"] == 2_400_000
    assert "valor_hipotetico_anio" not in simulator.calcular(p)
    for k in ("tasa_perdida", "proporcion_elegible", "tasa_recuperacion"):
        with pytest.raises(DomainError):
            simulator.calcular({**p, k: 1.1})
    assert simulator.calcular({**p, "citas_mes": 0})["horas_recuperables_anio"] == 0
    assert client.post("/api/lab/simulacion", json={"escenarios": {"x": {**p, "tasa_perdida": 2}}}).status_code == 422
    e = client.post("/api/lab/simulacion", json={}).json()["escenarios"]
    assert e["conservador"]["horas_recuperables_anio"] < e["base"]["horas_recuperables_anio"] < e["optimista"]["horas_recuperables_anio"]


def test_recordatorios_orden_y_simulado(client):
    items = client.get("/api/recordatorios").json()["items"]
    assert items, "debe haber citas activas próximas"
    marcas = [i["marca_riesgo"] for i in items]
    assert marcas == sorted(marcas, reverse=True)  # primero con marca R7
    r = client.post("/api/recordatorios", json={"cita_id": items[0]["cita_id"]}, headers=SEC)
    assert r.status_code == 201 and "SIMULADO" in r.json()["mensaje"]
    assert client.get("/api/recordatorios").json()["items"][0]["recordatorio_registrado_en"]
    assert client.post("/api/recordatorios", json={"cita_id": "CIT-0052"}, headers=SEC).status_code == 422


def test_lista_espera_orden_general_y_health(client):
    items = client.get("/api/lista-espera?centro=CEN-01&especialidad=3").json()["items"]
    vig = [i for i in items if i["estado"] == "vigente"]
    claves = [({"Alta": 1, "Media": 2, "Baja": 3}[i["prioridad"]], i["fecha_ingreso"], i["id"]) for i in vig]
    assert claves == sorted(claves) and [i["posicion_cola"] for i in vig] == list(range(1, len(vig) + 1))
    assert client.get("/api/health").json()["status"] == "ok"
