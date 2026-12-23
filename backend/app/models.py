"""Modelo de datos de Cupo360 (SQLite). Ver README para el diagrama."""
from datetime import datetime
from sqlalchemy import (ForeignKey, Index, Integer, String, Text, CheckConstraint, UniqueConstraint,
                        ForeignKeyConstraint, text, DDL, event)
from sqlalchemy.orm import Mapped, mapped_column
from .db import Base, LocalDT

ESTADOS_CITA = ("agendada", "confirmada", "llego", "atendida", "cancelada", "no_asistio")
PRIORIDADES = {"Alta": 1, "Media": 2, "Baja": 3}


class Catalogo(Base):
    """Catálogos oficiales N231 sin modificar (clave: tipo + código)."""
    __tablename__ = "catalogo_n231"
    tipo: Mapped[str] = mapped_column(String(40), primary_key=True)
    codigo: Mapped[str] = mapped_column(String(10), primary_key=True)
    valor: Mapped[str] = mapped_column(String(120))


class Centro(Base):
    __tablename__ = "centros"
    id: Mapped[str] = mapped_column(String(10), primary_key=True)
    nombre: Mapped[str] = mapped_column(String(120))
    codigo_deis: Mapped[str] = mapped_column(String(10))  # FICTICIO
    region_codigo: Mapped[str] = mapped_column(String(10))
    comuna_codigo: Mapped[str] = mapped_column(String(10))


class Especialidad(Base):
    __tablename__ = "especialidades"
    codigo: Mapped[str] = mapped_column(String(10), primary_key=True)  # clave N231
    nombre_oficial: Mapped[str] = mapped_column(String(120))
    nombre_dataset: Mapped[str] = mapped_column(String(120))


class Profesional(Base):
    __tablename__ = "profesionales"
    id: Mapped[str] = mapped_column(String(10), primary_key=True)
    centro_id: Mapped[str] = mapped_column(ForeignKey("centros.id"))
    especialidad_codigo: Mapped[str] = mapped_column(ForeignKey("especialidades.codigo"))


class Box(Base):
    __tablename__ = "boxes"
    centro_id: Mapped[str] = mapped_column(ForeignKey("centros.id"), primary_key=True)
    codigo: Mapped[str] = mapped_column(String(10), primary_key=True)


class Paciente(Base):
    """Solo identificador ficticio; no se almacenan datos personales."""
    __tablename__ = "pacientes"
    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    tipo_identificador: Mapped[str] = mapped_column(String(10), default="7")


class Perfil(Base):
    __tablename__ = "perfiles"
    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    nombre: Mapped[str] = mapped_column(String(60))
    rol: Mapped[str] = mapped_column(String(20))  # secretaria | jefa


class Reloj(Base):
    __tablename__ = "reloj"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ahora: Mapped[datetime] = mapped_column(LocalDT)


class Cita(Base):
    __tablename__ = "citas"
    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    centro_id: Mapped[str] = mapped_column(ForeignKey("centros.id"))
    inicio: Mapped[datetime] = mapped_column(LocalDT)
    fin: Mapped[datetime] = mapped_column(LocalDT)  # intervalo [inicio, fin)
    duracion_min: Mapped[int] = mapped_column(Integer)
    profesional_id: Mapped[str] = mapped_column(ForeignKey("profesionales.id"))
    box: Mapped[str] = mapped_column(String(10))
    especialidad_codigo: Mapped[str] = mapped_column(ForeignKey("especialidades.codigo"))
    tipo_consulta_codigo: Mapped[str] = mapped_column(String(10))
    paciente_id: Mapped[str] = mapped_column(ForeignKey("pacientes.id"))
    estado: Mapped[str] = mapped_column(String(12))
    origen: Mapped[str] = mapped_column(String(20), default="agenda_original")  # | reemplazo
    cita_original_id: Mapped[str | None] = mapped_column(ForeignKey("citas.id"), nullable=True)
    oferta_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # oferta aceptada que la originó
    cancelada_en: Mapped[datetime | None] = mapped_column(LocalDT, nullable=True)  # NULL en canceladas históricas
    creada_en: Mapped[datetime] = mapped_column(LocalDT)
    motivo_cancelacion: Mapped[str | None] = mapped_column(String(30), nullable=True)
    __table_args__ = (
        ForeignKeyConstraint(["centro_id", "box"], ["boxes.centro_id", "boxes.codigo"]),
        CheckConstraint("estado IN ('agendada','confirmada','llego','atendida','cancelada','no_asistio')", name="ck_cita_estado"),
        CheckConstraint("fin > inicio AND duracion_min > 0", name="ck_cita_intervalo"),
        CheckConstraint("origen IN ('agenda_original','reemplazo')", name="ck_cita_origen"),
        Index("ix_cita_inicio", "centro_id", "inicio"),
        Index("ix_cita_paciente", "paciente_id", "inicio", "fin"),
        Index("ix_cita_box", "centro_id", "box", "inicio", "fin"),
        Index("ix_cita_prof", "profesional_id", "inicio", "fin"),
        # una cita cancelada admite como máximo UNA cita de reemplazo
        Index("ux_cita_reemplazo", "cita_original_id", unique=True, sqlite_where=text("cita_original_id IS NOT NULL")),
    )


class CitaEvento(Base):
    """Bitácora append-only de transiciones de estado (R1)."""
    __tablename__ = "cita_eventos"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cita_id: Mapped[str] = mapped_column(ForeignKey("citas.id"), index=True)
    estado_anterior: Mapped[str | None] = mapped_column(String(12), nullable=True)
    estado_nuevo: Mapped[str] = mapped_column(String(12))
    ocurrido_en: Mapped[datetime] = mapped_column(LocalDT)
    actor: Mapped[str] = mapped_column(String(40))
    nota: Mapped[str | None] = mapped_column(Text, nullable=True)


class EsperaEntrada(Base):
    __tablename__ = "lista_espera"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    paciente_id: Mapped[str] = mapped_column(ForeignKey("pacientes.id"))
    especialidad_codigo: Mapped[str] = mapped_column(ForeignKey("especialidades.codigo"))
    centro_id: Mapped[str] = mapped_column(ForeignKey("centros.id"))
    prioridad: Mapped[str] = mapped_column(String(6))
    prioridad_rank: Mapped[int] = mapped_column(Integer)  # 1 Alta, 2 Media, 3 Baja
    fecha_ingreso: Mapped[str] = mapped_column(String(10))  # AAAA-MM-DD
    estado: Mapped[str] = mapped_column(String(10), default="vigente")  # vigente | asignada
    cita_asignada_id: Mapped[str | None] = mapped_column(ForeignKey("citas.id"), nullable=True)
    __table_args__ = (
        CheckConstraint("prioridad IN ('Alta','Media','Baja')", name="ck_espera_prioridad"),
        CheckConstraint("estado IN ('vigente','asignada')", name="ck_espera_estado"),
        # índice compuesto alineado con el ORDER BY del motor de candidatos (R3)
        Index("ix_espera_cola", "centro_id", "especialidad_codigo", "estado", "prioridad_rank", "fecha_ingreso", "id"),
        Index("ix_espera_paciente", "paciente_id"),
        UniqueConstraint("paciente_id", "especialidad_codigo", "centro_id", "fecha_ingreso", name="ux_espera_natural"),
    )


class Cupo(Base):
    """Cupo liberado verificado por una cancelación con >= 60 min de anticipación."""
    __tablename__ = "cupos"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cita_origen_id: Mapped[str] = mapped_column(ForeignKey("citas.id"), unique=True)
    centro_id: Mapped[str] = mapped_column(ForeignKey("centros.id"))
    especialidad_codigo: Mapped[str] = mapped_column(ForeignKey("especialidades.codigo"))
    profesional_id: Mapped[str] = mapped_column(ForeignKey("profesionales.id"))
    box: Mapped[str] = mapped_column(String(10))
    inicio: Mapped[datetime] = mapped_column(LocalDT)
    fin: Mapped[datetime] = mapped_column(LocalDT)
    liberado_en: Mapped[datetime] = mapped_column(LocalDT)
    estado: Mapped[str] = mapped_column(String(15), default="disponible")
    cita_reemplazo_id: Mapped[str | None] = mapped_column(ForeignKey("citas.id"), nullable=True)
    origen: Mapped[str] = mapped_column(String(15), default="cancelacion")  # cancelacion | importada
    __table_args__ = (
        CheckConstraint("estado IN ('disponible','en_oferta','recuperado','sin_candidatos','expirado')", name="ck_cupo_estado"),
        Index("ix_cupo_estado", "estado", "inicio"),
    )


class Oferta(Base):
    __tablename__ = "ofertas"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cupo_id: Mapped[int] = mapped_column(ForeignKey("cupos.id"), index=True)
    espera_id: Mapped[int] = mapped_column(ForeignKey("lista_espera.id"))
    paciente_id: Mapped[str] = mapped_column(ForeignKey("pacientes.id"))
    estado: Mapped[str] = mapped_column(String(12), default="pendiente")
    respuesta: Mapped[str | None] = mapped_column(String(12), nullable=True)
    generada_en: Mapped[datetime] = mapped_column(LocalDT)
    respondida_en: Mapped[datetime | None] = mapped_column(LocalDT, nullable=True)
    actor: Mapped[str] = mapped_column(String(40))
    prioridad_snapshot: Mapped[str] = mapped_column(String(6))
    fecha_ingreso_snapshot: Mapped[str] = mapped_column(String(10))
    posicion_cola: Mapped[int] = mapped_column(Integer)  # posición en el orden general de espera (centro+especialidad)
    posicion_candidatos: Mapped[int] = mapped_column(Integer, default=1)
    explicacion: Mapped[str] = mapped_column(Text)
    __table_args__ = (
        CheckConstraint("estado IN ('pendiente','aceptada','rechazada','no_contesta','expirada','invalidada')", name="ck_oferta_estado"),
        CheckConstraint("respuesta IS NULL OR respuesta IN ('acepta','rechaza','no_contesta')", name="ck_oferta_respuesta"),
        UniqueConstraint("cupo_id", "paciente_id", name="ux_oferta_cupo_paciente"),  # sin repetir ofertas
        Index("ux_oferta_pendiente", "cupo_id", unique=True, sqlite_where=text("estado = 'pendiente'")),  # máx. 1 pendiente por cupo
    )


class OfertaEvento(Base):
    """Bitácora append-only del ciclo de vida de cupos y ofertas."""
    __tablename__ = "oferta_eventos"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cupo_id: Mapped[int] = mapped_column(ForeignKey("cupos.id"), index=True)
    oferta_id: Mapped[int | None] = mapped_column(ForeignKey("ofertas.id"), nullable=True, index=True)
    tipo: Mapped[str] = mapped_column(String(30))
    detalle: Mapped[str] = mapped_column(Text)
    ocurrido_en: Mapped[datetime] = mapped_column(LocalDT)
    actor: Mapped[str] = mapped_column(String(40))


class HistorialAsistencia(Base):
    """Historial de los últimos 6 meses importado del CSV (fuente 'historico_csv')."""
    __tablename__ = "historial_asistencia"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    paciente_id: Mapped[str] = mapped_column(ForeignKey("pacientes.id"))
    fecha: Mapped[str] = mapped_column(String(10))
    estado_final: Mapped[str] = mapped_column(String(12))
    secuencia: Mapped[int] = mapped_column(Integer, default=0)
    __table_args__ = (
        CheckConstraint("estado_final IN ('asistio','no_asistio','cancelada')", name="ck_hist_estado"),
        UniqueConstraint("paciente_id", "fecha", "estado_final", "secuencia", name="ux_hist_natural"),
        Index("ix_hist_paciente", "paciente_id", "fecha"),
    )


class Recordatorio(Base):
    __tablename__ = "recordatorios"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cita_id: Mapped[str] = mapped_column(ForeignKey("citas.id"), index=True)
    paciente_id: Mapped[str] = mapped_column(ForeignKey("pacientes.id"))
    registrado_en: Mapped[datetime] = mapped_column(LocalDT)
    actor: Mapped[str] = mapped_column(String(40))
    canal: Mapped[str] = mapped_column(String(20), default="simulado")
    nota: Mapped[str | None] = mapped_column(Text, nullable=True)
    resultado: Mapped[str | None] = mapped_column(String(15), nullable=True)  # vendra | no_vendra | no_contesta


class DataIssue(Base):
    __tablename__ = "data_issues"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    fuente: Mapped[str] = mapped_column(String(40))
    fila: Mapped[str] = mapped_column(String(40))
    tipo: Mapped[str] = mapped_column(String(40))
    detalle: Mapped[str] = mapped_column(Text)


class ImportRun(Base):
    __tablename__ = "import_runs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ejecutado_en: Mapped[str] = mapped_column(String(30))
    resumen: Mapped[str] = mapped_column(Text)


# ---- Protecciones a nivel de base de datos (triggers) -------------------------------------
TRIGGERS = [
    # Bitácoras append-only: nadie (ni la app) puede modificar o borrar eventos.
    *[f"CREATE TRIGGER IF NOT EXISTS {t}_no_{op.lower()} BEFORE {op} ON {t} "
      f"BEGIN SELECT RAISE(ABORT, 'bitácora append-only: {op} no permitido'); END"
      for t in ("cita_eventos", "oferta_eventos") for op in ("UPDATE", "DELETE")],
    # Ofertas, cupos y citas no se borran.
    *[f"CREATE TRIGGER IF NOT EXISTS {t}_no_delete BEFORE DELETE ON {t} "
      f"BEGIN SELECT RAISE(ABORT, 'borrado no permitido en {t}'); END" for t in ("ofertas", "cupos", "citas")],
    # Una oferta no cambia de paciente/cupo/snapshot una vez creada.
    "CREATE TRIGGER IF NOT EXISTS ofertas_inmutables BEFORE UPDATE OF cupo_id, paciente_id, espera_id, generada_en, "
    "prioridad_snapshot, fecha_ingreso_snapshot, posicion_cola ON ofertas BEGIN SELECT RAISE(ABORT, 'campos de oferta inmutables'); END",
    # Una oferta ya resuelta no vuelve a pendiente ni cambia de estado.
    "CREATE TRIGGER IF NOT EXISTS ofertas_terminales BEFORE UPDATE OF estado ON ofertas WHEN OLD.estado <> 'pendiente' "
    "BEGIN SELECT RAISE(ABORT, 'oferta ya resuelta'); END",
    # R6 (protección adicional en BD): sin solapamiento de box, profesional ni paciente entre citas no canceladas.
    *[f"CREATE TRIGGER IF NOT EXISTS citas_overlap_{name} BEFORE INSERT ON citas WHEN NEW.estado <> 'cancelada' AND EXISTS "
      f"(SELECT 1 FROM citas c WHERE {cond} AND c.estado <> 'cancelada' AND c.inicio < NEW.fin AND c.fin > NEW.inicio) "
      f"BEGIN SELECT RAISE(ABORT, 'R6_{name.upper()}'); END"
      for name, cond in (("box", "c.centro_id = NEW.centro_id AND c.box = NEW.box"),
                         ("profesional", "c.profesional_id = NEW.profesional_id"),
                         ("paciente", "c.paciente_id = NEW.paciente_id"))],
]


MIGRACIONES = [("citas", "motivo_cancelacion", "VARCHAR(30)"),
               ("cupos", "origen", "VARCHAR(15) NOT NULL DEFAULT 'cancelacion'"),
               ("recordatorios", "resultado", "VARCHAR(15)")]


def create_all(engine):
    Base.metadata.create_all(engine)
    with engine.begin() as c:  # migración aditiva para bases creadas por versiones anteriores
        for tabla, col, tipo in MIGRACIONES:
            cols = [r[1] for r in c.exec_driver_sql(f"PRAGMA table_info({tabla})")]
            if col not in cols:
                c.exec_driver_sql(f"ALTER TABLE {tabla} ADD COLUMN {col} {tipo}")
    with engine.begin() as c:
        for ddl in TRIGGERS:
            c.exec_driver_sql(ddl)
