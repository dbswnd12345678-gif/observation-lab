FROM node:24-bookworm-slim AS node
FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend ./backend
COPY observation-agent.js observation-media.js package.json ./
COPY research ./research
COPY public ./public
ENV PORT=3000 DATA_DIR=/data PYTHONDONTWRITEBYTECODE=1
EXPOSE 3000
CMD ["sh", "-c", "exec uvicorn backend.app:app --host 0.0.0.0 --port \"$PORT\""]
