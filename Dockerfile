# Cupo360 — imagen única: frontend compilado servido por FastAPI (mismo origen).
FROM node:20-alpine AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 CUPO360_DB=/data/cupo360.db CUPO360_FRONTEND=/app/frontend/dist
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/ backend/
COPY dataset/ dataset/
COPY --from=web /web/dist frontend/dist
RUN mkdir /data && useradd -r cupo360 && chown cupo360 /data
USER cupo360
EXPOSE 8360
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request as u;u.urlopen('http://127.0.0.1:8360/api/health')"
CMD ["uvicorn", "app.main:app_factory", "--factory", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8360"]
