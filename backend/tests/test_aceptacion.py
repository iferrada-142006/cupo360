"""Criterios de aceptación CA1–CA5 y casos adicionales (datos de ejemplos_aceptacion.json)."""
from datetime import datetime
from conftest import SEC, set_clock, cancelar, candidatos
from app.services import waitlist, risk
from app.models import EsperaEntrada, Cupo, Cita, PRIORIDADES


def test_ca1_orden_aislado(SF, aceptacion):
    """CA1 con una lista de espera aislada de 3 entradas (no es el ranking del dataset completo)."""
    ca = aceptacion["CA1"]
    from app.models import Paciente, Centro, Especialidad, Profesional, Box
    from app.db import make_engine, make_session_factory
    from app.models import create_all
    import tempfile, os
    eng = make_engine(os.path.join(tempfile.mkdtemp(), "ca1.db")); create_all(eng); S = make_session_factory(eng)
    with S.begin() as s:
        s.add(Centro(id="CEN-01", nombre="x", codigo_deis="1", region_codigo="13", comuna_codigo="13123"))
        s.add(Especialidad(codigo="3", nombre_oficial="Cardiología", nombre_dataset="Cardiología"))
        for w in ca["lista_espera"]:
            s.add(Paciente(id=w["paciente_id"]))
        s.flush()
        for w in ca["lista_espera"]:
            s.add(EsperaEntrada(paciente_id=w["paciente_id"], especialidad_codigo="3", centro_id="CEN-01", prioridad=w["prioridad"],
                                prioridad_rank=PRIORIDADES[w["prioridad"]], fecha_ingreso=w["fecha_ingreso"]))
    with S() as s:
        rows = s.execute(waitlist.text(f"SELECT paciente_id FROM lista_espera e WHERE centro_id='CEN-01' AND especialidad_codigo='3' ORDER BY {waitlist.ORDER}")).scalars().all()
    assert rows == ca["esperado_orden"] == ["PAC-022", "PAC-014", "PAC-031"]


def test_ca2_rechazo_pasa_al_siguiente(client):
    r = cancelar(client, "CIT-0068").json()
    assert r["libera_cupo"] is True
    cupo = r["cupo_id"]
    ini = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()
    of1 = client.get("/api/ofertas").json()["items"][0]
    assert of1["paciente_id"] == "PAC-022"
    rr = client.post(f"/api/ofertas/{ini['oferta_id']}/respuesta", json={"respuesta": "rechaza"}, headers=SEC).json()
    assert rr["siguiente_paciente"] == "PAC-014"
    ofs = client.get(f"/api/ofertas?cupo_id={cupo}").json()["items"]
    assert len(ofs) == 2
    por_id = sorted(ofs, key=lambda o: o["id"])
    assert por_id[0]["estado"] == "rechazada" and por_id[0]["respuesta"] == "rechaza" and por_id[0]["respondida_en"]
    assert por_id[1]["estado"] == "pendiente" and por_id[1]["paciente_id"] == "PAC-014"


def test_ca3_cancelacion_30_min_no_libera(client, SF):
    set_clock(SF, "2026-12-17 09:30:00")
    r = cancelar(client, "CIT-0068").json()   # 10:00 - 09:30 = 30 min
    assert r["libera_cupo"] is False and r["cupo_id"] is None
    assert [c for c in client.get("/api/cupos").json()["items"] if c["origen"] == "cancelacion"] == []   # solo existen los 5 importados
    assert client.get("/api/ofertas").json()["items"] == []


def test_ca4_atendida_no_puede_ser_no_asistio(client):
    atendida = client.get("/api/agenda?fecha=2026-12-16&estado=atendida").json()["items"][0]["id"]
    r = client.post(f"/api/citas/{atendida}/transicion", json={"estado": "no_asistio"}, headers=SEC)
    assert r.status_code == 422 and r.json()["error"] == "transicion_invalida"
    assert client.get(f"/api/citas/{atendida}").json()["estado"] == "atendida"


def test_ca5_pac052_riesgo(client, SF):
    r = client.get("/api/riesgo/PAC-052").json()
    assert r["marca_riesgo"] is True and r["fechas"] == ["2026-10-05", "2026-11-20"] and r["inasistencias"] == 2


def test_cit0068_orden_y_exclusion_por_centro(client):
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    cands = client.get(f"/api/cupos/{cupo}").json()["candidatos"]
    el = [c["paciente_id"] for c in cands if c["elegible"]]
    assert el[:2] == ["PAC-022", "PAC-014"]
    p70 = next(c for c in cands if c["paciente_id"] == "PAC-070")
    assert p70["elegible"] is False and p70["motivo_codigo"] == "otro_centro"


def test_cit0088_exclusion_por_conflicto(client):
    cupo = cancelar(client, "CIT-0088").json()["cupo_id"]
    cands = client.get(f"/api/cupos/{cupo}").json()["candidatos"]
    el = [c["paciente_id"] for c in cands if c["elegible"]]
    assert el[0] == "PAC-061"
    p60 = next(c for c in cands if c["paciente_id"] == "PAC-060")
    assert p60["elegible"] is False and p60["motivo_codigo"] == "conflicto_horario" and "CIT-0086" in p60["motivo"]
    # la primera oferta efectiva va a PAC-061
    ini = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()
    assert "PAC-061" in ini["mensaje"]
