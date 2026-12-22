"""Importación reproducible e idempotente de los datos originales (solo lectura de los CSV).

- Valida columnas, tipos, fechas, duplicados, referencias y códigos N231; registra inconsistencias en `data_issues`.
- Idempotente: si ya existe contenido operacional no se sobrescribe nada. Reejecutar no duplica ni borra.
"""
import csv
import json
from datetime import datetime, timedelta
from pathlib import Path
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from . import clock, config
from .models import *  # noqa

COLS = {
    "agenda.csv": ["cita_id", "fecha_hora", "duracion_min", "profesional_id", "box", "especialidad", "especialidad_codigo",
                   "tipo_consulta_codigo", "paciente_id", "tipo_identificador", "estado"],
    "lista_espera.csv": ["paciente_id", "tipo_identificador", "especialidad", "especialidad_codigo", "prioridad", "fecha_ingreso", "centro_id"],
    "historial_asistencia.csv": ["paciente_id", "fecha", "estado_final"],
    "centros.csv": ["centro_id", "nombre", "codigo_deis", "region_codigo", "comuna_codigo"],
}
CATALOGOS = {
    "especialidad": "especialidad-subespecialidad_medica_v1.0.0.csv",
    "consulta_clinica": "consulta_clinica_v1.0.0.csv",
    "tipo_identificador": "tipo_identificador_v1.0.0.csv",
    "region": "region_v1.0.0.csv",
    "comuna": "comuna_v1.0.0.csv",
}
CENTRO_AGENDA = "CEN-01"  # según LEEME.txt toda la agenda es de CEN-01


def _read(path: Path, delimiter=","):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f, delimiter=delimiter))


def run_import(s: Session, dataset: Path | None = None) -> dict:
    d = Path(dataset or config.DATASET_DIR)
    if s.scalar(select(func.count()).select_from(Cita)) > 0:
        return {"ya_importado": True, "nota": "La base ya contiene datos; no se modificó nada (idempotente)."}
    issues: list[tuple] = []
    add = lambda src, fila, tipo, det: issues.append((src, str(fila), tipo, det)) or None  # noqa

    # Catálogos N231 (sin modificar)
    cat: dict[str, dict[str, str]] = {}
    for tipo, fn in CATALOGOS.items():
        rows = _read(d / "codigos_n231" / fn, ";")
        cat[tipo] = {r["Código"].strip(): r["Valor"].strip() for r in rows}
        for cod, val in cat[tipo].items():
            s.add(Catalogo(tipo=tipo, codigo=cod, valor=val))

    data = {}
    for fn, cols in COLS.items():
        rows = _read(d / fn)
        if rows and set(cols) - set(rows[0].keys()):
            raise ValueError(f"{fn}: faltan columnas {set(cols) - set(rows[0].keys())}")
        data[fn] = rows

    # Centros
    centros = {}
    for r in data["centros.csv"]:
        if r["region_codigo"] not in cat["region"]:
            add("centros.csv", r["centro_id"], "codigo_invalido", f"región {r['region_codigo']}")
        if r["comuna_codigo"] not in cat["comuna"]:
            add("centros.csv", r["centro_id"], "codigo_invalido", f"comuna {r['comuna_codigo']}")
        centros[r["centro_id"]] = r
        s.add(Centro(id=r["centro_id"], nombre=r["nombre"], codigo_deis=r["codigo_deis"],
                     region_codigo=r["region_codigo"], comuna_codigo=r["comuna_codigo"]))

    # Especialidades: clave = código N231; se conserva el nombre del dataset
    esp_ds: dict[str, str] = {}
    for fn in ("agenda.csv", "lista_espera.csv"):
        for r in data[fn]:
            c = r["especialidad_codigo"].strip()
            if c not in cat["especialidad"]:
                add(fn, r.get("cita_id", r.get("paciente_id")), "codigo_invalido", f"especialidad_codigo {c}")
                continue
            esp_ds.setdefault(c, r["especialidad"])
    for c, nombre in esp_ds.items():
        s.add(Especialidad(codigo=c, nombre_oficial=cat["especialidad"][c], nombre_dataset=nombre))
    s.flush()

    # Profesionales y boxes (derivados de la agenda; sin inventar nombres)
    profs, boxes = {}, set()
    for r in data["agenda.csv"]:
        profs.setdefault(r["profesional_id"], r["especialidad_codigo"])
        if profs[r["profesional_id"]] != r["especialidad_codigo"]:
            add("agenda.csv", r["cita_id"], "profesional_multi_especialidad", r["profesional_id"])
        boxes.add(r["box"])
    for b in sorted(boxes):
        s.add(Box(centro_id=CENTRO_AGENDA, codigo=b))
    for p, e in sorted(profs.items()):
        s.add(Profesional(id=p, centro_id=CENTRO_AGENDA, especialidad_codigo=e))

    # Pacientes (solo ids ficticios)
    pacs: dict[str, str] = {}
    for fn in ("agenda.csv", "lista_espera.csv"):
        for r in data[fn]:
            ti = r["tipo_identificador"]
            if ti not in cat["tipo_identificador"]:
                add(fn, r.get("cita_id", r["paciente_id"]), "codigo_invalido", f"tipo_identificador {ti}")
            pacs.setdefault(r["paciente_id"], ti)
    for r in data["historial_asistencia.csv"]:
        pacs.setdefault(r["paciente_id"], "7")
    for p, ti in pacs.items():
        s.add(Paciente(id=p, tipo_identificador=ti))
    s.add(Perfil(id="PERF-SEC", nombre="Secretaria de admisión (ficticia)", rol="secretaria"))
    s.add(Perfil(id="PERF-JEF", nombre="Jefa del centro (ficticia)", rol="jefa"))
    s.add(Reloj(id=1, ahora=clock.initial()))
    s.flush()

    # Citas
    now = clock.initial()
    seen = set()
    for i, r in enumerate(data["agenda.csv"], 2):
        cid = r["cita_id"]
        if cid in seen:
            add("agenda.csv", i, "duplicado", cid)
            continue
        seen.add(cid)
        try:
            ini = datetime.strptime(r["fecha_hora"], "%Y-%m-%d %H:%M")
            dur = int(r["duracion_min"])
        except ValueError as e:
            add("agenda.csv", i, "tipo_invalido", str(e))
            continue
        if r["estado"] not in ESTADOS_CITA:
            add("agenda.csv", i, "estado_invalido", r["estado"])
            continue
        s.add(Cita(id=cid, centro_id=CENTRO_AGENDA, inicio=ini, fin=ini + timedelta(minutes=dur), duracion_min=dur,
                   profesional_id=r["profesional_id"], box=r["box"], especialidad_codigo=r["especialidad_codigo"],
                   tipo_consulta_codigo=r["tipo_consulta_codigo"], paciente_id=r["paciente_id"], estado=r["estado"],
                   origen="agenda_original", creada_en=now))
        s.add(CitaEvento(cita_id=cid, estado_anterior=None, estado_nuevo=r["estado"], ocurrido_en=now, actor="importacion",
                         nota="Estado inicial importado de agenda.csv"
                         + ("; cancelación histórica SIN hora de cancelación (elegibilidad indeterminada)" if r["estado"] == "cancelada" else "")))
        if r["tipo_consulta_codigo"] not in cat["consulta_clinica"]:
            add("agenda.csv", cid, "codigo_invalido", f"tipo_consulta_codigo {r['tipo_consulta_codigo']}")
    try:
        s.flush()
    except Exception as e:  # viola R6 en los datos originales
        s.rollback()
        raise ValueError(f"Los datos originales violan R6: {e}") from e

    # Lista de espera
    for r in data["lista_espera.csv"]:
        if r["prioridad"] not in PRIORIDADES:
            add("lista_espera.csv", r["paciente_id"], "prioridad_invalida", r["prioridad"])
            continue
        if r["centro_id"] not in centros:
            add("lista_espera.csv", r["paciente_id"], "centro_inexistente", r["centro_id"])
            continue
        datetime.strptime(r["fecha_ingreso"], "%Y-%m-%d")
        s.add(EsperaEntrada(paciente_id=r["paciente_id"], especialidad_codigo=r["especialidad_codigo"], centro_id=r["centro_id"],
                            prioridad=r["prioridad"], prioridad_rank=PRIORIDADES[r["prioridad"]], fecha_ingreso=r["fecha_ingreso"]))

    # Historial (el orden del archivo define `secuencia` para filas idénticas)
    cnt: dict[tuple, int] = {}
    for r in data["historial_asistencia.csv"]:
        datetime.strptime(r["fecha"], "%Y-%m-%d")
        if r["estado_final"] not in ("asistio", "no_asistio", "cancelada"):
            add("historial_asistencia.csv", r["paciente_id"], "estado_invalido", r["estado_final"])
            continue
        k = (r["paciente_id"], r["fecha"], r["estado_final"])
        cnt[k] = cnt.get(k, -1) + 1
        s.add(HistorialAsistencia(paciente_id=r["paciente_id"], fecha=r["fecha"], estado_final=r["estado_final"], secuencia=cnt[k]))
        if r["fecha"] > config.REFERENCE_NOW[:10]:
            add("historial_asistencia.csv", r["paciente_id"], "fecha_posterior_a_referencia", r["fecha"])
    for k, v in cnt.items():
        if v > 0:
            add("historial_asistencia.csv", k[0], "registros_repetidos", f"{k} x{v + 1}")

    # Observaciones informativas
    n_canc = sum(1 for r in data["agenda.csv"] if r["estado"] == "cancelada")
    add("agenda.csv", "*", "info", f"{n_canc} citas canceladas sin hora de cancelación: elegibilidad histórica indeterminada")
    for i in issues:
        s.add(DataIssue(fuente=i[0], fila=i[1], tipo=i[2], detalle=i[3]))
    resumen = {"citas": len(seen), "espera": len(data["lista_espera.csv"]), "historial": len(data["historial_asistencia.csv"]),
               "incidencias": len(issues)}
    s.add(ImportRun(ejecutado_en=now.isoformat(sep=" "), resumen=json.dumps(resumen)))
    return {"ya_importado": False, **resumen}
