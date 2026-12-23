"""Inicialización segura: crea esquema e importa SOLO si la base está vacía. Nunca borra datos."""
from . import config
from .db import make_engine, make_session_factory
from .models import create_all
from .importer import run_import
from .services.importadas import liberar_importadas


def init_db(path: str | None = None):
    p = str(path or config.DB_PATH)
    if p != ":memory:":
        config.Path(p).parent.mkdir(parents=True, exist_ok=True)
    engine = make_engine(p)
    create_all(engine)
    SF = make_session_factory(engine)
    with SF.begin() as s:
        res = run_import(s)
        liberar_importadas(s)
    return engine, SF, res
