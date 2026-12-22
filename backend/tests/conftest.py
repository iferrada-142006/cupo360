import json, os
from datetime import datetime
import pytest
from fastapi.testclient import TestClient
from app.main import create_app
from app import config

DS = config.DATASET_DIR


@pytest.fixture
def app(tmp_path):
    """Base limpia y aislada por prueba, importada desde los datos originales."""
    return create_app(str(tmp_path / "t.db"))


@pytest.fixture
def client(app):
    return TestClient(app)


@pytest.fixture
def SF(app):
    return app.state.SF


@pytest.fixture
def aceptacion():
    return json.load(open(DS / "ejemplos_aceptacion.json", encoding="utf-8"))


SEC = {"X-Perfil": "PERF-SEC"}
JEF = {"X-Perfil": "PERF-JEF"}


def set_clock(SF, iso):
    from app import clock
    with SF.begin() as s:
        clock.set_now(s, datetime.fromisoformat(iso))


def cancelar(client, cita, headers=SEC):
    return client.post(f"/api/citas/{cita}/transicion", json={"estado": "cancelada"}, headers=headers)


def candidatos(client, cupo_id):
    return [c for c in client.get(f"/api/cupos/{cupo_id}").json()["candidatos"] if c["elegible"]]
