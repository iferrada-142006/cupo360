"""Rutas de la versión final: agendar, llamadas, tareas, «qué esperar», resumen, búsqueda y sesiones."""
from datetime import datetime, timedelta, date
from fastapi import Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from .errors import DomainError, NotFound
from .models import Especialidad, Catalogo, Cupo, Oferta
from .services import agendar, llamadas, esperar, resumen, buscar, waitlist, agenda as svc_agenda, risk
from .services.common import fecha_larga


class AgendarIn(BaseModel):
    paciente_id: str
    profesional_id: str
    inicio: datetime
    box: str | None = None
    tipo_consulta_codigo: str = "1"
    motivo_espera: str | None = Field(None, max_length=200)


class ConfirmacionIn(BaseModel):
    cita_ids: list[str]
    resultado: str
    motivo: str | None = None


def registrar(r, ctx, escritura, tick, esp_cache, db, sesiones):
    @r.get("/agendar/opciones")
    def agendar_opciones(c=ctx):
        s = c["s"]
        esp = [{"codigo": e.codigo, "nombre": e.nombre_oficial} for e in s.scalars(select(Especialidad).order_by(Especialidad.nombre_oficial))]
        tipos = [{"codigo": x.codigo, "valor": x.valor} for x in s.scalars(select(Catalogo).where(Catalogo.tipo == "consulta_clinica", Catalogo.codigo.in_(("1", "2"))).order_by(Catalogo.codigo))]
        return {"especialidades": [e for e in esp if any(p["especialidad_codigo"] == e["codigo"] for p in agendar.profesionales(s))],
                "tipos_consulta": tipos, "profesionales": agendar.profesionales(s), "horario": agendar.horario_texto(), "slot_min": 30}

    @r.get("/agendar/horas")
    def agendar_horas(especialidad: str, desde: str | None = None, hasta: str | None = None, paciente_id: str | None = None, limite: int = Query(60, le=300), c=ctx):
        now = c["now"]
        tick(c)
        d = date.fromisoformat(desde) if desde else now.date()
        h = date.fromisoformat(hasta) if hasta else d + timedelta(days=7)
        if (h - d).days > 60:
            raise DomainError("rango_largo", "Pide como máximo 60 días.", status=400)
        return agendar.horas_posibles(c["s"], now, especialidad, d, h, paciente_id.upper() if paciente_id else None, limite)

    @r.post("/agendar", status_code=201)
    def agendar_post(b: AgendarIn, c=escritura):
        tick(c)
        res = agendar.agendar(c["s"], paciente_id=b.paciente_id.upper(), profesional_id=b.profesional_id, inicio=b.inicio, actor=c["perfil"].id, now=c["now"],
                              tipo_consulta_codigo=b.tipo_consulta_codigo, box=b.box, motivo_espera=b.motivo_espera)
        return res

    @r.get("/llamadas")
    def llamadas_get(dias: int = Query(2, ge=1, le=14), c=ctx):
        tick(c)
        return llamadas.cola(c["s"], c["now"], dias)

    @r.get("/contadores")
    def contadores(c=ctx):
        tick(c)
        return {"llamadas": llamadas.contador(c["s"], c["now"])}

    @r.post("/llamadas/confirmacion")
    def llamadas_confirmacion(b: ConfirmacionIn, c=escritura):
        res = llamadas.registrar_confirmacion(c["s"], b.cita_ids, b.resultado, c["perfil"].id, c["now"], b.motivo)
        return res

    @r.get("/hoy/tareas")
    def hoy_tareas(c=ctx):
        tick(c)
        return llamadas.tareas(c["s"], c["now"])

    @r.get("/citas/{cita_id}/si-cancela")
    def si_cancela(cita_id: str, c=ctx):
        s, now = c["s"], c["now"]
        x = svc_agenda.get_cita(s, cita_id)
        ev = svc_agenda.evaluar_liberacion(x.inicio, now)
        out = {"cita_id": cita_id, **ev}
        if x.estado not in ("agendada", "confirmada") or x.inicio <= now:
            out.update(libera_cupo=False, personas_pueden=0, frase="Esta hora ya no se puede cancelar.")
            return out
        fake = type("C", (), {"centro_id": x.centro_id, "especialidad_codigo": x.especialidad_codigo, "inicio": x.inicio, "fin": x.fin, "id": -1})()
        rc = waitlist.resumen_candidatos(s, fake, n_elegibles=1, con_excluidos=False)   # consultas con LIMIT: no recorre toda la lista
        el, n_el = rc["elegibles"], rc["n_elegibles"]
        out["personas_pueden"] = n_el
        out["primera"] = el[0]["paciente_id"] if el else None
        if ev["libera_cupo"]:
            out["frase"] = (f"La hora queda libre. Hay {n_el} {'persona que podría' if n_el == 1 else 'personas que podrían'} tomarla." if el
                            else "La hora queda libre, pero nadie de la lista de espera puede tomarla.")
        else:
            out["frase"] = "Falta muy poco para ofrecer esta hora a otra persona. Quedará como hora perdida."
        return out

    @r.get("/que-esperar/dia")
    def qe_dia(fecha: str, c=ctx):
        return esperar.prediccion_dia(c["s"], c["now"], fecha)

    @r.get("/que-esperar/tendencia")
    def qe_tendencia(c=ctx):
        return esperar.tendencia(c["s"], c["now"])

    @r.get("/resumen")
    def resumen_get(alcance: str = "semana", desde: str | None = None, hasta: str | None = None, c=ctx):
        tick(c)
        return resumen.resumen(c["s"], c["now"], alcance, desde, hasta)

    @r.get("/resumen/ofertas")
    def resumen_ofertas(cupo_id: int | None = None, paciente_id: str | None = None, respuesta: str | None = None, desde: str | None = None,
                        hasta: str | None = None, limit: int = Query(100, le=1000), offset: int = 0, c=ctx):
        return resumen.ofertas(c["s"], cupo_id, paciente_id, respuesta, desde, hasta, limit, offset)

    @r.get("/resumen/ofertas.csv")
    def resumen_csv(cupo_id: int | None = None, paciente_id: str | None = None, respuesta: str | None = None, desde: str | None = None, hasta: str | None = None, c=ctx):
        txt = resumen.ofertas_csv(c["s"], cupo_id=cupo_id, paciente_id=paciente_id, respuesta=respuesta, desde=desde, hasta=hasta)
        return Response("﻿" + txt, media_type="text/csv; charset=utf-8", headers={"Content-Disposition": "attachment; filename=historial-ofertas.csv"})

    @r.get("/resumen/que-pasaria")
    def resumen_sim(de10: int = Query(5, ge=0, le=10), c=ctx):
        return resumen.que_pasaria(c["s"], de10)

    @r.get("/buscar")
    def buscar_get(q: str, c=ctx):
        return buscar.buscar(c["s"], q, c["now"])

    @r.get("/fichas/persona/{pid}")
    def ficha(pid: str, c=ctx):
        f = buscar.ficha_paciente(c["s"], pid, c["now"])
        if not f:
            raise NotFound("La persona", pid)
        return f
