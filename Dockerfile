FROM python:3.13-slim
WORKDIR /app
COPY pyproject.toml README.md ./
COPY src ./src
RUN pip install --no-cache-dir . "psycopg[binary]>=3.2" "cryptography>=43"
RUN useradd --system --uid 10001 contextgw-cp && mkdir /data && chown contextgw-cp /data
USER contextgw-cp
ENV CP_DATA=/data/cp.json CP_HOST=0.0.0.0 CP_PORT=8200
EXPOSE 8200
HEALTHCHECK CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8200/healthz')"
CMD ["python", "-m", "cp.app"]
