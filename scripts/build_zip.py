"""Genera el ZIP de entrega (excluye node_modules, .venv, .git, dist, cachés, bases de datos y logs)."""
import sys, zipfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "entrega" / "cupo360_entrega.zip"
EXCL_DIRS = {"node_modules", ".venv", ".git", "dist", "build", "__pycache__", ".pytest_cache", "data", "entrega", ".mypy_cache"}
EXCL_SUF = {".pyc", ".log", ".db", ".db-wal", ".db-shm", ".zip"}
OUT.parent.mkdir(exist_ok=True)
n = 0
with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    for p in sorted(ROOT.rglob("*")):
        rel = p.relative_to(ROOT)
        if p.is_dir() or EXCL_DIRS & set(rel.parts) or p.suffix in EXCL_SUF or p.name in (".env",) or p.name.startswith(".env."):
            continue
        z.write(p, Path("cupo360") / rel); n += 1
print(f"{n} archivos -> {OUT} ({OUT.stat().st_size/1024:.0f} KB)")
