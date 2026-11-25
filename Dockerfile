# Builds for the machine it runs on (arm64 on a Raspberry Pi 4, amd64 elsewhere).
FROM python:3.13-slim AS deps
RUN apt-get update && apt-get install -y --no-install-recommends build-essential && rm -rf /var/lib/apt/lists/*
RUN python -m venv /venv
COPY server/requirements.txt /tmp/requirements.txt
RUN /venv/bin/pip install --no-cache-dir -r /tmp/requirements.txt

FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 BALTTP_DATA=/data PATH=/venv/bin:$PATH
RUN useradd --system --uid 1000 --create-home --home-dir /home/balttp balttp && mkdir /data && chown balttp /data
COPY --from=deps /venv /venv
WORKDIR /app
COPY server/app server/app
COPY client client
COPY vendor/archipelago vendor/archipelago
# Archipelago imports every game world at start-up; only ALttP is used, so drop the rest to keep each
# generation fast on a small board.
RUN cd vendor/archipelago/worlds && find . -mindepth 1 -maxdepth 1 -type d ! -name alttp ! -name generic ! -name __pycache__ -exec rm -rf {} +
RUN mkdir -p vendor/archipelago/Players vendor/archipelago/output && chown -R balttp vendor/archipelago/Players vendor/archipelago/output
USER balttp
VOLUME /data
EXPOSE 8000
WORKDIR /app/server
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/api/options-schema', timeout=4)" || exit 1
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips=*"]
