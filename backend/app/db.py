"""Motor SQLite: claves foráneas, WAL, transacciones de escritura inmediatas y tipo de fecha local."""
from datetime import datetime
from sqlalchemy import create_engine, event, types
from sqlalchemy.orm import sessionmaker, DeclarativeBase

FMT = "%Y-%m-%d %H:%M:%S"


class LocalDT(types.TypeDecorator):
    """Fecha/hora local (America/Santiago) guardada como texto 'YYYY-MM-DD HH:MM:SS'.

    El formato fijo y ordenable permite comparar y ordenar correctamente en SQL.
    """
    impl = types.String(19)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if isinstance(value, str):
            value = datetime.fromisoformat(value)
        return value.strftime(FMT)

    def process_result_value(self, value, dialect):
        return None if value is None else datetime.strptime(value, FMT)


class Base(DeclarativeBase):
    pass


def make_engine(path: str):
    url = "sqlite://" if path == ":memory:" else f"sqlite:///{path}"
    eng = create_engine(url, connect_args={"check_same_thread": False, "timeout": 15}, future=True)

    @event.listens_for(eng, "connect")
    def _pragmas(dbapi, _):
        dbapi.isolation_level = None  # control manual de transacciones
        cur = dbapi.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA synchronous=NORMAL")
        cur.close()

    @event.listens_for(eng, "begin")
    def _begin(conn):
        conn.exec_driver_sql("BEGIN")

    return eng


def make_session_factory(engine):
    return sessionmaker(bind=engine, expire_on_commit=False, autoflush=False, future=True)


def lock_write(session):
    """Toma el bloqueo de escritura de SQLite al inicio de una operación de escritura.

    Debe ser la PRIMERA sentencia de la transacción: así 'revalidar + insertar' queda serializado
    entre procesos/hilos (equivale a BEGIN IMMEDIATE) y no hay lecturas obsoletas.
    """
    from sqlalchemy import text
    session.execute(text("UPDATE reloj SET id = id WHERE id = 1"))
