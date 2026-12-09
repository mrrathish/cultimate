FROM node:22-slim AS web
WORKDIR /build
COPY package.json yarn.lock* ./
RUN corepack enable && yarn install --non-interactive
COPY vite.config.js ./
COPY frontend ./frontend
RUN yarn build

FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PORT=8080 CULTIMATE_DB=/data/cultimate.sqlite3
WORKDIR /app
COPY requirements.txt .
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY connectors.json ./connectors.json
COPY connector_data ./connector_data
COPY --from=web /build/frontend/dist ./frontend/dist
RUN groupadd --system mate && useradd --system -g mate mate && mkdir -p /data && chown -R mate:mate /data /app
USER mate
EXPOSE 8080
CMD ["sh","-c","uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080} --proxy-headers --ws-max-size 3000000"]
