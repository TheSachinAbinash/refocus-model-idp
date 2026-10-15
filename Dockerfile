FROM node:24-bookworm-slim AS web
WORKDIR /build
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web ./apps/web
COPY apps/mobile/package.json ./apps/mobile/package.json
COPY packages/shared ./packages/shared
COPY packages/contracts ./packages/contracts
RUN pnpm install --frozen-lockfile --filter @refocus/web...
RUN pnpm build:web

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app/services/api
ENV REFOCUS_DATABASE_PATH=/data/refocus.sqlite3 REFOCUS_WEB_DIRECTORY=/app/web
COPY services/api/requirements.lock.txt ./requirements.lock.txt
RUN pip install --no-cache-dir -r requirements.lock.txt
COPY services/api ./services/api
COPY packages/contracts ./packages/contracts
COPY --from=web /build/apps/web/dist ./web
RUN groupadd --gid 10001 refocus && useradd --uid 10001 --gid refocus refocus && mkdir /data && chown refocus:refocus /data
USER refocus
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)"
CMD ["python", "-m", "uvicorn", "refocus_api.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
