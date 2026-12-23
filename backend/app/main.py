"""API FastAPI de Cupo360 (monolito modular). La API es la fuente de verdad; las reglas viven en `services/`."""
import logging
from datetime import datetime
from pathlib import Path
from fastapi import FastAPI, Depends, Header, Query, Request
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import select, text, func
from sqlalchemy.orm import Session

from . import config, clock
from .bootstrap import init_db
from .db import lock_write
from .errors import DomainError, NotFound
from .models import Cita, CitaEvento, Cupo, Oferta, OfertaEvento, Perfil, Especialidad, Catalogo, Centro, DataIssue, Recordatorio
from .services import agenda as svc_agenda, recovery, waitlist, risk, reminders, dashboard
from .services.common import ESTADOS_ACTIVOS
from .lab import analytics, simulator
from .sesiones import Sesiones
from . import routes_extra

log = logging.getLogger("cupo360")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

# ---------- esquemas ----------
class TransicionIn(BaseModel):
    estado: str
    nota: str | None = Field(None, max_length=300)
    motivo: str | None = None   # solo cancelaciones: enfermedad | trabajo_estudio | transporte | ya_se_atendio | error_agenda | otro | no_lo_dijo

class CitaIn(BaseModel):
    inicio: datetime
    duracion_min: int = Field(30, gt=0, le=480)
    profesional_id: str
    box: str
    paciente_id: str
    tipo_consulta_codigo: str = "1"

class RespuestaIn(BaseModel):
    respuesta: str

class RelojIn(BaseModel):
    minutos: int | None = Field(None, gt=0, le=60 * 24 * 14)
    hasta: datetime | None = None

class RecordatorioIn(BaseModel):
    cita_id: str
    nota: str | None = Field(None, max_length=300)

class SimIn(BaseModel):
    escenarios: dict[str, dict] | None = None
    valor_hora: float | None = Field(None, ge=0)

class HealthOut(BaseModel):
    status: str
    version: str
    reloj_negocio: str
    zona_horaria: str
    citas: int

class RelojOut(BaseModel):
    ahora: str
    zona_horaria: str
    entorno: str
    datos: str

# ---------- fábrica ----------
def create_app(db_path: str | None = None) -> FastAPI:
    engine, SF, res = init_db(db_path)
    log.info("Base inicializada: %s", res)
    app = FastAPI(title="Cupo360 API", version="1.0.0",
                  description="Gestión e inteligencia ambulatoria — ENTORNO DE DEMOSTRACIÓN con datos 100 % ficticios.")
    app.state.SF, app.state.engine = SF, engine

    @app.exception_handler(DomainError)
    async def _domain(_: Request, e: DomainError):
        return JSONResponse({"error": e.code, "mensaje": e.message, **e.extra}, status_code=e.status)

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, e: Exception):
        log.exception("Error no controlado")
        return JSONResponse({"error": "error_interno", "mensaje": "Error interno inesperado."}, status_code=500)

    sesiones = Sesiones(config.DB_PATH if not db_path else Path(db_path)) if (db_path or str(config.DB_PATH)) != ":memory:" else None

    def db(x_sesion: str | None = Header(None)):
        if x_sesion and sesiones and sesiones.existe(x_sesion):
            _, SFx = sesiones.obtener(x_sesion)   # copia de datos propia de esta visita
        else:
            SFx = SF
        s = SFx()
        try:
            yield s
            s.commit()
        except Exception:
            s.rollback()
            raise
        finally:
            s.close()

    def ctx(s: Session = Depends(db), x_perfil: str | None = Header(None)):
        p = s.get(Perfil, x_perfil or "PERF-SEC")
        if not p:
            raise DomainError("perfil_invalido", "Perfil desconocido.", status=400)
        return {"s": s, "perfil": p, "now": clock.now(s)}

    def ctx_w(s: Session = Depends(db), x_perfil: str | None = Header(None)):
        # El bloqueo de escritura se toma ANTES de leer nada (evita SQLITE_BUSY_SNAPSHOT al promover lectura→escritura).
        lock_write(s)
        p = s.get(Perfil, x_perfil or "PERF-SEC")
        if not p:
            raise DomainError("perfil_invalido", "Perfil desconocido.", status=400)
        return {"s": s, "perfil": p, "now": clock.now(s)}

    def escritura(c=Depends(ctx_w)):
        if c["perfil"].rol != "secretaria":
            raise DomainError("perfil_sin_permiso", "Este perfil es de solo lectura. Cambie al perfil «Secretaria de admisión» para operar.", status=403)
        return c

    def tick(c):  # expira cupos vencidos si los hay (escritura solo cuando hace falta)
        if recovery.hay_vencidos(c["s"], c["now"]):
            c["s"].rollback()
            lock_write(c["s"])
            recovery.expirar_vencidos(c["s"], c["now"])
            c["s"].commit()

    soft = lambda r: JSONResponse({"error": r["error_code"], "mensaje": r["message"], **{k: v for k, v in r.items() if k not in ("error_code", "message")}}, status_code=409)  # noqa

    esp_cache = lambda s: {e.codigo: e for e in s.scalars(select(Especialidad))}  # noqa

    def cita_dict(c: Cita, esp, rm, now, cupos):
        e = esp[c.especialidad_codigo]
        r = rm.get(c.paciente_id)
        cu = cupos.get(c.id)
        d = {"id": c.id, "inicio": c.inicio.isoformat(sep=" "), "fin": c.fin.isoformat(sep=" "), "duracion_min": c.duracion_min,
             "profesional_id": c.profesional_id, "box": c.box, "centro_id": c.centro_id, "paciente_id": c.paciente_id,
             "especialidad_codigo": c.especialidad_codigo, "especialidad_oficial": e.nombre_oficial, "especialidad_dataset": e.nombre_dataset,
             "estado": c.estado, "origen": c.origen, "cita_original_id": c.cita_original_id, "oferta_id": c.oferta_id,
             "cancelada_en": c.cancelada_en.isoformat(sep=" ") if c.cancelada_en else None,
             "riesgo": {"marca": bool(r and r["marca_riesgo"]), "inasistencias": r["inasistencias"] if r else 0,
                        "fechas": r["fechas"] if r else [], "frase": r["frase"] if r else risk.frase(0, []), "explicacion": r["explicacion"] if r else "Sin inasistencias en 90 días."},
             "acciones": svc_agenda.acciones_disponibles(c, now), "acciones_ui": svc_agenda.acciones_ui(c, now),
             "motivo_cancelacion": c.motivo_cancelacion}
        if c.estado == "cancelada":
            d["cupo"] = ({"id": cu.id, "estado": cu.estado, "cita_reemplazo_id": cu.cita_reemplazo_id, "origen": cu.origen} if cu else None)
            d["elegibilidad_cupo"] = (("liberado (cancelada antes de usar Cupo360)" if cu.origen == "importada" else "verificada: cupo liberado") if cu else
                                      "no libera cupo (< 60 min o ya había empezado)" if c.cancelada_en is not None or c.inicio <= now else "indeterminada (cancelación histórica sin hora)")
        return d

    from fastapi import APIRouter
    r = APIRouter(prefix="/api")

    @r.get("/health", response_model=HealthOut)
    def health(s: Session = Depends(db)):
        return {"status": "ok", "version": app.version, "reloj_negocio": clock.now(s).isoformat(sep=" "), "zona_horaria": config.TZ_NAME,
                "citas": s.scalar(select(func.count()).select_from(Cita))}

    @r.get("/perfiles")
    def perfiles(s: Session = Depends(db)):
        return [{"id": p.id, "nombre": p.nombre, "rol": p.rol} for p in s.scalars(select(Perfil))]

    @r.get("/reloj", response_model=RelojOut)
    def reloj(s: Session = Depends(db)):
        return {"ahora": clock.now(s).isoformat(sep=" "), "zona_horaria": config.TZ_NAME, "entorno": "DEMOSTRACIÓN", "datos": "100 % ficticios"}

    @r.post("/reloj/avanzar")
    def reloj_avanzar(b: RelojIn, c=Depends(escritura)):
        if (b.minutos is None) == (b.hasta is None):
            raise DomainError("parametros_reloj", "Indique 'minutos' o 'hasta' (exactamente uno).", status=400)
        lock_write(c["s"])
        nuevo = clock.advance(c["s"], minutos=b.minutos, hasta=b.hasta)
        n = recovery.expirar_vencidos(c["s"], nuevo)
        log.info("Reloj avanzado a %s; cupos expirados: %s (%s)", nuevo, n, c["perfil"].id)
        return {"ahora": nuevo.isoformat(sep=" "), "cupos_expirados": n}

    @r.get("/catalogos")
    def catalogos(s: Session = Depends(db)):
        return {"especialidades": [{"codigo": e.codigo, "nombre_oficial": e.nombre_oficial, "nombre_dataset": e.nombre_dataset} for e in s.scalars(select(Especialidad).order_by(Especialidad.nombre_oficial))],
                "centros": [{"id": x.id, "nombre": x.nombre, "codigo_deis": x.codigo_deis, "deis_ficticio": True} for x in s.scalars(select(Centro))],
                "n231": {"tipos": [t for (t,) in s.execute(select(Catalogo.tipo).distinct())]}}

    # ---- Agenda
    @r.get("/agenda")
    def get_agenda(fecha: str = Query(...), especialidad: str | None = None, estado: str | None = None, q: str | None = None, c=Depends(ctx)):
        s, now = c["s"], c["now"]
        tick(c)
        try:
            datetime.fromisoformat(fecha)
        except ValueError:
            raise DomainError("fecha_invalida", "Fecha inválida; use AAAA-MM-DD.", status=400)
        qry = select(Cita).where(func.substr(text("citas.inicio"), 1, 10) == fecha).order_by(Cita.profesional_id, Cita.inicio, Cita.id)
        if especialidad:
            qry = qry.where(Cita.especialidad_codigo == especialidad)
        if estado:
            qry = qry.where(Cita.estado.in_(estado.split(",")))
        if q:
            qry = qry.where(Cita.id.contains(q.upper()) | Cita.paciente_id.contains(q.upper()))
        citas = s.scalars(qry).all()
        rm, esp = risk.risk_map(s, now), esp_cache(s)
        cupos = {cu.cita_origen_id: cu for cu in s.scalars(select(Cupo).where(Cupo.cita_origen_id.in_([x.id for x in citas])))} if citas else {}
        return {"fecha": fecha, "ahora": now.isoformat(sep=" "), "total": len(citas), "items": [cita_dict(x, esp, rm, now, cupos) for x in citas]}

    @r.get("/citas/{cita_id}")
    def get_cita(cita_id: str, c=Depends(ctx)):
        s, now = c["s"], c["now"]
        x = svc_agenda.get_cita(s, cita_id)
        cupos = {cu.cita_origen_id: cu for cu in s.scalars(select(Cupo).where(Cupo.cita_origen_id == x.id))}
        d = cita_dict(x, esp_cache(s), risk.risk_map(s, now, x.paciente_id), now, cupos)
        d["eventos"] = [{"estado_anterior": e.estado_anterior, "estado_nuevo": e.estado_nuevo, "ocurrido_en": e.ocurrido_en.isoformat(sep=" "), "actor": e.actor, "nota": e.nota}
                        for e in s.scalars(select(CitaEvento).where(CitaEvento.cita_id == cita_id).order_by(CitaEvento.id))]
        d["reemplazos"] = [y.id for y in s.scalars(select(Cita).where(Cita.cita_original_id == cita_id))]
        if x.estado in ("agendada", "confirmada"):
            d["si_cancela_ahora"] = svc_agenda.evaluar_liberacion(x.inicio, now)
        return d

    @r.post("/citas/{cita_id}/transicion")
    def transicion(cita_id: str, b: TransicionIn, c=Depends(escritura)):
        res = svc_agenda.transicionar(c["s"], cita_id, b.estado, c["perfil"].id, c["now"], b.nota, b.motivo)
        log.info("Transición %s: %s→%s por %s", cita_id, res["estado_anterior"], res["estado_nuevo"], c["perfil"].id)
        return res

    @r.post("/citas/{cita_id}/llegada")
    def llegada(cita_id: str, c=Depends(escritura)):
        return svc_agenda.registrar_llegada(c["s"], cita_id, c["perfil"].id, c["now"])

    @r.post("/citas", status_code=201)
    def crear(b: CitaIn, c=Depends(escritura)):
        lock_write(c["s"])
        x = svc_agenda.crear_cita(c["s"], cita_id=None, inicio=b.inicio, duracion_min=b.duracion_min, profesional_id=b.profesional_id, box=b.box,
                                  paciente_id=b.paciente_id, tipo_consulta_codigo=b.tipo_consulta_codigo, actor=c["perfil"].id, now=c["now"])
        return {"id": x.id, "estado": x.estado}

    # ---- Cupos y ofertas
    def cupo_dict(cu: Cupo, now, esp, ofertas):
        pend = next((o for o in ofertas if o.estado == "pendiente"), None)
        return {"id": cu.id, "cita_origen_id": cu.cita_origen_id, "centro_id": cu.centro_id, "especialidad_codigo": cu.especialidad_codigo,
                "especialidad_oficial": esp[cu.especialidad_codigo].nombre_oficial, "profesional_id": cu.profesional_id, "box": cu.box,
                "inicio": cu.inicio.isoformat(sep=" "), "fin": cu.fin.isoformat(sep=" "), "liberado_en": cu.liberado_en.isoformat(sep=" "),
                "minutos_disponibles": max(0, int((cu.inicio - now).total_seconds() // 60)), "estado": cu.estado,
                "cita_reemplazo_id": cu.cita_reemplazo_id, "n_ofertas": len(ofertas), "origen": cu.origen,
                "oferta_pendiente": ({"id": pend.id, "paciente_id": pend.paciente_id} if pend else None)}

    def oferta_dict(o: Oferta):
        return {"id": o.id, "cupo_id": o.cupo_id, "paciente_id": o.paciente_id, "estado": o.estado, "respuesta": o.respuesta,
                "generada_en": o.generada_en.isoformat(sep=" "), "respondida_en": o.respondida_en.isoformat(sep=" ") if o.respondida_en else None,
                "actor": o.actor, "prioridad": o.prioridad_snapshot, "fecha_ingreso": o.fecha_ingreso_snapshot, "posicion_cola": o.posicion_cola,
                "explicacion": o.explicacion}

    @r.get("/cupos")
    def cupos_list(estado: str | None = None, c=Depends(ctx)):
        s, now = c["s"], c["now"]
        tick(c)
        q = select(Cupo).order_by(Cupo.inicio, Cupo.id)
        if estado:
            q = q.where(Cupo.estado.in_(estado.split(",")))
        cus = s.scalars(q).all()
        ofs: dict[int, list] = {}
        for o in s.scalars(select(Oferta)):
            ofs.setdefault(o.cupo_id, []).append(o)
        esp = esp_cache(s)
        return {"ahora": now.isoformat(sep=" "), "items": [cupo_dict(x, now, esp, ofs.get(x.id, [])) for x in cus]}

    @r.get("/cupos/{cupo_id}")
    def cupo_detalle(cupo_id: int, c=Depends(ctx)):
        s, now = c["s"], c["now"]
        tick(c)
        cu = recovery.get_cupo(s, cupo_id)
        ofertas = s.scalars(select(Oferta).where(Oferta.cupo_id == cupo_id).order_by(Oferta.id)).all()
        d = cupo_dict(cu, now, esp_cache(s), ofertas)
        d["ofertas"] = [oferta_dict(o) for o in ofertas]
        d["candidatos"] = waitlist.candidatos(s, cu)
        d["eventos"] = [{"tipo": e.tipo, "detalle": e.detalle, "ocurrido_en": e.ocurrido_en.isoformat(sep=" "), "actor": e.actor, "oferta_id": e.oferta_id}
                        for e in s.scalars(select(OfertaEvento).where(OfertaEvento.cupo_id == cupo_id).order_by(OfertaEvento.id))]
        d["nota_orden"] = "El orden de candidatos de este cupo (elegibles) difiere del orden general de la lista de espera."
        return d

    @r.post("/cupos/{cupo_id}/recuperacion")
    def cupo_iniciar(cupo_id: int, c=Depends(escritura)):
        res = recovery.iniciar(c["s"], cupo_id, c["perfil"].id, c["now"])
        return soft(res) if "error_code" in res else res

    @r.post("/ofertas/{oferta_id}/respuesta")
    def oferta_responder(oferta_id: int, b: RespuestaIn, c=Depends(escritura)):
        res = recovery.responder(c["s"], oferta_id, b.respuesta, c["perfil"].id, c["now"])
        log.info("Oferta %s respuesta=%s por %s → %s", oferta_id, b.respuesta, c["perfil"].id, {k: v for k, v in res.items() if k != "message"})
        return soft(res) if "error_code" in res else res

    @r.get("/ofertas")
    def ofertas_list(paciente_id: str | None = None, estado: str | None = None, cupo_id: int | None = None, c=Depends(ctx)):
        s = c["s"]
        tick(c)
        q = select(Oferta).order_by(Oferta.id.desc())
        if paciente_id:
            q = q.where(Oferta.paciente_id == paciente_id.upper())
        if estado:
            q = q.where(Oferta.estado.in_(estado.split(",")))
        if cupo_id:
            q = q.where(Oferta.cupo_id == cupo_id)
        cus = {x.id: x for x in s.scalars(select(Cupo))}
        out = []
        for o in s.scalars(q):
            d = oferta_dict(o)
            cu = cus[o.cupo_id]
            d.update(cupo_inicio=cu.inicio.isoformat(sep=" "), cita_origen_id=cu.cita_origen_id, especialidad_codigo=cu.especialidad_codigo, estado_cupo=cu.estado)
            out.append(d)
        return {"items": out}

    @r.get("/eventos")
    def eventos(cupo_id: int | None = None, limit: int = Query(200, le=1000), c=Depends(ctx)):
        q = select(OfertaEvento).order_by(OfertaEvento.id.desc()).limit(limit)
        if cupo_id:
            q = q.where(OfertaEvento.cupo_id == cupo_id)
        return {"items": [{"id": e.id, "cupo_id": e.cupo_id, "oferta_id": e.oferta_id, "tipo": e.tipo, "detalle": e.detalle,
                           "ocurrido_en": e.ocurrido_en.isoformat(sep=" "), "actor": e.actor} for e in c["s"].scalars(q)]}

    # ---- Lista de espera / riesgo / recordatorios / panel
    @r.get("/lista-espera")
    def lista_espera(centro: str | None = None, especialidad: str | None = None, prioridad: str | None = None, estado: str | None = None,
                     q: str | None = None, orden: str = "cola", limit: int = Query(500, le=5000), offset: int = 0, c=Depends(ctx)):
        res = waitlist.listar(c["s"], c["now"], centro, especialidad, prioridad, estado, q, orden, limit, offset)
        res["nota_orden"] = "Orden general de espera por centro y especialidad: prioridad (Alta→Baja), ingreso más antiguo, id de entrada. No es el orden de candidatos de un cupo."
        return res

    @r.get("/riesgo/{paciente_id}")
    def riesgo(paciente_id: str, c=Depends(ctx)):
        return risk.risk_for(c["s"], paciente_id.upper(), c["now"])

    @r.get("/recordatorios")
    def recordatorios(horas: int = Query(72, ge=1, le=720), c=Depends(ctx)):
        return {"ahora": c["now"].isoformat(sep=" "), "horizonte_horas": horas,
                "criterio": "Marca R7 → cita más próxima → más inasistencias → id. Solo aplica a recordatorios.",
                "items": reminders.pendientes(c["s"], c["now"], horas)}

    @r.post("/recordatorios", status_code=201)
    def recordatorio_nuevo(b: RecordatorioIn, c=Depends(escritura)):
        x = reminders.registrar(c["s"], b.cita_id, c["perfil"].id, c["now"], b.nota)
        return {"id": x.id, "canal": x.canal, "mensaje": "Recordatorio SIMULADO registrado (no se envió ningún mensaje real)."}

    @r.get("/panel")
    def panel(desde: str | None = None, hasta: str | None = None, c=Depends(ctx)):
        tick(c)
        return dashboard.panel(c["s"], desde, hasta)

    @r.get("/calidad-datos")
    def calidad(c=Depends(ctx)):
        return {"items": [{"fuente": i.fuente, "fila": i.fila, "tipo": i.tipo, "detalle": i.detalle} for i in c["s"].scalars(select(DataIssue))]}

    # ---- Lab
    @r.get("/lab/descriptivo")
    def lab_desc(c=Depends(ctx)):
        return analytics.descriptivo(c["s"], c["now"])

    @r.get("/lab/bayes")
    def lab_bayes(k: float = Query(10, gt=0, le=1000), c=Depends(ctx)):
        return analytics.bayes(c["s"], c["now"], k)

    @r.get("/lab/validacion")
    def lab_val(corte: str = "2026-10-16", k: float = Query(10, gt=0, le=1000), c=Depends(ctx)):
        return analytics.validacion(c["s"], c["now"], corte, k)

    @r.post("/lab/simulacion")
    def lab_sim(b: SimIn, c=Depends(ctx)):
        return simulator.simular(c["s"], b.escenarios, b.valor_hora)

    @r.get("/sesion")
    def sesion_info(x_sesion: str | None = Header(None)):
        return {"id": x_sesion if (x_sesion and sesiones and sesiones.existe(x_sesion)) else None, "aislada": bool(x_sesion and sesiones and sesiones.existe(x_sesion)),
                "nota": "Cada visita trabaja sobre su propia copia de los datos. «Empezar de nuevo» crea otra copia; no se borra ningún registro."}

    routes_extra.registrar(r, Depends(ctx), Depends(escritura), tick, esp_cache, db, sesiones)
    app.include_router(r)

    dist = config.FRONTEND_DIST
    if (dist / "index.html").exists():
        if (dist / "assets").exists():
            app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):
            f = (dist / path).resolve()
            if path and f.is_file() and dist.resolve() in f.parents:
                return FileResponse(f)
            return FileResponse(dist / "index.html")
    return app


def app_factory():
    return create_app()
