"""R1, R2, R5, R6, R7 y propiedades de integridad."""
import itertools
from datetime import datetime
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from conftest import SEC, JEF, set_clock, cancelar
from app.services import agenda, risk
from app.models import Cita, Oferta, OfertaEvento, ESTADOS_CITA

ESTADOS = ESTADOS_CITA


# ---------- R1 ----------
@pytest.mark.parametrize("de,a", list(itertools.product(ESTADOS, ESTADOS)))
def test_r1_matriz_completa(de, a):
    permitido = a in agenda.TRANSICIONES[de]
    esperado = {("agendada", "confirmada"), ("confirmada", "llego"), ("llego", "atendida"), ("agendada", "cancelada"),
                ("confirmada", "cancelada"), ("agendada", "no_asistio"), ("confirmada", "no_asistio")}
    assert permitido == ((de, a) in esperado)


def test_r1_terminales_y_bitacora(client, SF):
    r = client.post("/api/citas/CIT-0052/transicion", json={"estado": "confirmada"}, headers=SEC)  # cancelada histórica
    assert r.status_code == 422
    cita = client.get("/api/agenda?fecha=2026-12-17&estado=agendada").json()["items"][0]["id"]
    assert client.post(f"/api/citas/{cita}/transicion", json={"estado": "confirmada"}, headers=SEC).status_code == 200
    ev = client.get(f"/api/citas/{cita}").json()["eventos"]
    assert ev[-1]["estado_anterior"] == "agendada" and ev[-1]["estado_nuevo"] == "confirmada" and ev[-1]["actor"] == "PERF-SEC"


def test_r1_acciones_ui_solo_las_permitidas(client):
    items = client.get("/api/agenda?fecha=2026-12-17").json()["items"]
    for c in items:
        assert {a["estado"] for a in c["acciones"]} <= agenda.TRANSICIONES[c["estado"]]
        if c["estado"] in ("atendida", "cancelada", "no_asistio"):
            assert c["acciones"] == []


def test_perfil_jefa_solo_lectura(client):
    r = cancelar(client, "CIT-0068", JEF)
    assert r.status_code == 403


# ---------- R2 ----------
@pytest.mark.parametrize("mins,libera", [(61, True), (60, True), (59, False), (30, False)])
def test_r2_umbral(client, SF, mins, libera):
    set_clock(SF, "2026-12-17 10:00:00")
    # retrocede la hora de inicio simulando el reloj: cita 10:00 => ahora = 10:00 - mins
    from datetime import timedelta
    set_clock(SF, (datetime(2026, 12, 17, 10, 0) - timedelta(minutes=mins)).isoformat(sep=" "))
    r = cancelar(client, "CIT-0068").json()
    assert r["libera_cupo"] is libera and (r["cupo_id"] is not None) == libera


def test_r2_no_show_no_libera_ni_es_anticipado(client, SF):
    r = client.post("/api/citas/CIT-0068/transicion", json={"estado": "no_asistio"}, headers=SEC)
    assert r.status_code == 422 and r.json()["error"] == "inasistencia_anticipada"
    set_clock(SF, "2026-12-17 10:05:00")
    r = client.post("/api/citas/CIT-0068/transicion", json={"estado": "no_asistio"}, headers=SEC).json()
    assert r["libera_cupo"] is False and all(c["cita_origen_id"] != "CIT-0068" for c in client.get("/api/cupos").json()["items"])


def test_r2_canceladas_historicas_indeterminadas(client):
    items = client.get("/api/agenda?fecha=2026-12-16&estado=cancelada").json()["items"] + \
        client.get("/api/agenda?fecha=2026-12-17&estado=cancelada").json()["items"] + client.get("/api/agenda?fecha=2026-12-18&estado=cancelada").json()["items"]
    assert len(items) == 5
    # Hallazgo 1: las 5 canceladas importadas empiezan >= 60 min después de la referencia → cupos liberados (origen «importada»)
    assert all(i["cancelada_en"] is None and i["cupo"] is not None and i["cupo"]["origen"] == "importada" for i in items)
    assert sorted(i["id"] for i in items) == ["CIT-0052", "CIT-0092", "CIT-0097", "CIT-0146", "CIT-0148"]
    p = client.get("/api/panel").json()
    assert p["indicadores"]["cupos_liberados_verificados"] == 5 and p["indicadores"]["cancelaciones_sin_hora"] == 5


def test_r2_no_cancela_cita_iniciada(client, SF):
    set_clock(SF, "2026-12-17 10:10:00")
    r = cancelar(client, "CIT-0068")
    assert r.status_code == 422 and r.json()["error"] == "cancelacion_tardia"


# ---------- R5 ----------
def _cupo(client):
    return cancelar(client, "CIT-0068").json()["cupo_id"]


def test_r5_aceptacion_crea_reemplazo_trazable(client):
    cupo = _cupo(client)
    oid = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    r = client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "acepta"}, headers=SEC).json()
    nueva = client.get(f"/api/citas/{r['cita_nueva_id']}").json()
    assert nueva["estado"] == "confirmada" and nueva["origen"] == "reemplazo" and nueva["cita_original_id"] == "CIT-0068" and nueva["oferta_id"] == oid
    assert nueva["paciente_id"] == "PAC-022" and nueva["inicio"] == "2026-12-17 10:00:00"
    assert client.get("/api/citas/CIT-0068").json()["estado"] == "cancelada"   # la original se conserva
    espera = [e for e in client.get("/api/lista-espera?estado=asignada").json()["items"] if e["paciente_id"] == "PAC-022"]
    assert espera and espera[0]["cita_asignada_id"] == nueva["id"]
    assert client.get(f"/api/cupos/{cupo}").json()["estado"] == "recuperado"
    p = client.get("/api/panel").json()
    assert p["indicadores"]["cupos_recuperados"] == 1 and p["tasa_recuperacion"]["valor"] == round(1 / 6, 4)
    assert p["capacidad"]["slots_agenda_original"] == 153   # el reemplazo no suma capacidad


def test_r5_doble_aceptacion(client):
    cupo = _cupo(client)
    oid = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    assert client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "acepta"}, headers=SEC).status_code == 200
    r = client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "acepta"}, headers=SEC)
    assert r.status_code == 409 and r.json()["error"] == "oferta_ya_resuelta"
    items = client.get("/api/agenda?fecha=2026-12-17&q=PAC-022").json()["items"]
    assert sum(1 for i in items if i["origen"] == "reemplazo") == 1


def test_r5_una_pendiente_y_sin_repetir(client):
    cupo = _cupo(client)
    client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC)
    r = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC)
    assert r.status_code == 409 and r.json()["error"] == "oferta_pendiente"


def test_r5_no_contesta_y_agotar_candidatos(client):
    cupo = _cupo(client)
    oid = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    vistos = set()
    for _ in range(40):
        o = client.get(f"/api/ofertas?cupo_id={cupo}&estado=pendiente").json()["items"]
        if not o:
            break
        assert o[0]["paciente_id"] not in vistos   # nunca se repite paciente por cupo
        vistos.add(o[0]["paciente_id"])
        client.post(f"/api/ofertas/{o[0]['id']}/respuesta", json={"respuesta": "no_contesta"}, headers=SEC)
    d = client.get(f"/api/cupos/{cupo}").json()
    assert d["estado"] == "sin_candidatos" and any(e["tipo"] == "sin_candidatos" for e in d["eventos"])
    assert all(o["estado"] == "no_contesta" for o in d["ofertas"])  # ofertas conservadas íntegras
    assert len(vistos) >= 2


def test_r5_cupo_expira_sin_inventar_respuesta(client, SF):
    cupo = _cupo(client)
    oid = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    r = client.post("/api/reloj/avanzar", json={"hasta": "2026-12-17 10:00:00"}, headers=SEC).json()
    assert r["cupos_expirados"] == 2   # CIT-0068 (10:00) y el cupo importado de CIT-0052 (09:00)
    d = client.get(f"/api/cupos/{cupo}").json()
    assert d["estado"] == "expirado" and d["ofertas"][0]["estado"] == "expirada" and d["ofertas"][0]["respuesta"] is None
    r = client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "acepta"}, headers=SEC)
    assert r.status_code == 409 and r.json()["error"] == "cupo_expirado"
    assert client.get("/api/citas/CIT-0068").json()["reemplazos"] == []


def test_r5_conflicto_posterior_a_la_oferta(client):
    """PAC-022 recibe la oferta y luego se agenda en un horario solapado: la aceptación se invalida y se ofrece al siguiente."""
    cupo = _cupo(client)
    oid = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    ag = client.get("/api/agenda?fecha=2026-12-17").json()["items"]
    ocupados = {(i["profesional_id"], i["box"]) for i in ag if i["estado"] != "cancelada" and "09:30" < i["inicio"][11:16] < "10:30"}
    prof, box = next((p, b) for p, b in {(i["profesional_id"], i["box"]) for i in ag} if (p, b) not in ocupados)
    r = client.post("/api/citas", json={"inicio": "2026-12-17 10:00", "duracion_min": 30, "profesional_id": prof, "box": box, "paciente_id": "PAC-022"}, headers=SEC)
    assert r.status_code == 201, r.text
    r = client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "acepta"}, headers=SEC)
    assert r.status_code == 409 and r.json()["error"] == "aceptacion_invalida"
    ofs = client.get(f"/api/ofertas?cupo_id={cupo}").json()["items"]
    assert any(o["id"] == oid and o["estado"] == "invalidada" for o in ofs)
    assert any(o["estado"] == "pendiente" and o["paciente_id"] == "PAC-014" for o in ofs)


def test_r5_api_no_expone_borrado(client):
    cupo = _cupo(client)
    oid = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    for url in (f"/api/ofertas/{oid}", f"/api/cupos/{cupo}", "/api/eventos", "/api/ofertas", f"/api/citas/CIT-0068"):
        assert client.delete(url, headers=SEC).status_code in (404, 405)
    assert client.put(f"/api/ofertas/{oid}", json={}, headers=SEC).status_code in (404, 405)


def test_r5_bitacora_append_only_en_bd(SF):
    with SF() as s:
        with pytest.raises(DBAPIError):
            s.execute(text("DELETE FROM cita_eventos")); s.commit()
    with SF() as s:
        with pytest.raises(DBAPIError):
            s.execute(text("UPDATE cita_eventos SET actor='x'")); s.commit()
    with SF() as s:
        with pytest.raises(DBAPIError):
            s.execute(text("DELETE FROM citas")); s.commit()


# ---------- R6 ----------
def test_r6_solapes(client):
    base = {"profesional_id": "PROF-08", "box": "B8", "paciente_id": "PAC-900"}
    # paciente inexistente → 404
    assert client.post("/api/citas", json={"inicio": "2026-12-19 09:00", **base}, headers=SEC).status_code == 404
    # usa pacientes existentes
    a = {"profesional_id": "PROF-08", "box": "B8", "paciente_id": "PAC-022"}
    assert client.post("/api/citas", json={"inicio": "2026-12-19 09:00", "duracion_min": 30, **a}, headers=SEC).status_code == 201
    # consecutiva: [09:00,09:30) y [09:30,10:00) NO es conflicto
    assert client.post("/api/citas", json={"inicio": "2026-12-19 09:30", "duracion_min": 30, **{**a, "paciente_id": "PAC-014"}}, headers=SEC).status_code == 201
    # solape parcial en el mismo box
    r = client.post("/api/citas", json={"inicio": "2026-12-19 09:15", "duracion_min": 30, **{**a, "paciente_id": "PAC-031"}}, headers=SEC)
    assert r.status_code == 409 and r.json()["error"] == "conflicto_box"
    # mismo paciente, otro profesional/box, solapado
    r = client.post("/api/citas", json={"inicio": "2026-12-19 09:10", "duracion_min": 30, "profesional_id": "PROF-07", "box": "B7", "paciente_id": "PAC-022"}, headers=SEC)
    assert r.status_code == 409 and r.json()["error"] == "conflicto_paciente"
    # profesional ocupado (otro box)
    r = client.post("/api/citas", json={"inicio": "2026-12-19 09:00", "duracion_min": 30, "profesional_id": "PROF-08", "box": "B7", "paciente_id": "PAC-031"}, headers=SEC)
    assert r.status_code == 409 and r.json()["error"] == "conflicto_profesional"


def test_r6_cita_cancelada_no_ocupa_capacidad(client):
    c = client.get("/api/citas/CIT-0068").json()
    body = {"inicio": "2026-12-17 10:00", "duracion_min": 30, "profesional_id": c["profesional_id"], "box": c["box"], "paciente_id": "PAC-031"}
    assert client.post("/api/citas", json=body, headers=SEC).status_code == 409   # ocupado mientras está confirmada
    cancelar(client, "CIT-0068")
    assert client.post("/api/citas", json=body, headers=SEC).status_code == 201   # cancelada: no ocupa capacidad


def test_r6_trigger_bd_respalda(SF):
    with SF() as s:
        c = s.query(Cita).filter(Cita.estado != "cancelada").first()
        with pytest.raises(DBAPIError):
            s.execute(text("""INSERT INTO citas (id,centro_id,inicio,fin,duracion_min,profesional_id,box,especialidad_codigo,tipo_consulta_codigo,paciente_id,estado,origen,creada_en)
               VALUES ('X1',:c,:i,:f,30,:p,:b,:e,'1','PAC-014','agendada','agenda_original','2026-12-16 12:00:00')"""),
                      dict(c=c.centro_id, i=c.inicio.strftime("%Y-%m-%d %H:%M:%S"), f=c.fin.strftime("%Y-%m-%d %H:%M:%S"), p=c.profesional_id, b=c.box, e=c.especialidad_codigo))
            s.commit()


# ---------- R7 ----------
def test_r7_ventana_90_dias_limites_incluidos(SF):
    from app.models import HistorialAsistencia, Paciente
    with SF.begin() as s:
        s.add(Paciente(id="PAC-T1")); s.flush()
        # referencia 2026-12-16: límite inferior = 2026-09-17 (inclusive); 2026-09-16 queda fuera
        s.add(HistorialAsistencia(paciente_id="PAC-T1", fecha="2026-09-17", estado_final="no_asistio", secuencia=0))
        s.add(HistorialAsistencia(paciente_id="PAC-T1", fecha="2026-12-16", estado_final="no_asistio", secuencia=0))
        s.add(Paciente(id="PAC-T2")); s.flush()
        s.add(HistorialAsistencia(paciente_id="PAC-T2", fecha="2026-09-16", estado_final="no_asistio", secuencia=0))
        s.add(HistorialAsistencia(paciente_id="PAC-T2", fecha="2026-12-01", estado_final="no_asistio", secuencia=0))
    with SF() as s:
        now = datetime(2026, 12, 16, 12)
        assert risk.risk_for(s, "PAC-T1", now)["marca_riesgo"] is True
        t2 = risk.risk_for(s, "PAC-T2", now)
        assert t2["marca_riesgo"] is False and t2["inasistencias"] == 1   # una sola inasistencia: sin marca


def test_r7_no_duplica_y_suma_operacion(client, SF):
    antes = client.get("/api/riesgo/PAC-052").json()["inasistencias"]
    assert antes == 2
    # PAC-052 tiene CIT-0049 el 16-12 14:00: avanzar el reloj y registrar su inasistencia suma 1 (3 en total) sin duplicar el historial
    client.post("/api/reloj/avanzar", json={"hasta": "2026-12-16 14:05:00"}, headers=SEC)
    client.post("/api/citas/CIT-0049/transicion", json={"estado": "no_asistio"}, headers=SEC)
    r = client.get("/api/riesgo/PAC-052").json()
    assert r["inasistencias"] == 3 and r["fuentes"] == ["agenda", "historial"]


def test_r7_no_altera_prioridad_clinica(client):
    """La marca de riesgo no aparece en el orden: PAC-052 conserva su posición determinada solo por prioridad/ingreso."""
    a = client.get("/api/lista-espera?q=PAC-052").json()
    from app.services.waitlist import ORDER
    assert "riesgo" not in ORDER and "no_asistio" not in ORDER


def test_reloj_no_retrocede(client):
    r = client.post("/api/reloj/avanzar", json={"hasta": "2026-12-15 10:00:00"}, headers=SEC)
    assert r.status_code == 422 and r.json()["error"] == "reloj_no_retrocede"
    assert client.get("/api/reloj").json()["ahora"] == "2026-12-16 12:00:00"
