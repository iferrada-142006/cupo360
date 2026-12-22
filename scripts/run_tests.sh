#!/usr/bin/env bash
# Pruebas desde una base limpia: cada prueba crea su propia base SQLite temporal importada de dataset/original.
# NO toca data/cupo360.db ni el despliegue compartido.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r backend/requirements-dev.txt
cd backend && ../.venv/bin/python -m pytest -q "$@"
