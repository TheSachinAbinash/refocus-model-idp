# Local server and Azure deployment

The application can serve its built web UI and FastAPI routes from one origin. The Python service remains the source of authentication, permissions and records; hardware inference stays on the device. Use one service process with SQLite and persistent storage.

## Without Docker

From the repository root, after installing dependencies:

```powershell
pnpm build:web
$env:PYTHONPATH = 'services/api'
$env:REFOCUS_WEB_DIRECTORY = 'apps/web/dist'
.\.venv\Scripts\python.exe -m uvicorn refocus_api.main:create_app --factory --host 127.0.0.1 --port 8000 --workers 1
```

The web application, `/docs`, `/health` and `/api/v1` are all served at `http://127.0.0.1:8000`. The production web bundle uses its own origin unless `VITE_API_BASE_URL` was explicitly set while building. Development Vite at port 5173 retains the port-8000 API default.

For a private LAN phone/board demonstration, use `--host 0.0.0.0`, permit port 8000 through the private-network firewall, and give clients the server's LAN address. Bind only to loopback when LAN access is unnecessary. The same procedure works on a Linux Azure VM with an appropriate virtual environment and environment-variable syntax.

## Container package

`Dockerfile` builds the web client, installs pinned Python dependencies, and runs the service as a non-root user. `compose.yaml` stores SQLite in a named `refocus-data` volume and exposes the unified application on loopback port 8080. Private data, credentials, `.env` files and development toolchains are excluded from the build context.

```powershell
docker compose build
docker compose run --rm api python -m refocus_api.cli seed-demo --output /data/demo-credentials.json
docker compose up -d
docker compose ps
```

Read the demo credentials directly from the protected volume when needed. Do not include them in image layers or repository files. Seeding refuses an existing database; use existing accounts when restarting.

To expose the container on a private LAN, set `REFOCUS_BIND_ADDRESS=0.0.0.0` in the shell before `docker compose up -d`. The phone/board address becomes `http://<server-LAN-IP>:8080`. Compose can read its own root `.env` for variable substitution; the Python service does not automatically read dotenv files.

The Compose configuration has been validated locally. A container build/run is not verified yet because Docker Desktop's Linux daemon was not running during implementation. The direct Python/static-client route has its own integration test and can be used without Docker.

## Azure

Use the existing VM with persistent disk storage and the same single-process deployment. Put an HTTPS reverse proxy in front of the loopback API, allow the intended HTTPS entry port in Azure/network rules, and configure Android/device clients with that HTTPS origin. Keep SQLite and provisioning credentials outside served web directories. Actual VM/domain setup remains dependent on the selected host details; this checkout has not deployed or altered an Azure resource.

Set `REFOCUS_CORS_ORIGINS` to the exact web origins when serving the client separately. A unified-origin deployment does not need cross-origin browser access. Retain certificate validation on device connections. The local Android demo build permits HTTP for private-network testing; HTTPS builds can omit that permission.

## Backup and rollback

Use SQLite's backup API, which includes a consistent view of an active WAL database:

```powershell
$env:PYTHONPATH = 'services/api'
.\.venv\Scripts\python.exe -m refocus_api.cli backup --output .local/backups/refocus-before-update.sqlite3
```

In a container, choose an output path under `/data/backups`. The command refuses to replace an existing backup or the active database. Keep backups private; they contain notes and user/device/session hashes.

Before updating, create a backup and record the deployed Git revision. The current schema upgrade adds tables/indexes without replacing existing users, device credentials, checks or sessions. For rollback, stop the service, retain the current database plus WAL/SHM files as a recovery copy, and restore a consistent backup to the configured database path before restarting. Avoid mixing a restored database with WAL files from another database version.

## Readiness checklist

- `/health` succeeds and reports the expected service version.
- Browser login reads only assigned patients; unauthorized reads return `404`.
- Patient support requests appear for the assigned caregiver and acknowledgement is visible to the patient.
- Clinician reports/export use the same filters and retain fixture/hardware provenance.
- Device credentials are separate from user sessions; no credential is embedded in web or Android source.
- A physical device can reach the chosen server, and the phone can reach it independently.
- Backups and restart behavior have been rehearsed before the final hardware demonstration.
