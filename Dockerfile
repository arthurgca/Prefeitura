FROM alpine:3.21

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=8080

WORKDIR /app

# Instala apenas Python 3 (stdlib) + certificados raiz para HTTPS do Google Sheets
# e remove módulos/arquivos não usados em runtime para enxugar a imagem
RUN apk add --no-cache python3 ca-certificates '!python3-pyc' '!python3-pycache-pyc0' \
    && rm -rf \
      /usr/lib/python3.*/ensurepip \
      /usr/lib/python3.*/idlelib \
      /usr/lib/python3.*/pydoc_data \
      /usr/lib/python3.*/tkinter \
      /usr/lib/python3.*/turtledemo \
      /usr/lib/python3.*/unittest \
      /usr/lib/python3.*/test \
      /usr/lib/python3.*/distutils \
    && find /usr/lib/python3.* -type d -name '__pycache__' -exec rm -rf {} + \
    && addgroup -S app && adduser -S -G app app

COPY --chown=app:app index.html style.css app.js server.py ./
COPY --chown=app:app vendor ./vendor
COPY --chown=app:app mapas ./mapas
COPY --chown=app:app dados ./dados

RUN mkdir -p /app/dados/snapshot && chown -R app:app /app/dados/snapshot

USER app

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1

CMD ["python3", "server.py"]
