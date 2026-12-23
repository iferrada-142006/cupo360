"""Una copia de datos por visita: cada visitante (cabecera X-Sesion) trabaja sobre su propia base, partiendo de la plantilla.

«Empezar de nuevo» = el cliente pide una sesión nueva. No se borra ningún registro: las bases anteriores quedan intactas (R5).
"""
import re
import shutil
import sqlite3
import threading
from collections import OrderedDict
from pathlib import Path
from .bootstrap import init_db

ID_OK = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
MAX_ABIERTAS = 40


class Sesiones:
    def __init__(self, base: Path):
        self.dir = base.parent / "sesiones"
        self.cache: OrderedDict[str, tuple] = OrderedDict()
        self.lock = threading.Lock()

    def _plantilla(self) -> Path:
        p = self.dir / "_plantilla.db"
        if not p.exists():
            self.dir.mkdir(parents=True, exist_ok=True)
            tmp = self.dir / "_plantilla.tmp"
            for suf in ("", "-wal", "-shm"):
                Path(str(tmp) + suf).unlink(missing_ok=True)
            eng, _, _ = init_db(str(tmp))
            eng.dispose()
            for suf in ("-wal", "-shm"):
                Path(str(tmp) + suf).unlink(missing_ok=True)
            tmp.rename(p)
        return p

    def existe(self, sid: str) -> bool:
        return bool(ID_OK.match(sid or ""))

    def obtener(self, sid: str):
        """Devuelve (engine, SessionFactory) de la sesión; la crea copiando la plantilla si es nueva."""
        with self.lock:
            if sid in self.cache:
                self.cache.move_to_end(sid)
                return self.cache[sid]
            destino = self.dir / f"{sid}.db"
            if not destino.exists():
                self.dir.mkdir(parents=True, exist_ok=True)
                origen = sqlite3.connect(str(self._plantilla()))
                dst = sqlite3.connect(str(destino))
                origen.backup(dst)
                dst.close()
                origen.close()
            eng, SF, _ = init_db(str(destino))
            self.cache[sid] = (eng, SF)
            while len(self.cache) > MAX_ABIERTAS:
                _, (e, _) = self.cache.popitem(last=False)
                e.dispose()
            return eng, SF
