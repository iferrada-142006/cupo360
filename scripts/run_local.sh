#!/usr/bin/env bash
# Ejecución local sin Docker. Uso: scripts/run_local.sh [puerto]   (por defecto 8360)
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${1:-8360}"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r backend/requirements.txt
if [ ! -f frontend/dist/index.html ]; then
  (cd frontend && npm ci --no-audit --no-fund && npm run build)
fi
echo "Cupo360 en http://127.0.0.1:${PORT}  (base: data/cupo360.db; se crea e importa solo si no existe)"
exec .venv/bin/uvicorn app.main:app_factory --factory --app-dir backend --host 127.0.0.1 --port "$PORT"
