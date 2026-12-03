# syntax=docker/dockerfile:1
FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app/backend
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 rippleops \
    && useradd --uid 10001 --gid rippleops --no-create-home rippleops \
    && mkdir -p /app/data/raw /app/data/forecast \
    && chown -R rippleops:rippleops /app/data

COPY backend/requirements*.txt ./backend/
RUN --mount=type=cache,target=/root/.cache/pip pip install -r backend/requirements-forecast.txt

COPY backend/rippleops ./backend/rippleops
COPY backend/migrations ./backend/migrations
COPY alembic.ini ./

USER rippleops
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "rippleops.main:app", "--host", "0.0.0.0", "--port", "8000", "--timeout-graceful-shutdown", "25", "--no-access-log"]
