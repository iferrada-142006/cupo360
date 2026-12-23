"""Pruebas de la versión final: hallazgos 1/4/6/7, R1–R7, agendar, «qué esperar», perfiles, sesiones, resumen y llamadas.

Reloj inicial de todas las pruebas: miércoles 16-12-2026 12:00 (datos ficticios).
"""
import csv
import io
import itertools
import threading
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text, select, func
from sqlalchemy.exc import DBAPIError, IntegrityError

from conftest import SEC, JEF, set_clock, cancelar, candidatos
from app.main import create_app
from app.models import (Cita, CitaEvento, Cupo, EsperaEntrada, HistorialAsistencia, Oferta, OfertaEvento, Paciente, Profesional, Box,
                        Recordatorio, PRIORIDADES, ESTADOS_CITA)
from app.services import agenda, waitlist

FMT = "%Y-%m-%d %H:%M:%S"


# ---------------------------------------------------------------- utilidades
def nuevo_paciente(SF, pid):
    with SF.begin() as s:
        if not s.get(Paciente, pid):
            s.add(Paciente(id=pid))
    return pid


def nuevo_prof(SF, pid="PROF-90", box="B90", esp="3", centro="CEN-01"):
    """Profesional y box adicionales (sin citas) para armar choques de horario sin tocar la agenda original."""
    with SF.begin() as s:
        if not s.get(Profesional, pid):
            s.add(Profesional(id=pid, centro_id=centro, especialidad_codigo=esp))
        if not s.get(Box, (centro, box)):
            s.add(Box(centro_id=centro, codigo=box))
    return pid, box


def espera(SF, pac, esp="3", centro="CEN-01", prioridad="Alta", fecha="2026-11-01"):
    nuevo_paciente(SF, pac)
    with SF.begin() as s:
        e = EsperaEntrada(paciente_id=pac, especialidad_codigo=esp, centro_id=centro, prioridad=prioridad,
                          prioridad_rank=PRIORIDADES[prioridad], fecha_ingreso=fecha)
        s.add(e)
        s.flush()
        return e.id


def cita_directa(SF, pac, prof, box, inicio, dur=30, estado="agendada", centro="CEN-01", esp="3"):
    """Inserta una cita por SQL (pasa por los triggers de la BD, no por la API)."""
    ini = inicio if isinstance(inicio, datetime) else datetime.fromisoformat(inicio)
    with SF.begin() as s:
        s.execute(text("""INSERT INTO citas (id,centro_id,inicio,fin,duracion_min,profesional_id,box,especialidad_codigo,tipo_consulta_codigo,
                          paciente_id,estado,origen,creada_en) VALUES (:id,:c,:i,:f,:d,:p,:b,:e,'1',:pac,:st,'agenda_original','2026-12-16 12:00:00')"""),
                  dict(id=f"CIT-T{abs(hash((pac, str(ini), box))) % 10**6}", c=centro, i=ini.strftime(FMT), f=(ini + timedelta(minutes=dur)).strftime(FMT),
                       d=dur, p=prof, b=box, e=esp, pac=pac, st=estado))


def eventos_cita(SF, cita_id):
    with SF() as s:
        return [(e.estado_anterior, e.estado_nuevo) for e in s.scalars(select(CitaEvento).where(CitaEvento.cita_id == cita_id).order_by(CitaEvento.id))]


def cupo_de(client, cita_id):
    return next(c for c in client.get("/api/cupos").json()["items"] if c["cita_origen_id"] == cita_id)


def app_archivo(tmp_path, nombre="f.db"):
    app = create_app(str(tmp_path / nombre))
    return app, TestClient(app)


# ---------------------------------------------------------------- Hallazgo 1
IMPORTADAS = ["CIT-0052", "CIT-0092", "CIT-0097", "CIT-0146", "CIT-0148"]


def test_h1_cinco_canceladas_importadas_son_cupos_liberados(client):
    cupos = client.get("/api/cupos").json()["items"]
    assert sorted(c["cita_origen_id"] for c in cupos) == IMPORTADAS
    assert all(c["origen"] == "importada" and c["estado"] == "disponible" for c in cupos)


def test_h1_razonamiento_en_la_bitacora(client):
    for c in client.get("/api/cupos").json()["items"]:
        evs = client.get(f"/api/eventos?cupo_id={c['id']}").json()["items"]
        lib = [e for e in evs if e["tipo"] == "cupo_liberado"]
        assert len(lib) == 1
        assert c["cita_origen_id"] in lib[0]["detalle"] and "importada" in lib[0]["detalle"] and "R2" in lib[0]["detalle"]
        assert lib[0]["actor"] == "importacion"


def test_h1_cit0052_reproduce_ca1_ca2(client):
    cupo = cupo_de(client, "CIT-0052")
    assert [c["paciente_id"] for c in candidatos(client, cupo["id"])][:2] == ["PAC-022", "PAC-014"]
    ini = client.post(f"/api/cupos/{cupo['id']}/recuperacion", headers=SEC).json()
    assert client.get(f"/api/ofertas?cupo_id={cupo['id']}").json()["items"][0]["paciente_id"] == "PAC-022"   # CA1
    rr = client.post(f"/api/ofertas/{ini['oferta_id']}/respuesta", json={"respuesta": "rechaza"}, headers=SEC).json()
    assert rr["siguiente_paciente"] == "PAC-014"                                                              # CA2
    assert len(client.get(f"/api/ofertas?cupo_id={cupo['id']}").json()["items"]) == 2


def test_h1_pantallas_no_abren_vacias(client):
    r = client.get("/api/resumen").json()
    assert r["cifras"]["liberadas"]["n"] == 5 and r["cifras"]["liberadas"]["casos"]
    p = client.get("/api/panel").json()
    assert p["indicadores"]["cupos_liberados_verificados"] == 5
    assert len(client.get("/api/llamadas").json()["horas_por_llenar"]) == 5
    assert client.get("/api/contadores").json()["llamadas"] >= 5


# ---------------------------------------------------------------- Hallazgo 4
def test_h4_llegada_otro_dia_falla_y_no_deja_estado_a_medias(client, SF):
    r = client.post("/api/citas/CIT-0076/llegada", headers=SEC)       # agendada del 17-12; hoy es 16-12
    assert r.status_code == 422 and r.json()["error"] == "llegada_otro_dia"
    assert r.json()["mensaje"]
    assert client.get("/api/citas/CIT-0076").json()["estado"] == "agendada"       # no quedó «confirmada» a medias
    assert eventos_cita(SF, "CIT-0076") == [(None, "agendada")]


def test_h4_llegada_de_hoy_registra_dos_transiciones(client, SF):
    r = client.post("/api/citas/CIT-0049/llegada", headers=SEC)       # agendada de hoy 14:00
    assert r.status_code == 200
    assert [tuple(t) for t in r.json()["transiciones"]] == [("agendada", "confirmada"), ("confirmada", "llego")]
    assert eventos_cita(SF, "CIT-0049") == [(None, "agendada"), ("agendada", "confirmada"), ("confirmada", "llego")]
    assert client.get("/api/citas/CIT-0049").json()["estado"] == "llego"


def test_h4_llegada_repetida_no_duplica(client, SF):
    client.post("/api/citas/CIT-0049/llegada", headers=SEC)
    r = client.post("/api/citas/CIT-0049/llegada", headers=SEC)
    assert r.status_code == 200 and r.json()["repetida"] is True and r.json()["transiciones"] == []
    assert len(eventos_cita(SF, "CIT-0049")) == 3


def test_h4_llegada_de_confirmada_de_hoy_es_una_transicion(client, SF):
    cid = next(i["id"] for i in client.get("/api/agenda?fecha=2026-12-16&estado=confirmada").json()["items"])
    r = client.post(f"/api/citas/{cid}/llegada", headers=SEC)
    assert r.status_code == 200 and [tuple(t) for t in r.json()["transiciones"]] == [("confirmada", "llego")]


def _ofrece_llego(a):
    return any(x and x["accion"] == "llego" for x in (a["principal"], a["secundaria"], a.get("tambien")))


@pytest.mark.parametrize("hora_reloj", ["2026-12-16 12:00:00", "2026-12-17 12:00:00", "2026-12-18 08:00:00"])
def test_h4_acciones_ui_nunca_ofrece_llego_a_otro_dia(client, SF, hora_reloj):
    set_clock(SF, hora_reloj)
    hoy = hora_reloj[:10]
    for f in ("2026-12-16", "2026-12-17", "2026-12-18"):
        for c in client.get(f"/api/agenda?fecha={f}").json()["items"]:
            if f != hoy and c["estado"] in ("agendada", "confirmada"):
                assert not _ofrece_llego(c["acciones_ui"]), (hoy, c["id"], c["inicio"], c["acciones_ui"])
            if f == hoy and c["estado"] in ("agendada", "confirmada"):
                assert _ofrece_llego(c["acciones_ui"]), (hoy, c["id"])      # el mismo día sí se ofrece
            assert all(a["estado"] != "llego" for a in c["acciones"]) or f == hoy


# ---------------------------------------------------------------- Hallazgo 6
def test_h6_vendra_confirma_todas_las_citas_de_la_persona(client, SF):
    # PAC-144 tiene CIT-0076 (agendada, 17-12) y CIT-0062 (confirmada, 17-12)
    r = client.post("/api/llamadas/confirmacion", json={"cita_ids": ["CIT-0076", "CIT-0062"], "resultado": "vendra"}, headers=SEC)
    assert r.status_code == 200
    por = {c["cita_id"]: c for c in r.json()["citas"]}
    assert por["CIT-0076"]["estado"] == "confirmada" and por["CIT-0062"]["resultado"] == "vendra"
    assert client.get("/api/citas/CIT-0076").json()["estado"] == "confirmada"
    with SF() as s:
        rs = s.scalars(select(Recordatorio).where(Recordatorio.paciente_id == "PAC-144")).all()
        assert sorted((x.cita_id, x.resultado) for x in rs) == [("CIT-0062", "vendra"), ("CIT-0076", "vendra")]
    g = [g for g in client.get("/api/llamadas").json()["por_confirmar"] if g["paciente_id"] == "PAC-144"]
    assert g == []                      # dijo que vendrá: sale de la cola


def test_h6_pac105_cuatro_citas_en_una_llamada(client, SF):
    ids = ["CIT-0100", "CIT-0118", "CIT-0128", "CIT-0145"]
    g = [g for g in client.get("/api/llamadas?dias=3").json()["por_confirmar"] if g["paciente_id"] == "PAC-105"]
    assert len(g) == 1 and sorted(c["cita_id"] for c in g[0]["citas"]) == sorted(ids)
    r = client.post("/api/llamadas/confirmacion", json={"cita_ids": ids, "resultado": "vendra"}, headers=SEC).json()
    assert len(r["citas"]) == 4
    with SF() as s:
        assert s.scalar(select(func.count()).select_from(Recordatorio).where(Recordatorio.paciente_id == "PAC-105", Recordatorio.resultado == "vendra")) == 4
    assert not [g for g in client.get("/api/llamadas?dias=3").json()["por_confirmar"] if g["paciente_id"] == "PAC-105"]


def test_h6_no_vendra_cancela_con_motivo_y_libera_cupo(client, SF):
    r = client.post("/api/llamadas/confirmacion", json={"cita_ids": ["CIT-0076"], "resultado": "no_vendra", "motivo": "enfermedad"}, headers=SEC).json()
    c = r["citas"][0]
    assert c["estado"] == "cancelada" and c["libera_cupo"] is True and r["cupos_liberados"] == [c["cupo_id"]]
    assert r["ofrecer_ahora"]["cupo_id"] == c["cupo_id"] and r["ofrecer_ahora"]["paciente_id"]
    d = client.get("/api/citas/CIT-0076").json()
    assert d["estado"] == "cancelada" and d["motivo_cancelacion"] == "enfermedad"
    with SF() as s:
        assert s.scalar(select(Recordatorio.resultado).where(Recordatorio.cita_id == "CIT-0076")) == "no_vendra"
    # ofrecer_ahora coincide con el primer candidato real del cupo
    assert r["ofrecer_ahora"]["paciente_id"] == candidatos(client, c["cupo_id"])[0]["paciente_id"]


def test_h6_no_vendra_motivo_por_defecto_y_motivo_invalido(client):
    r = client.post("/api/llamadas/confirmacion", json={"cita_ids": ["CIT-0076"], "resultado": "no_vendra", "motivo": "porque_si"}, headers=SEC)
    assert r.status_code == 422 and r.json()["error"] == "motivo_invalido"
    assert client.get("/api/citas/CIT-0076").json()["estado"] == "agendada"
    client.post("/api/llamadas/confirmacion", json={"cita_ids": ["CIT-0076"], "resultado": "no_vendra"}, headers=SEC)
    assert client.get("/api/citas/CIT-0076").json()["motivo_cancelacion"] == "no_lo_dijo"


def test_h6_no_vendra_con_menos_de_60_min_no_libera(client, SF):
    set_clock(SF, "2026-12-17 09:45:00")      # CIT-0076 a las 10:30 -> 45 min
    r = client.post("/api/llamadas/confirmacion", json={"cita_ids": ["CIT-0076"], "resultado": "no_vendra"}, headers=SEC).json()
    assert r["citas"][0]["libera_cupo"] is False and r["cupos_liberados"] == [] and r["ofrecer_ahora"] is None


def test_h6_no_contesta_se_registra_y_sigue_en_la_cola(client, SF):
    antes = [g for g in client.get("/api/llamadas").json()["por_confirmar"] if g["paciente_id"] == "PAC-052"][0]
    assert antes["citas"][0]["intentos"] == 0 and antes["citas"][0]["ultimo_intento"] is None
    r = client.post("/api/llamadas/confirmacion", json={"cita_ids": ["CIT-0049"], "resultado": "no_contesta"}, headers=SEC)
    assert r.status_code == 200
    assert client.get("/api/citas/CIT-0049").json()["estado"] == "agendada"
    g = [g for g in client.get("/api/llamadas").json()["por_confirmar"] if g["paciente_id"] == "PAC-052"][0]
    assert g["citas"][0]["intentos"] == 1 and g["citas"][0]["ultimo_intento"]["resultado"] == "no_contesta"
    client.post("/api/llamadas/confirmacion", json={"cita_ids": ["CIT-0049"], "resultado": "no_contesta"}, headers=SEC)
    g = [g for g in client.get("/api/llamadas").json()["por_confirmar"] if g["paciente_id"] == "PAC-052"][0]
    assert g["citas"][0]["intentos"] == 2
    with SF() as s:
        assert [x.resultado for x in s.scalars(select(Recordatorio).where(Recordatorio.cita_id == "CIT-0049"))] == ["no_contesta"] * 2


def test_h6_validaciones_de_confirmacion(client):
    post = lambda b: client.post("/api/llamadas/confirmacion", json=b, headers=SEC)  # noqa
    assert post({"cita_ids": ["CIT-0076"], "resultado": "quizas"}).json()["error"] == "resultado_invalido"
    assert post({"cita_ids": [], "resultado": "vendra"}).json()["error"] == "sin_citas"
    assert post({"cita_ids": ["CIT-0076", "CIT-0061"], "resultado": "vendra"}).json()["error"] == "varias_personas"
    assert post({"cita_ids": ["CIT-0052"], "resultado": "vendra"}).status_code == 409      # cancelada: no se gestiona por llamada
    assert post({"cita_ids": ["CIT-9999"], "resultado": "vendra"}).status_code == 404


# ---------------------------------------------------------------- Hallazgo 7
def test_h7_motivo_invalido_422_y_no_cancela(client):
    r = client.post("/api/citas/CIT-0068/transicion", json={"estado": "cancelada", "motivo": "me_dio_flojera"}, headers=SEC)
    assert r.status_code == 422 and r.json()["error"] == "motivo_invalido" and "validos" in r.json()
    assert client.get("/api/citas/CIT-0068").json()["estado"] == "confirmada"
    assert client.get("/api/cupos").json()["items"].__len__() == 5


@pytest.mark.parametrize("motivo", ["enfermedad", "trabajo_estudio", "transporte", "ya_se_atendio", "error_agenda", "otro", "no_lo_dijo"])
def test_h7_motivo_valido_se_guarda(client, motivo):
    r = client.post("/api/citas/CIT-0068/transicion", json={"estado": "cancelada", "motivo": motivo}, headers=SEC)
    assert r.status_code == 200
    d = client.get("/api/citas/CIT-0068").json()
    assert d["motivo_cancelacion"] == motivo
    item = next(i for i in client.get("/api/agenda?fecha=2026-12-17").json()["items"] if i["id"] == "CIT-0068")
    assert item["motivo_cancelacion"] == motivo


def test_h7_sin_motivo_queda_no_lo_dijo_y_aparece_en_resumen(client):
    cancelar(client, "CIT-0068")
    cancelar(client, "CIT-0076")
    client.post("/api/citas/CIT-0069/transicion", json={"estado": "cancelada", "motivo": "transporte"}, headers=SEC)
    m = {x["codigo"]: x["n"] for x in client.get("/api/resumen?alcance=todo").json()["causas"]["motivos_cancelacion"]}
    assert m["no_lo_dijo"] == 2 and m["transporte"] == 1 and m["sin_dato"] == 5


# ---------------------------------------------------------------- R1: tabla completa de transiciones
PERMITIDAS = {("agendada", "confirmada"), ("confirmada", "llego"), ("llego", "atendida"), ("agendada", "cancelada"),
              ("confirmada", "cancelada"), ("agendada", "no_asistio"), ("confirmada", "no_asistio")}
INI = datetime(2026, 12, 17, 10, 30)     # CIT-0076, agendada, PROF-01 B1


def _llevar_a(client, SF, estado):
    """Deja CIT-0076 en `estado` usando solo transiciones válidas; el reloj queda antes del inicio (salvo no_asistio, después)."""
    set_clock(SF, "2026-12-17 08:30:00")
    cid = "CIT-0076"
    pasos = {"agendada": [], "confirmada": ["confirmada"], "llego": ["confirmada", "llego"], "atendida": ["confirmada", "llego", "atendida"],
             "cancelada": ["cancelada"], "no_asistio": ["no_asistio"]}[estado]
    for p in pasos:
        if p == "no_asistio":
            set_clock(SF, "2026-12-17 10:35:00")
        r = client.post(f"/api/citas/{cid}/transicion", json={"estado": p}, headers=SEC)
        assert r.status_code == 200, (estado, p, r.text)
    assert client.get(f"/api/citas/{cid}").json()["estado"] == estado


@pytest.mark.parametrize("de,a", list(itertools.product(ESTADOS_CITA, ESTADOS_CITA)))
def test_r1_tabla_completa_via_api(client, SF, de, a):
    _llevar_a(client, SF, de)
    # el momento correcto para cada destino: la inasistencia exige que la hora ya haya comenzado; las demás, mismo día y antes de empezar
    set_clock(SF, "2026-12-17 10:40:00" if a == "no_asistio" else "2026-12-17 08:30:00") if de != "no_asistio" else None
    n_ev = len(eventos_cita(SF, "CIT-0076"))
    r = client.post("/api/citas/CIT-0076/transicion", json={"estado": a}, headers=SEC)
    if (de, a) in PERMITIDAS:
        assert r.status_code == 200, r.text
        assert client.get("/api/citas/CIT-0076").json()["estado"] == a
        assert len(eventos_cita(SF, "CIT-0076")) == n_ev + 1
    else:
        assert r.status_code in (409, 422), r.text
        j = r.json()
        assert j["error"] == "transicion_invalida" and de in j["mensaje"] and a in j["mensaje"]
        if de in ("atendida", "cancelada", "no_asistio"):
            assert "terminal" in j["mensaje"]
        assert client.get("/api/citas/CIT-0076").json()["estado"] == de        # no cambió nada
        assert len(eventos_cita(SF, "CIT-0076")) == n_ev


def test_r1_estado_desconocido(client):
    r = client.post("/api/citas/CIT-0068/transicion", json={"estado": "teletransportada"}, headers=SEC)
    assert r.status_code == 422 and r.json()["error"] == "estado_invalido"


def test_r1_cita_inexistente_404(client):
    assert client.post("/api/citas/CIT-9999/transicion", json={"estado": "confirmada"}, headers=SEC).status_code == 404


# ---------------------------------------------------------------- R2
@pytest.mark.parametrize("mins,libera", [(61, True), (60, True), (59, False), (30, False)])
def test_r2_cancelacion_a_n_minutos(client, SF, mins, libera):
    set_clock(SF, (datetime(2026, 12, 17, 10, 0) - timedelta(minutes=mins)).isoformat(sep=" "))
    previa = client.get("/api/citas/CIT-0068/si-cancela").json()          # el diálogo anuncia lo mismo que ocurrirá
    assert previa["libera_cupo"] is libera and previa["minutos_anticipacion"] == mins
    r = cancelar(client, "CIT-0068").json()
    assert r["libera_cupo"] is libera and (r["cupo_id"] is not None) == libera
    assert any(c["cita_origen_id"] == "CIT-0068" for c in client.get("/api/cupos").json()["items"]) is libera
    ev = [e["tipo"] for e in client.get("/api/eventos").json()["items"] if e["cupo_id"] == r["cupo_id"]] if libera else []
    assert ("cupo_liberado" in ev) is libera


def test_r2_no_asistio_nunca_libera(client, SF):
    for cid, hora in (("CIT-0068", "2026-12-17 10:00:00"), ("CIT-0060", "2026-12-17 09:30:01")):
        set_clock(SF, hora)
        r = client.post(f"/api/citas/{cid}/transicion", json={"estado": "no_asistio"}, headers=SEC).json()
        assert r["libera_cupo"] is False and r["cupo_id"] is None
    assert not any(c["cita_origen_id"] in ("CIT-0068", "CIT-0060") for c in client.get("/api/cupos").json()["items"])


# ---------------------------------------------------------------- R3 / R4
def test_r3_empate_prioridad_y_fecha_se_resuelve_por_codigo_de_persona(client, SF):
    """Misma prioridad y misma fecha: desempate por código de persona (R3), aunque se hayan registrado en otro orden; nunca por riesgo ni por otra cosa."""
    espera(SF, "PAC-X02", prioridad="Alta", fecha="2026-11-28")      # misma prioridad/fecha que PAC-022; registrada DESPUÉS
    espera(SF, "PAC-X01", prioridad="Alta", fecha="2026-11-28")
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    orden = [c["paciente_id"] for c in candidatos(client, cupo)]
    assert orden[:4] == ["PAC-022", "PAC-X01", "PAC-X02", "PAC-014"]
    lista = [i["paciente_id"] for i in client.get("/api/lista-espera?centro=CEN-01&especialidad=3&estado=vigente").json()["items"]]
    assert lista[:4] == orden[:4]
    assert client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    assert client.get(f"/api/ofertas?cupo_id={cupo}").json()["items"][0]["paciente_id"] == "PAC-022"


def test_r3_prioridad_pesa_mas_que_antiguedad(client, SF):
    espera(SF, "PAC-X03", prioridad="Baja", fecha="2020-01-01")       # la más antigua de todas, pero Baja
    espera(SF, "PAC-X04", prioridad="Media", fecha="2026-12-15")
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    orden = [c["paciente_id"] for c in candidatos(client, cupo)]
    assert orden.index("PAC-X04") < orden.index("PAC-X03") and orden.index("PAC-014") < orden.index("PAC-X04")


def test_r4_otro_centro_no_es_elegible(client):
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    cands = client.get(f"/api/cupos/{cupo}").json()["candidatos"]
    p70 = next(c for c in cands if c["paciente_id"] == "PAC-070")
    assert not p70["elegible"] and p70["motivo_codigo"] == "otro_centro" and "CEN-02" in p70["motivo"]
    assert "PAC-070" not in [c["paciente_id"] for c in candidatos(client, cupo)]
    ofertas = []
    ini = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()
    assert "PAC-070" not in ini["mensaje"]


def test_r4_otra_especialidad_no_aparece(client):
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]         # Cardiología
    ids = {c["paciente_id"] for c in client.get(f"/api/cupos/{cupo}").json()["candidatos"]}
    derm = {i["paciente_id"] for i in client.get("/api/lista-espera?especialidad=12&centro=CEN-01").json()["items"]}
    cardio_ids = {i["paciente_id"] for i in client.get("/api/lista-espera?especialidad=3").json()["items"]}
    assert derm and not (derm - cardio_ids) & ids
    assert ids == cardio_ids


def test_r4_choque_de_horario_por_intervalo(client, SF):
    """CIT-0088 (Dermatología 17-12 11:00-11:30). PAC-060 ya tiene CIT-0086 a las 11:00: se salta a PAC-061.
    Un choque PARCIAL también excluye; una cita contigua (que termina a las 11:00 o empieza a las 11:30) no."""
    prof, box = nuevo_prof(SF)
    cupo = cancelar(client, "CIT-0088").json()["cupo_id"]
    ids = [c["paciente_id"] for c in candidatos(client, cupo)]
    assert "PAC-060" not in ids and ids[0] == "PAC-061"
    # choque parcial al final del cupo (11:15-11:45) -> PAC-061 queda fuera
    cita_directa(SF, "PAC-061", prof, box, "2026-12-17 11:15")
    cands = {c["paciente_id"]: c for c in client.get(f"/api/cupos/{cupo}").json()["candidatos"]}
    assert cands["PAC-061"]["motivo_codigo"] == "conflicto_horario" and cands["PAC-060"]["motivo_codigo"] == "conflicto_horario"
    assert "PAC-061" not in [c["paciente_id"] for c in candidatos(client, cupo)]


def test_r4_choque_parcial_inicio_y_contiguas(client, SF):
    prof, box = nuevo_prof(SF)
    nuevo_prof(SF, "PROF-91", "B91")
    cupo = cancelar(client, "CIT-0088").json()["cupo_id"]
    cita_directa(SF, "PAC-061", prof, box, "2026-12-17 10:45")            # 10:45-11:15 solapa el inicio
    cita_directa(SF, "PAC-056", prof, "B91" if False else box, "2026-12-17 11:30")   # 11:30-12:00 contigua
    ids = [c["paciente_id"] for c in candidatos(client, cupo)]
    assert "PAC-061" not in ids and "PAC-056" in ids


def test_r4_cita_cancelada_o_no_asistio_no_bloquea(client, SF):
    prof, box = nuevo_prof(SF)
    cupo = cancelar(client, "CIT-0088").json()["cupo_id"]
    cita_directa(SF, "PAC-061", prof, box, "2026-12-17 11:00", estado="cancelada")
    assert candidatos(client, cupo)[0]["paciente_id"] == "PAC-061"


def test_r4_no_se_ofrece_dos_veces_el_mismo_cupo(client):
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    vistos = []
    oid = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    for _ in range(3):
        r = client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "rechaza"}, headers=SEC).json()
        vistos.append(r["siguiente_paciente"])
        oid = r["siguiente_oferta_id"]
    assert len(set(vistos)) == 3


# ---------------------------------------------------------------- R7
def _hist(SF, pac, *fechas):
    nuevo_paciente(SF, pac)
    with SF.begin() as s:
        for i, f in enumerate(fechas):
            s.add(HistorialAsistencia(paciente_id=pac, fecha=f, estado_final="no_asistio", secuencia=i))


@pytest.mark.parametrize("fechas,n,marca", [
    (["2026-09-17", "2026-12-15"], 2, True),      # exactamente 90 días atrás: incluido
    (["2026-09-16", "2026-12-15"], 1, False),     # 91 días atrás: excluido
    (["2026-12-16", "2026-12-01"], 2, True),      # el propio día de referencia cuenta
    (["2026-12-01"], 1, False),                    # una sola inasistencia no marca
    (["2026-09-16", "2026-09-10", "2026-08-01"], 0, False),
    (["2026-09-17", "2026-09-18", "2026-12-15"], 3, True),
])
def test_r7_bordes_de_la_ventana(client, SF, fechas, n, marca):
    _hist(SF, "PAC-R7", *fechas)
    r = client.get("/api/riesgo/PAC-R7").json()
    assert r["inasistencias"] == n and r["marca_riesgo"] is marca
    assert r["ventana"] == {"desde": "2026-09-17", "hasta": "2026-12-16", "limites_incluidos": True}


def test_r7_la_ventana_se_mueve_con_el_reloj(client, SF):
    _hist(SF, "PAC-R7", "2026-09-17", "2026-12-15")
    assert client.get("/api/riesgo/PAC-R7").json()["marca_riesgo"] is True
    set_clock(SF, "2026-12-17 08:00:00")          # ahora la ventana empieza el 18-09: la del 17-09 sale
    r = client.get("/api/riesgo/PAC-R7").json()
    assert r["inasistencias"] == 1 and r["marca_riesgo"] is False


def test_r7_ca5_pac052_y_frase(client):
    r = client.get("/api/riesgo/PAC-052").json()
    assert r["marca_riesgo"] is True and r["fechas"] == ["2026-10-05", "2026-11-20"]
    assert r["frase"] == "Faltó 2 veces en los últimos 90 días: 5 de octubre y 20 de noviembre."
    it = next(i for i in client.get("/api/agenda?fecha=2026-12-16").json()["items"] if i["paciente_id"] == "PAC-052")
    assert it["riesgo"]["marca"] is True and it["riesgo"]["inasistencias"] == 2


def test_r7_marca_no_cambia_el_orden_de_la_espera(client, SF):
    antes = [i["paciente_id"] for i in client.get("/api/lista-espera?limit=500").json()["items"]]
    _hist(SF, "PAC-022", "2026-11-01", "2026-11-02", "2026-12-01") if False else None
    with SF.begin() as s:
        for i, f in enumerate(("2026-11-01", "2026-11-02", "2026-12-01")):
            s.add(HistorialAsistencia(paciente_id="PAC-022", fecha=f, estado_final="no_asistio", secuencia=i))
    assert client.get("/api/riesgo/PAC-022").json()["marca_riesgo"] is True
    assert [i["paciente_id"] for i in client.get("/api/lista-espera?limit=500").json()["items"]] == antes
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    assert candidatos(client, cupo)[0]["paciente_id"] == "PAC-022"             # sigue primero pese a la marca


# ---------------------------------------------------------------- R5
def test_r5_dos_aceptaciones_simultaneas_una_sola_gana(tmp_path):
    app, c = app_archivo(tmp_path)
    cupo = cancelar(c, "CIT-0068").json()["cupo_id"]
    oid = c.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    res, barrera = [], threading.Barrier(2)

    def go():
        cl = TestClient(app)
        barrera.wait()
        res.append(cl.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "acepta"}, headers=SEC))
    ts = [threading.Thread(target=go) for _ in range(2)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert sorted(r.status_code for r in res) == [200, 409]
    with app.state.SF() as s:
        assert s.scalar(select(func.count()).select_from(Cita).where(Cita.origen == "reemplazo")) == 1
        assert s.scalar(select(func.count()).select_from(OfertaEvento).where(OfertaEvento.tipo == "oferta_aceptada")) == 1
        assert s.get(Cupo, cupo).estado == "recuperado"
        assert s.scalar(select(func.count()).select_from(Cita).where(Cita.paciente_id == "PAC-022", Cita.inicio == datetime(2026, 12, 17, 10))) == 1


def test_r5_bd_rechaza_editar_o_borrar_ofertas_y_bitacora(client, SF):
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    oid = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "rechaza"}, headers=SEC)
    sqls = [f"DELETE FROM ofertas WHERE id={oid}",
            f"UPDATE ofertas SET paciente_id='PAC-031' WHERE id={oid}",
            f"UPDATE ofertas SET cupo_id=1 WHERE id={oid}",
            f"UPDATE ofertas SET prioridad_snapshot='Baja' WHERE id={oid}",
            f"UPDATE ofertas SET estado='pendiente' WHERE id={oid}",      # una oferta resuelta no revive
            f"UPDATE ofertas SET estado='aceptada' WHERE id={oid}",
            "DELETE FROM oferta_eventos", "UPDATE oferta_eventos SET detalle='x'", "DELETE FROM cita_eventos", "UPDATE cita_eventos SET actor='x'",
            "DELETE FROM cupos", "DELETE FROM citas"]
    for q in sqls:
        with SF() as s:
            with pytest.raises(DBAPIError):
                s.execute(text(q))
                s.commit()
    with SF() as s:
        o = s.get(Oferta, oid)
        assert o.estado == "rechazada" and o.paciente_id == "PAC-022"
        assert s.scalar(select(func.count()).select_from(OfertaEvento)) >= 7


def test_r5_una_sola_oferta_pendiente_por_cupo_en_la_bd(client, SF):
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC)
    with SF() as s:
        o = s.scalars(select(Oferta).where(Oferta.cupo_id == cupo)).one()
        espera_otra = s.scalar(select(EsperaEntrada.id).where(EsperaEntrada.paciente_id == "PAC-014"))
        with pytest.raises(IntegrityError):
            s.execute(text("""INSERT INTO ofertas (cupo_id,espera_id,paciente_id,estado,generada_en,actor,prioridad_snapshot,fecha_ingreso_snapshot,posicion_cola,posicion_candidatos,explicacion)
                              VALUES (:c,:e,'PAC-014','pendiente','2026-12-16 12:00:00','x','Alta','2026-12-01',2,1,'x')"""), {"c": cupo, "e": espera_otra})
            s.commit()
    with SF() as s:   # tampoco la misma persona dos veces por cupo (aunque no esté pendiente)
        with pytest.raises(IntegrityError):
            s.execute(text("""INSERT INTO ofertas (cupo_id,espera_id,paciente_id,estado,generada_en,actor,prioridad_snapshot,fecha_ingreso_snapshot,posicion_cola,posicion_candidatos,explicacion)
                              VALUES (:c,:e,'PAC-022','rechazada','2026-12-16 12:00:00','x','Alta','2026-11-28',1,1,'x')"""), {"c": cupo, "e": o.espera_id})
            s.commit()


def test_r5_repetir_la_accion_no_duplica(client, SF):
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    assert client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).status_code == 200
    n_of = lambda: len(client.get(f"/api/ofertas?cupo_id={cupo}").json()["items"])      # noqa
    n_ev = lambda: len(client.get(f"/api/eventos?cupo_id={cupo}").json()["items"])      # noqa
    a, b = n_of(), n_ev()
    for _ in range(3):
        assert client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).status_code == 409
    assert (n_of(), n_ev()) == (a, b) == (1, 2)
    oid = client.get(f"/api/ofertas?cupo_id={cupo}").json()["items"][0]["id"]
    client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "acepta"}, headers=SEC)
    for r in ("acepta", "rechaza", "no_contesta"):
        assert client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": r}, headers=SEC).status_code == 409
    with SF() as s:
        assert s.scalar(select(func.count()).select_from(Cita).where(Cita.origen == "reemplazo")) == 1
    # cancelar dos veces la misma cita no crea un segundo cupo
    assert cancelar(client, "CIT-0068").status_code == 422
    assert sum(1 for c in client.get("/api/cupos").json()["items"] if c["cita_origen_id"] == "CIT-0068") == 1


def test_r5_respuesta_invalida_y_oferta_inexistente(client):
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    oid = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    assert client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "tal_vez"}, headers=SEC).json()["error"] == "respuesta_invalida"
    assert client.post("/api/ofertas/99999/respuesta", json={"respuesta": "acepta"}, headers=SEC).status_code == 404
    assert client.get(f"/api/ofertas?cupo_id={cupo}&estado=pendiente").json()["items"][0]["id"] == oid


# ---------------------------------------------------------------- R6
def _fila_cita(SF, cid="CIT-0068"):
    with SF() as s:
        c = s.get(Cita, cid)
        return dict(centro=c.centro_id, box=c.box, prof=c.profesional_id, pac=c.paciente_id, ini=c.inicio, fin=c.fin, esp=c.especialidad_codigo)


@pytest.mark.parametrize("que,desfase", [("box", 15), ("box", -15), ("profesional", 15), ("profesional", -15), ("paciente", 15), ("paciente", -15), ("box", 0)])
def test_r6_bd_rechaza_solape_parcial(SF, que, desfase):
    f = _fila_cita(SF)
    prof, box = nuevo_prof(SF)
    nuevo_paciente(SF, "PAC-NUEVO")
    ini = f["ini"] + timedelta(minutes=desfase)
    datos = dict(c=f["centro"], i=ini.strftime(FMT), f=(ini + timedelta(minutes=30)).strftime(FMT), e=f["esp"],
                 p=f["prof"] if que == "profesional" else prof, b=f["box"] if que == "box" else box, pac=f["pac"] if que == "paciente" else "PAC-NUEVO")
    with SF() as s:
        with pytest.raises(DBAPIError) as ei:
            s.execute(text("""INSERT INTO citas (id,centro_id,inicio,fin,duracion_min,profesional_id,box,especialidad_codigo,tipo_consulta_codigo,paciente_id,estado,origen,creada_en)
                              VALUES ('CIT-SOL',:c,:i,:f,30,:p,:b,:e,'1',:pac,'agendada','agenda_original','2026-12-16 12:00:00')"""), datos)
            s.commit()
        assert f"R6_{que.upper()}" in str(ei.value)


def test_r6_bd_acepta_contigua_y_cancelada(SF):
    prof, box = nuevo_prof(SF)
    for p in ("PAC-NUEVO", "PAC-NUEVO2"):
        nuevo_paciente(SF, p)
    base = datetime(2026, 12, 19, 10, 0)
    cita_directa(SF, "PAC-NUEVO", prof, box, base)                                              # [10:00, 10:30)
    cita_directa(SF, "PAC-NUEVO2", prof, box, base + timedelta(minutes=30))                     # contigua por detrás: no solapa
    cita_directa(SF, "PAC-NUEVO", prof, box, base - timedelta(minutes=30))                      # contigua por delante (misma persona, otra hora)
    cita_directa(SF, "PAC-014", prof, box, base + timedelta(minutes=10), estado="cancelada")    # cancelada: no ocupa


def test_r6_box_de_otro_centro_no_choca(SF):
    """El mismo código de box en otro centro es otro box."""
    f = _fila_cita(SF)
    with SF.begin() as s:
        if not s.get(Box, ("CEN-02", f["box"])):
            s.add(Box(centro_id="CEN-02", codigo=f["box"]))
        s.add(Profesional(id="PROF-C2", centro_id="CEN-02", especialidad_codigo="3"))
    nuevo_paciente(SF, "PAC-NUEVO")
    cita_directa(SF, "PAC-NUEVO", "PROF-C2", f["box"], f["ini"], centro="CEN-02")


def test_r6_api_solape_parcial(client):
    c = client.get("/api/citas/CIT-0068").json()
    r = client.post("/api/citas", json={"inicio": "2026-12-17 10:15", "duracion_min": 30, "profesional_id": "PROF-08", "box": c["box"], "paciente_id": "PAC-031"}, headers=SEC)
    assert r.status_code == 409 and r.json()["error"] == "conflicto_box"


# ---------------------------------------------------------------- Agendar hora
def _ocupada(client, prof, box, inicio):
    for f in {inicio[:10]}:
        for c in client.get(f"/api/agenda?fecha={f}").json()["items"]:
            if c["estado"] != "cancelada" and (c["profesional_id"] == prof or c["box"] == box) and c["inicio"] < (datetime.fromisoformat(inicio) + timedelta(minutes=30)).strftime(FMT) \
                    and c["fin"] > inicio:
                return True
    return False


def test_agendar_horas_son_validas(client):
    r = client.get("/api/agendar/horas?especialidad=3&desde=2026-12-16&hasta=2026-12-18&limite=300").json()
    assert r["items"] and r["espera"]["n"] >= 1 and r["horario"]
    cupos = [c for c in client.get("/api/cupos").json()["items"] if c["estado"] not in ("recuperado", "expirado")]
    for it in r["items"]:
        ini = datetime.fromisoformat(it["inicio"])
        assert ini > datetime(2026, 12, 16, 12)                                             # futura
        assert ini.weekday() < 5 and ((9, 0) <= (ini.hour, ini.minute) <= (11, 30) or (14, 0) <= (ini.hour, ini.minute) <= (15, 0))   # en horario
        assert (datetime.fromisoformat(it["fin"]) - ini) == timedelta(minutes=30) and it["texto"]
        assert not _ocupada(client, it["profesional_id"], it["box"], it["inicio"]), it                    # sin choque
        assert not any(c["inicio"] < it["fin"] and c["fin"] > it["inicio"] and (c["profesional_id"] == it["profesional_id"] or c["box"] == it["box"]) for c in cupos)  # sin cupos liberados
    claves = [(i["inicio"], i["profesional_id"]) for i in r["items"]]
    assert claves == sorted(claves)


def test_agendar_horas_excluye_horas_del_paciente_y_respeta_limite(client):
    r = client.get("/api/agendar/horas?especialidad=3&desde=2026-12-17&hasta=2026-12-17&paciente_id=PAC-144&limite=300").json()
    assert not any(i["inicio"] == "2026-12-17 09:30:00" or i["inicio"] == "2026-12-17 10:30:00" for i in r["items"])     # PAC-144 ya tiene CIT-0062 y CIT-0076
    assert len(client.get("/api/agendar/horas?especialidad=3&limite=5").json()["items"]) == 5
    assert client.get("/api/agendar/horas?especialidad=999").status_code == 404
    assert client.get("/api/agendar/horas?especialidad=3&desde=2026-01-01&hasta=2026-12-31").status_code == 400


def _ag(client, pac, prof, inicio, **kw):
    return client.post("/api/agendar", json={"paciente_id": pac, "profesional_id": prof, "inicio": inicio, **kw}, headers=SEC)


def test_agendar_conflicto_box_con_alternativa(client, SF):
    nuevo_paciente(SF, "PAC-N1")
    r = _ag(client, "PAC-N1", "PROF-01", "2026-12-17 09:30")
    assert r.status_code == 409 and r.json()["error"] == "conflicto_box"
    assert "La siguiente libre es a las" in r.json()["mensaje"] and r.json()["alternativa"]


def test_agendar_conflicto_profesional(client, SF):
    nuevo_paciente(SF, "PAC-N1")
    nuevo_prof(SF, "PROF-90", "B90")
    # PROF-01 ocupado a las 09:30 en B1; se pide otro box libre
    r = _ag(client, "PAC-N1", "PROF-01", "2026-12-17 09:30", box="B90")
    assert r.status_code == 409 and r.json()["error"] == "conflicto_profesional" and "PROF-01" in r.json()["mensaje"]


def test_agendar_conflicto_paciente(client, SF):
    nuevo_prof(SF, "PROF-90", "B90")
    r = _ag(client, "PAC-144", "PROF-90", "2026-12-17 09:30", box="B90")        # PAC-144 tiene CIT-0062 (Traumatología) a esa hora
    assert r.status_code == 409 and r.json()["error"] == "conflicto_paciente"
    assert "PAC-144 ya tiene hora de" in r.json()["mensaje"] and "09:30" in r.json()["mensaje"] and r.json()["cita_id"] == "CIT-0062"


def test_agendar_hora_pasada(client, SF):
    nuevo_paciente(SF, "PAC-N1")
    r = _ag(client, "PAC-N1", "PROF-06", "2026-12-16 11:00")
    assert r.status_code == 409 and r.json()["error"] == "hora_pasada" and "ya pasó" in r.json()["mensaje"]
    assert "Elige una desde las" in r.json()["mensaje"]
    assert _ag(client, "PAC-N1", "PROF-06", "2026-12-16 12:00").json()["error"] == "hora_pasada"      # «ahora» exacto también es pasada


def test_agendar_cupo_liberado_lleva_a_llamadas(client, SF):
    nuevo_paciente(SF, "PAC-N1")
    cupo = cupo_de(client, "CIT-0052")
    r = _ag(client, "PAC-N1", "PROF-01", "2026-12-17 09:00", motivo_espera="x")
    assert r.status_code == 409 and r.json()["error"] == "cupo_liberado" and r.json()["cupo_id"] == cupo["id"]
    assert "Llamadas" in r.json()["mensaje"]
    # tampoco por otro profesional del mismo box
    nuevo_prof(SF, "PROF-90", "B90")
    assert _ag(client, "PAC-N1", "PROF-90", "2026-12-17 09:00", box="B1", motivo_espera="x").json()["error"] == "cupo_liberado"


def test_agendar_hay_espera_y_reintento_con_motivo(client, SF):
    nuevo_paciente(SF, "PAC-N1")
    r = _ag(client, "PAC-N1", "PROF-02", "2026-12-17 14:00")
    assert r.status_code == 409 and r.json()["error"] == "hay_espera"
    e = r.json()["espera"]
    assert e["n"] >= 1 and e["primera"] == "PAC-022" and "PAC-022" in r.json()["mensaje"]
    assert client.get("/api/agenda?fecha=2026-12-17&q=PAC-N1").json()["total"] == 0           # nada se creó
    r = _ag(client, "PAC-N1", "PROF-02", "2026-12-17 14:00", motivo_espera="La persona ya estaba en el mostrador")
    assert r.status_code == 201 and r.json()["id"] and r.json()["espera_cerrada_id"] is None and "PAC-N1" in r.json()["resumen"]
    ev = client.get(f"/api/citas/{r.json()['id']}").json()["eventos"]
    assert "mostrador" in ev[0]["nota"]


def test_agendar_sin_horario(client, SF):
    nuevo_paciente(SF, "PAC-N1")
    for ini in ("2026-12-19 09:00", "2026-12-20 10:00", "2026-12-17 13:00", "2026-12-17 08:30", "2026-12-17 15:30", "2026-12-17 12:00"):
        r = _ag(client, "PAC-N1", "PROF-06", ini, motivo_espera="x")
        assert r.status_code == 409 and r.json()["error"] == "sin_horario", ini
    assert _ag(client, "PAC-N1", "PROF-06", "2026-12-17 15:00", motivo_espera="x").status_code == 201     # último bloque válido: 15:00-15:30


def test_agendar_recursos_inexistentes(client, SF):
    nuevo_paciente(SF, "PAC-N1")
    assert _ag(client, "PAC-N1", "PROF-77", "2026-12-17 14:00").status_code == 404
    assert _ag(client, "PAC-NOEXISTE", "PROF-02", "2026-12-17 14:00").status_code == 404


def test_agendar_persona_en_espera_cierra_la_espera(client):
    r = _ag(client, "PAC-022", "PROF-02", "2026-12-17 14:00")          # PAC-022 espera Cardiología en CEN-01; sin motivo_espera
    assert r.status_code == 201
    j = r.json()
    assert j["espera_cerrada_id"]
    e = next(i for i in client.get("/api/lista-espera?estado=asignada").json()["items"] if i["paciente_id"] == "PAC-022")
    assert e["id"] == j["espera_cerrada_id"] and e["cita_asignada_id"] == j["id"]
    f = client.get("/api/fichas/persona/PAC-022").json()
    assert any(x["id"] == j["espera_cerrada_id"] and x["estado"] == "asignada" and x["cita_asignada_id"] == j["id"] for x in f["espera"])
    # ya no es candidato de los cupos de Cardiología
    cupo = cupo_de(client, "CIT-0052")
    assert "PAC-022" not in [c["paciente_id"] for c in candidatos(client, cupo["id"])]
    assert "Cierra la espera" in client.get(f"/api/citas/{j['id']}").json()["eventos"][0]["nota"]


def test_agendar_carrera_dos_a_la_misma_hora(tmp_path):
    app, c = app_archivo(tmp_path)
    with app.state.SF.begin() as s:
        s.add(Paciente(id="PAC-N1")); s.add(Paciente(id="PAC-N2"))
    res, barrera = [], threading.Barrier(2)

    def go(pac):
        barrera.wait()
        res.append(TestClient(app).post("/api/agendar", json={"paciente_id": pac, "profesional_id": "PROF-02", "inicio": "2026-12-17 14:00",
                                                              "motivo_espera": "prueba"}, headers=SEC))
    ts = [threading.Thread(target=go, args=(p,)) for p in ("PAC-N1", "PAC-N2")]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert sorted(r.status_code for r in res) == [201, 409]
    assert next(r for r in res if r.status_code == 409).json()["error"] in ("conflicto_box", "conflicto_profesional")
    with app.state.SF() as s:
        assert s.scalar(select(func.count()).select_from(Cita).where(Cita.inicio == datetime(2026, 12, 17, 14), Cita.profesional_id == "PROF-02", Cita.estado != "cancelada")) == 1


def test_agendar_opciones(client):
    o = client.get("/api/agendar/opciones").json()
    assert o["slot_min"] == 30 and o["horario"] and len(o["profesionales"]) == 8 and all(p["box"] for p in o["profesionales"])
    assert {e["codigo"] for e in o["especialidades"]} >= {"3", "12", "18", "30", "48", "53"}


# ---------------------------------------------------------------- Qué esperar
FRASE_MANANA = "Mañana hay 48 citas. Lo más probable es que falten entre 6 y 15 personas. Conviene confirmar las 19 que aún no responden."


def test_que_esperar_dia_con_datos_iniciales(client):
    j = client.get("/api/que-esperar/dia?fecha=2026-12-17").json()
    assert j["citas"] == 48 and j["sin_confirmar"] == 19 and j["rango"]["min"] == 6 and j["rango"]["max"] == 15
    assert j["frase"] == FRASE_MANANA
    assert j["base"] == {"ausencias": 33, "resultados": 153, "desde": "2026-10-01"}
    assert len(j["como_lo_sabemos"]) == 3 and "8 de cada 10" in j["seguridad"]
    assert 0.8 <= j["rango"]["cobertura"] <= 1


def test_que_esperar_dia_sin_citas_y_hoy(client):
    j = client.get("/api/que-esperar/dia?fecha=2026-12-25").json()
    assert j["citas"] == 0 and j["rango"] is None and j["frase"] == "No hay citas ese día."
    h = client.get("/api/que-esperar/dia?fecha=2026-12-16").json()
    assert h["frase"].startswith("Hoy hay 51 citas.") and "Ya faltaron 9 personas." in h["frase"] and h["rango"]["min"] >= 9


def test_que_esperar_tendencia(client):
    j = client.get("/api/que-esperar/tendencia").json()
    assert (j["antes"]["ausencias"], j["antes"]["resultados"], j["ahora"]["ausencias"], j["ahora"]["resultados"]) == (10, 152, 33, 153)
    assert 0.0001 < j["p_fisher"] < 0.001
    assert j["frase"] == "Desde octubre falta 1 de cada 5 personas. Entre junio y agosto faltaba 1 de cada 15. Es muy difícil que sea casualidad."
    assert "elegidos después de ver los datos" in j["nota_tecnica"]


def test_fisher_valor_conocido():
    from app.services.esperar import fisher_dos_colas
    assert abs(fisher_dos_colas(1, 9, 11, 3) - 0.002759456) < 1e-6          # tabla clásica (Wikipedia, hombres/mujeres)
    assert abs(fisher_dos_colas(5, 5, 5, 5) - 1.0) < 1e-9


def _snapshot_orden(client, cupo):
    return ([(i["paciente_id"], i["especialidad_codigo"], i["posicion_cola"]) for i in client.get("/api/lista-espera?limit=500").json()["items"]],
            [(c["paciente_id"], c["elegible"], c["posicion_candidatos"]) for c in client.get(f"/api/cupos/{cupo}").json()["candidatos"]],
            {k: v["marca_riesgo"] for k, v in ((p, client.get(f"/api/riesgo/{p}").json()) for p in ("PAC-052", "PAC-022", "PAC-014", "PAC-105", "PAC-031"))})


def test_la_estimacion_nunca_cambia_el_orden(client, SF):
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    antes = _snapshot_orden(client, cupo)
    base = client.get("/api/que-esperar/dia?fecha=2026-12-17").json()
    for f in ("2026-12-16", "2026-12-17", "2026-12-18"):
        client.get(f"/api/que-esperar/dia?fecha={f}")
    client.get("/api/que-esperar/tendencia"); client.get("/api/resumen"); client.get("/api/llamadas")
    assert _snapshot_orden(client, cupo) == antes
    # cambian los resultados históricos: cientos de ausencias nuevas desde octubre (la estimación sube) ...
    with SF.begin() as s:
        for i in range(120):
            pid = f"PAC-H{i:03d}"
            s.add(Paciente(id=pid)); s.flush()
            s.add(HistorialAsistencia(paciente_id=pid, fecha="2026-11-10", estado_final="no_asistio", secuencia=0))
    nuevo = client.get("/api/que-esperar/dia?fecha=2026-12-17").json()
    assert nuevo["base"]["ausencias"] == 33 + 120 and nuevo["rango"]["min"] > base["rango"]["min"] and nuevo["frase"] != base["frase"]
    # ... y el orden sigue idéntico
    assert _snapshot_orden(client, cupo) == antes
    # incluso si las inasistencias son de las personas que esperan: la marca R7 cambia por SUS faltas (regla R7), el ORDEN no
    with SF.begin() as s:
        for i, f in enumerate(("2026-11-01", "2026-11-02", "2026-12-01")):
            s.add(HistorialAsistencia(paciente_id="PAC-014", fecha=f, estado_final="no_asistio", secuencia=i))
    o2, c2, m2 = _snapshot_orden(client, cupo)
    assert o2 == antes[0] and c2 == antes[1]
    assert m2["PAC-014"] is True and {k: v for k, v in m2.items() if k != "PAC-014"} == {k: v for k, v in antes[2].items() if k != "PAC-014"}


def test_estimacion_no_toca_la_bd(client, SF):
    def foto():
        with SF() as s:
            return [s.scalar(text(f"SELECT COUNT(*) FROM {t}")) for t in ("citas", "cupos", "ofertas", "oferta_eventos", "cita_eventos", "lista_espera", "recordatorios")]
    a = foto()
    client.get("/api/que-esperar/dia?fecha=2026-12-17"); client.get("/api/que-esperar/tendencia")
    assert foto() == a


# ---------------------------------------------------------------- Perfil jefa
ESCRITURAS = [
    ("/api/citas/CIT-0068/transicion", {"estado": "cancelada"}),
    ("/api/citas/CIT-0049/llegada", None),
    ("/api/agendar", {"paciente_id": "PAC-022", "profesional_id": "PROF-02", "inicio": "2026-12-17 14:00"}),
    ("/api/llamadas/confirmacion", {"cita_ids": ["CIT-0076"], "resultado": "vendra"}),
    ("/api/cupos/1/recuperacion", None),
    ("/api/ofertas/1/respuesta", {"respuesta": "acepta"}),
    ("/api/recordatorios", {"cita_id": "CIT-0076"}),
    ("/api/reloj/avanzar", {"minutos": 30}),
    ("/api/citas", {"inicio": "2026-12-19 09:00", "profesional_id": "PROF-08", "box": "B8", "paciente_id": "PAC-022"}),
]


@pytest.mark.parametrize("url,body", ESCRITURAS)
def test_jefa_no_puede_escribir(client, SF, url, body):
    r = client.post(url, json=body, headers=JEF) if body is not None else client.post(url, headers=JEF)
    assert r.status_code == 403 and r.json()["error"] == "perfil_sin_permiso" and r.json()["mensaje"]
    with SF() as s:   # y no cambió nada
        assert s.scalar(select(func.count()).select_from(Cita)) == 153 and s.scalar(select(func.count()).select_from(Recordatorio)) == 0
        assert s.scalar(select(func.count()).select_from(Oferta)) == 0
    assert client.get("/api/reloj").json()["ahora"] == "2026-12-16 12:00:00"


@pytest.mark.parametrize("url", ["/api/agenda?fecha=2026-12-17", "/api/citas/CIT-0068", "/api/citas/CIT-0068/si-cancela", "/api/cupos", "/api/cupos/1", "/api/ofertas",
                                 "/api/eventos", "/api/lista-espera", "/api/llamadas", "/api/hoy/tareas", "/api/contadores", "/api/que-esperar/dia?fecha=2026-12-17",
                                 "/api/que-esperar/tendencia", "/api/resumen", "/api/resumen/ofertas", "/api/resumen/ofertas.csv", "/api/resumen/que-pasaria",
                                 "/api/panel", "/api/buscar?q=PAC-022", "/api/fichas/persona/PAC-022", "/api/agendar/horas?especialidad=3", "/api/agendar/opciones",
                                 "/api/recordatorios", "/api/riesgo/PAC-052", "/api/lab/descriptivo", "/api/reloj", "/api/health"])
def test_jefa_puede_leer(client, url):
    assert client.get(url, headers=JEF).status_code == 200


def test_perfil_desconocido_400(client):
    r = client.get("/api/agenda?fecha=2026-12-17", headers={"X-Perfil": "PERF-XXX"})
    assert r.status_code == 400 and r.json()["error"] == "perfil_invalido"


# ---------------------------------------------------------------- Sesiones
def _sid(n):
    return f"sesion-prueba-{n:04d}"


def test_sesiones_cada_visita_tiene_su_copia(tmp_path):
    c = TestClient(create_app(str(tmp_path / "s.db")))
    A, B = {**SEC, "X-Sesion": _sid(1)}, {**SEC, "X-Sesion": _sid(2)}
    assert cancelar(c, "CIT-0068", A).status_code == 200
    estado = lambda h: c.get("/api/citas/CIT-0068", headers=h).json()["estado"]   # noqa
    assert estado(A) == "cancelada" and estado(B) == "confirmada" and estado(SEC) == "confirmada"
    assert len(c.get("/api/cupos", headers=A).json()["items"]) == 6 and len(c.get("/api/cupos", headers=B).json()["items"]) == 5
    assert len(c.get("/api/cupos", headers=SEC).json()["items"]) == 5
    # la sesión B puede hacer lo suyo sin ver lo de A, y la base por defecto tampoco
    assert cancelar(c, "CIT-0076", B).status_code == 200
    assert c.get("/api/citas/CIT-0076", headers=A).json()["estado"] == "agendada" and c.get("/api/citas/CIT-0076", headers=SEC).json()["estado"] == "agendada"
    # el reloj también es por sesión
    c.post("/api/reloj/avanzar", json={"minutos": 60}, headers=A)
    assert c.get("/api/reloj", headers=A).json()["ahora"] == "2026-12-16 13:00:00" and c.get("/api/reloj", headers=B).json()["ahora"] == "2026-12-16 12:00:00"
    assert c.get("/api/reloj").json()["ahora"] == "2026-12-16 12:00:00"


@pytest.mark.parametrize("sid", ["corto", "con espacios en el id!!", "x" * 65, "../../etc/passwd", "a;b;c;d;e;f;g;h"])
def test_sesion_invalida_cae_a_la_base_por_defecto(tmp_path, sid):
    c = TestClient(create_app(str(tmp_path / "s.db")))
    assert cancelar(c, "CIT-0068", {**SEC, "X-Sesion": sid}).status_code == 200
    assert c.get("/api/citas/CIT-0068").json()["estado"] == "cancelada"       # se escribió en la base por defecto
    assert c.get("/api/sesion", headers={"X-Sesion": sid}).json() == {**c.get("/api/sesion").json()}
    assert c.get("/api/sesion", headers={"X-Sesion": sid}).json()["aislada"] is False


def test_sesion_valida_reporta_aislada(tmp_path):
    c = TestClient(create_app(str(tmp_path / "s.db")))
    j = c.get("/api/sesion", headers={"X-Sesion": _sid(7)}).json()
    assert j["aislada"] is True and j["id"] == _sid(7)


def test_empezar_de_nuevo_no_borra_nada(tmp_path):
    c = TestClient(create_app(str(tmp_path / "s.db")))
    A, B = {**SEC, "X-Sesion": _sid(1)}, {**SEC, "X-Sesion": _sid(2)}
    cupo = cancelar(c, "CIT-0068", A).json()["cupo_id"]
    c.post(f"/api/cupos/{cupo}/recuperacion", headers=A)
    assert c.get("/api/citas/CIT-0068", headers=B).json()["estado"] == "confirmada"      # «empezar de nuevo» = otro id: datos de partida
    assert c.get("/api/ofertas", headers=B).json()["items"] == []
    # la primera sigue intacta
    assert c.get("/api/citas/CIT-0068", headers=A).json()["estado"] == "cancelada"
    assert len(c.get("/api/ofertas", headers=A).json()["items"]) == 1
    # y los archivos de ambas sesiones siguen existiendo
    nombres = {p.name for p in (tmp_path / "sesiones").glob("*.db")}
    assert {f"{_sid(1)}.db", f"{_sid(2)}.db", "_plantilla.db"} <= nombres


def test_sesiones_sobreviven_a_reinicio_y_a_cache_llena(tmp_path):
    db = str(tmp_path / "s.db")
    c1 = TestClient(create_app(db))
    cancelar(c1, "CIT-0068", {**SEC, "X-Sesion": _sid(1)})
    c2 = TestClient(create_app(db))                              # reinicio
    assert c2.get("/api/citas/CIT-0068", headers={"X-Sesion": _sid(1)}).json()["estado"] == "cancelada"
    from app.sesiones import MAX_ABIERTAS
    for n in range(10, 10 + MAX_ABIERTAS + 3):                   # fuerza el cierre de conexiones antiguas
        assert c2.get("/api/health", headers={"X-Sesion": _sid(n)}).status_code == 200
    assert c2.get("/api/citas/CIT-0068", headers={"X-Sesion": _sid(1)}).json()["estado"] == "cancelada"


# ---------------------------------------------------------------- Resumen
def test_resumen_datos_iniciales(client):
    r = client.get("/api/resumen").json()
    assert r["frase"] == "Se liberaron 5 horas esta semana. Se recuperaron 0 y quedan 5 por ofrecer."
    assert (r["cifras"]["liberadas"]["n"], r["cifras"]["recuperadas"]["n"], r["cifras"]["por_ofrecer"]["n"]) == (5, 0, 5)
    assert r["pocos_casos"] is True and r["cifras"]["liberadas"]["nota"]
    assert r["cifras"]["recuperadas"]["texto"] == "0 de 5"           # con menos de 10 casos no se muestra porcentaje
    assert r["causas"]["inasistencias"] == 9 and r["donde_actuar"]


def test_resumen_cambia_tras_recuperar_una(client):
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    oid = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "acepta"}, headers=SEC)
    r = client.get("/api/resumen").json()
    assert r["frase"] == "Se liberaron 6 horas esta semana. Se recuperó 1 y quedan 5 por ofrecer."
    assert r["cifras"]["recuperadas"]["n"] == 1 and r["cifras"]["recuperadas"]["casos"][0]["cita_id"] == "CIT-0068"
    assert r["cifras"]["liberadas"]["casos"][-1]["detalle"] == "Cancelada con anticipación" or any(x["detalle"] == "Cancelada con anticipación" for x in r["cifras"]["liberadas"]["casos"])
    assert client.get("/api/resumen?alcance=hoy").json()["frase"] == "En este período no se liberó ninguna hora."


def test_resumen_con_10_o_mas_casos_deja_de_ser_pocos_y_usa_porcentaje(client):
    ids = [i["id"] for i in client.get("/api/agenda?fecha=2026-12-18").json()["items"] if i["estado"] in ("agendada", "confirmada")][:5]
    ids += [i["id"] for i in client.get("/api/agenda?fecha=2026-12-17").json()["items"] if i["estado"] in ("agendada", "confirmada")][:1]
    for i in ids:
        assert cancelar(client, i).json()["libera_cupo"] is True
    r = client.get("/api/resumen").json()
    assert r["cifras"]["liberadas"]["n"] == 11 and r["pocos_casos"] is False
    assert r["cifras"]["recuperadas"]["texto"] == "0 %"


def test_resumen_perdidas_y_causas(client, SF):
    client.post("/api/reloj/avanzar", json={"hasta": "2026-12-17 09:05:00"}, headers=SEC)       # vence el cupo de CIT-0052 (09:00)
    r = client.get("/api/resumen?alcance=todo").json()
    assert r["cifras"]["perdidas"]["n"] >= 10 and r["causas"]["inasistencias"] == 9
    assert r["causas"]["vencidas_sin_respuesta"] + r["causas"]["sin_nadie"] == 1
    assert r["cifras"]["liberadas"]["n"] == 5 and r["cifras"]["por_ofrecer"]["n"] == 4


def _csv_filas(client, url="/api/resumen/ofertas.csv"):
    r = client.get(url)
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"] and r.headers["content-type"].startswith("text/csv")
    txt = r.content.decode("utf-8")
    assert txt.startswith("﻿")
    return list(csv.DictReader(io.StringIO(txt.lstrip("﻿"))))


def test_resumen_csv_coincide_con_json(client):
    assert _csv_filas(client) == []
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    oid = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    r = client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "rechaza"}, headers=SEC).json()
    client.post(f"/api/ofertas/{r['siguiente_oferta_id']}/respuesta", json={"respuesta": "no_contesta"}, headers=SEC)
    j = client.get("/api/resumen/ofertas").json()
    filas = _csv_filas(client)
    assert j["total"] == len(filas) == 3
    assert [f["oferta"] for f in filas] == [str(i["id"]) for i in j["items"]]
    assert [f["persona"] for f in filas] == [i["paciente_id"] for i in j["items"]]
    assert [f["respuesta"] for f in filas] == [i["respuesta_texto"] for i in j["items"]]
    assert {f["respuesta"] for f in filas} == {"Rechazó", "No contestó", "Esperando respuesta"}
    # los filtros afectan igual a ambos
    qs = "paciente_id=PAC-022"
    assert [f["oferta"] for f in _csv_filas(client, f"/api/resumen/ofertas.csv?{qs}")] == [str(i["id"]) for i in client.get(f"/api/resumen/ofertas?{qs}").json()["items"]]
    assert len(_csv_filas(client, "/api/resumen/ofertas.csv?respuesta=rechazada")) == client.get("/api/resumen/ofertas?respuesta=rechazada").json()["total"] == 1


def test_resumen_que_pasaria(client):
    a, b = client.get("/api/resumen/que-pasaria?de10=0").json(), client.get("/api/resumen/que-pasaria?de10=10").json()
    assert a["horas_al_mes"] == 0 and b["horas_al_mes"] > 0 and "supuestos" in b and "no un resultado" in b["aviso"]
    assert client.get("/api/resumen/que-pasaria?de10=11").status_code == 422


# ---------------------------------------------------------------- Llamadas
def test_llamadas_datos_iniciales(client):
    j = client.get("/api/llamadas").json()
    h = j["horas_por_llenar"]
    assert len(h) == 5 and [x["cita_origen_id"] for x in h][0] == "CIT-0052"
    assert h[0]["persona"] == "PAC-022" and h[0]["plazo"] == "Quedan 21 horas para ofrecerla." and h[0]["origen"] == "importada"
    assert [x["inicio"] for x in h] == sorted(x["inicio"] for x in h)
    assert j["por_confirmar_total_citas"] == 22 and len(j["por_confirmar"]) == 22 and j["por_confirmar_mas_dias"] == 24
    pacs = [g["paciente_id"] for g in j["por_confirmar"]]
    assert len(set(pacs)) == len(pacs)                                  # una persona, un grupo
    assert pacs[0] == "PAC-052" and j["por_confirmar"][0]["marca_riesgo"] is True
    marcas = [g["marca_riesgo"] for g in j["por_confirmar"]]
    assert marcas == sorted(marcas, reverse=True)                       # primero quienes tienen marca R7
    assert j["contador"] == 27 and client.get("/api/contadores").json()["llamadas"] == 27


def test_llamadas_pac105_un_solo_grupo(client):
    g = [g for g in client.get("/api/llamadas?dias=3").json()["por_confirmar"] if g["paciente_id"] == "PAC-105"]
    assert len(g) == 1 and len(g[0]["citas"]) == 4 and g[0]["texto_grupo"].startswith("Tiene 4 horas") and g[0]["marca_riesgo"] is True
    assert len([g for g in client.get("/api/llamadas?dias=14").json()["por_confirmar"] if g["paciente_id"] == "PAC-105"]) == 1


def test_llamadas_horas_traen_motivos_y_candidatos(client):
    h0 = client.get("/api/llamadas").json()["horas_por_llenar"][0]
    assert [s["paciente_id"] for s in h0["siguientes"]][:1] == ["PAC-014"] and h0["por_que"].startswith("Tiene prioridad Alta")
    assert h0["intentos"] == [] and h0["oferta_pendiente"] is None and h0["personas_pueden"] >= 2
    assert any(n["codigo"] == "otro_centro" for n in h0["no_pueden"])


def test_hoy_tareas_maximo_tres_y_ordenadas(client):
    t = client.get("/api/hoy/tareas").json()
    assert len(t["items"]) == 3 and t["total"] > 3
    assert [x["orden"] for x in t["items"]] == [1, 2, 3]
    plazos = [x["plazo_en"] for x in t["items"]]
    assert plazos == sorted(plazos)
    assert t["items"][0]["tipo"] == "confirmar" and t["items"][0]["paciente_id"] == "PAC-052" and t["items"][0]["ruta"].startswith("#/")
    assert all(x["tipo"] in ("ofrecer", "confirmar", "registrar") and x["texto"] and x["boton"] and x["razon"] for x in t["items"])


def test_hoy_tareas_registrar_primero_cuando_la_hora_ya_paso(client, SF):
    set_clock(SF, "2026-12-16 14:10:00")           # CIT-0049 (14:00) sigue agendada: hay que registrar si llegó
    t = client.get("/api/hoy/tareas").json()["items"]
    assert t[0]["tipo"] == "registrar" and t[0]["cita_id"] == "CIT-0049"
    assert all(x["plazo_en"] >= t[0]["plazo_en"] for x in t)


def test_tipicas_insuficiente_con_pocas_ofertas(client):
    for h in client.get("/api/llamadas").json()["horas_por_llenar"]:
        assert h["tipicas"]["suficiente"] is False and "aprendiendo" in h["tipicas"]["texto"]
    cupo = cancelar(client, "CIT-0068").json()["cupo_id"]
    oid = client.post(f"/api/cupos/{cupo}/recuperacion", headers=SEC).json()["oferta_id"]
    for _ in range(4):
        r = client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "no_contesta"}, headers=SEC).json()
        oid = r["siguiente_oferta_id"]
    assert all(h["tipicas"]["suficiente"] is False for h in client.get("/api/llamadas").json()["horas_por_llenar"])


def test_llamadas_la_oferta_pendiente_aparece_y_los_intentos_se_listan(client):
    h0 = client.get("/api/llamadas").json()["horas_por_llenar"][0]
    ini = client.post(f"/api/cupos/{h0['cupo_id']}/recuperacion", headers=SEC).json()
    h = client.get("/api/llamadas").json()["horas_por_llenar"][0]
    assert h["estado"] == "en_oferta" and h["oferta_pendiente"]["paciente_id"] == "PAC-022" and h["persona"] == "PAC-022"
    client.post(f"/api/ofertas/{ini['oferta_id']}/respuesta", json={"respuesta": "rechaza"}, headers=SEC)
    h = client.get("/api/llamadas").json()["horas_por_llenar"][0]
    assert h["intentos"] == [{"paciente_id": "PAC-022", "estado": "rechazada", "respondida_en": "2026-12-16 12:00:00"}] and h["persona"] == "PAC-014"


def test_llamadas_cupo_vencido_sale_de_la_cola(client, SF):
    set_clock(SF, "2026-12-17 09:00:00")
    h = client.get("/api/llamadas").json()["horas_por_llenar"]
    assert [x["cita_origen_id"] for x in h] == ["CIT-0092", "CIT-0097", "CIT-0146", "CIT-0148"]


# ---------------------------------------------------------------- Vista acotada de candidatos (listas grandes)
def _equivalente(client, SF, cupo_id):
    with SF() as s:
        cu = s.get(Cupo, cupo_id)
        completo = waitlist.candidatos(s, cu)
        rc = waitlist.resumen_candidatos(s, cu, n_elegibles=4, max_excluidos=1000)
    el = [c for c in completo if c["elegible"]]
    assert [c["paciente_id"] for c in rc["elegibles"]] == [c["paciente_id"] for c in el][:4]
    assert rc["n_elegibles"] == len(el)
    rel = [(c["paciente_id"], c["motivo_codigo"]) for c in completo if not c["elegible"] and c["motivo_codigo"] not in ("oferta_pendiente", "no_vigente")]
    assert sorted((c["paciente_id"], c["motivo_codigo"]) for c in rc["excluidos"]) == sorted(rel)
    assert rc["n_excluidos"] == len(rel)


def test_resumen_candidatos_equivale_al_informe_completo(client, SF):
    prof, box = nuevo_prof(SF)
    cupo88 = cancelar(client, "CIT-0088").json()["cupo_id"]
    cita_directa(SF, "PAC-061", prof, box, "2026-12-17 11:15")                          # un choque parcial
    oid = client.post(f"/api/cupos/{cupo88}/recuperacion", headers=SEC).json()["oferta_id"]
    client.post(f"/api/ofertas/{oid}/respuesta", json={"respuesta": "rechaza"}, headers=SEC)   # una oferta previa rechazada y otra pendiente
    cupo68 = cancelar(client, "CIT-0068").json()["cupo_id"]
    for c in client.get("/api/cupos").json()["items"]:
        _equivalente(client, SF, c["id"])
    assert cupo68


def test_llamadas_acota_los_excluidos_pero_informa_el_total(client, SF):
    with SF.begin() as s:
        for i in range(60):
            s.add(Paciente(id=f"PAC-O{i:02d}")); s.flush()
            s.add(EsperaEntrada(paciente_id=f"PAC-O{i:02d}", especialidad_codigo="3", centro_id="CEN-02", prioridad="Baja", prioridad_rank=3, fecha_ingreso="2026-11-01"))
    h = client.get("/api/llamadas").json()["horas_por_llenar"][0]
    assert len(h["no_pueden"]) == 20 and h["no_pueden_total"] >= 61 and h["persona"] == "PAC-022"
    assert h["personas_pueden"] == len([c for c in client.get(f"/api/cupos/{h['cupo_id']}").json()["candidatos"] if c["elegible"]])


def test_si_cancela_usa_vista_acotada(client):
    j = client.get("/api/citas/CIT-0068/si-cancela").json()
    assert j["libera_cupo"] is True and j["primera"] == "PAC-022" and j["frase"].startswith("La hora queda libre. Hay ")
    n = len(candidatos(client, cancelar(client, "CIT-0068").json()["cupo_id"]))
    assert f"Hay {n} personas" in j["frase"]
