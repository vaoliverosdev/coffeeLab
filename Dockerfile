FROM python:3.14-slim AS wheels
WORKDIR /build
COPY requirements.txt .
RUN python -m pip install --no-cache-dir --require-hashes --only-binary=:all: --prefix=/install -r requirements.txt

FROM python:3.14-slim
ENV APP_ENV=production PORT=8080 PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY --from=wheels /install/ /usr/local/
COPY *.py alembic.ini sw.js ./
COPY alembic/ alembic/
COPY backend/ backend/
COPY static/ static/
USER 10001:10001
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD python -c "import os,urllib.request; urllib.request.urlopen('http://127.0.0.1:'+os.environ['PORT']+'/health/live',timeout=3).read()"
CMD ["sh","-c","exec python -m uvicorn main:app --host 0.0.0.0 --port \"$PORT\" --workers 1 --no-access-log"]
