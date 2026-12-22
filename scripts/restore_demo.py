"""Restauración EXPLÍCITA de la demostración: respalda y reemplaza la base por una importación limpia.
Nunca se ejecuta automáticamente ni está expuesta en la API. Requiere variable y bandera:
    CUPO360_ALLOW_RESET=1 .venv/bin/python scripts/restore_demo.py --yes-reset-demo
Detenga el servidor antes de restaurar."""
import os, shutil, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from app import config
from app.bootstrap import init_db

if os.environ.get("CUPO360_ALLOW_RESET") != "1" or "--yes-reset-demo" not in sys.argv:
    sys.exit("Rechazado: requiere CUPO360_ALLOW_RESET=1 y --yes-reset-demo (solo entorno de demostración).")
db = Path(config.DB_PATH)
if db.exists():
    bk = db.parent / "backups"; bk.mkdir(exist_ok=True)
    dest = bk / f"{db.stem}_{time.strftime('%Y%m%d_%H%M%S')}.db"
    shutil.copy2(db, dest); print("Respaldo:", dest)
    for ext in ("", "-wal", "-shm"):
        Path(str(db) + ext).unlink(missing_ok=True)
print("Base restaurada:", init_db()[2])
