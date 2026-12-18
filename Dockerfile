FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=8080

WORKDIR /app

# Cria usuário sem privilégios de root
RUN groupadd --system app && useradd --system --gid app app

# Copia apenas os arquivos necessários para o runtime
COPY --chown=app:app index.html style.css app.js server.py ./
COPY --chown=app:app mapas ./mapas
COPY --chown=app:app dados ./dados

USER app

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/healthz', timeout=3)" || exit 1

CMD ["python", "server.py"]
