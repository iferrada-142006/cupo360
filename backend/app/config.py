"""Configuración de Cupo360. Sin secretos; todo configurable por variables de entorno."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATASET_DIR = Path(os.environ.get("CUPO360_DATASET", ROOT / "dataset" / "original"))
DB_PATH = Path(os.environ.get("CUPO360_DB", ROOT / "data" / "cupo360.db"))
FRONTEND_DIST = Path(os.environ.get("CUPO360_FRONTEND", ROOT / "frontend" / "dist"))
TZ_NAME = "America/Santiago"
REFERENCE_NOW = "2026-12-16 12:00:00"   # reloj de negocio inicial (hora local Santiago)
MIN_RELEASE_MINUTES = 60                # R2
RISK_WINDOW_DAYS = 90                   # R7
RISK_MIN_NOSHOWS = 2                    # R7
