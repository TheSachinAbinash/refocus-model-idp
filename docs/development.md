# Backend development

The first milestone is a local FastAPI/SQLite service with device ingestion, contract validation, demo accounts, authentication and scoped check-history/device-status reads. The new web and Android clients use this foundation; see [client-development.md](client-development.md).

## Environment

Use Python 3.12. This checkout already has a prepared `.venv` with dependencies installed. For a new checkout:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r services/api/requirements.lock.txt
```

`requirements.in` records direct ranges; `requirements.lock.txt` records the complete tested set. `.env.example` is a template: the service reads shell environment variables and does not auto-load an env file.

Run all commands from the repository root. Set the source path once per terminal:

```powershell
$env:PYTHONPATH = "services/api"
```

## Provision demo accounts

```powershell
.\.venv\Scripts\python.exe -m refocus_api.cli seed-demo
```

This provisions two demo patients, a caregiver and a clinician. Staff are assigned to patient A only. It also creates `fixture-001` for patient A. Random passwords and the device token are saved in the ignored `.local/demo-credentials.json`; the database stores hashes. Seeding requires an empty database and a new credentials path. It never silently resets existing accounts.

The default database is `.local/refocus.sqlite3`. Set `REFOCUS_DATABASE_PATH` before provisioning and serving to select another database. Keep the local demo credentials out of Git and do not send them to the hardware teammate.

## Run and exercise the API

```powershell
.\.venv\Scripts\python.exe -m uvicorn refocus_api.main:create_app --factory --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000/docs` for the API explorer and `/health` for readiness. Run `pnpm dev:web` for the application interface at `http://127.0.0.1:5173`.

In another terminal with the same source path:

```powershell
.\.venv\Scripts\python.exe -m refocus_api.emit_fixture
```

This sends a heartbeat and a completion under a fixture credential. Repeating it returns a duplicate completion. Records are visibly labelled `data_source=fixture`; this utility makes no hardware/ML performance claim.

Read the assigned patient's history:

```powershell
$demoCredentials = Get-Content .local/demo-credentials.json -Raw | ConvertFrom-Json
$loginBody = @{
    username = $demoCredentials.users[0].username
    password = $demoCredentials.users[0].password
} | ConvertTo-Json
$sessionResult = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/v1/auth/login -ContentType application/json -Body $loginBody
$sessionHeaders = @{ Authorization = "Bearer " + $sessionResult.access_token }
Invoke-RestMethod -Uri http://127.0.0.1:8000/api/v1/patients/patient-a/checks -Headers $sessionHeaders
```

Sessions are random opaque bearer tokens, expire after eight hours, and are revoked by logout. Login cannot choose a role. Server-side assignments protect history, individual check and device-status reads. Invalid/unassigned patient records return `404`. Device tokens and application sessions are distinct. A basic failed-login throttle runs in process; this service targets a single-instance demonstrator. Account administration/recovery and multi-instance deployment remain later work.

## Application endpoints

| Route                                       | Purpose                                  |
| ------------------------------------------- | ---------------------------------------- |
| `POST /api/v1/auth/login`                   | Username/password login                  |
| `GET /api/v1/auth/me`                       | Current account                          |
| `POST /api/v1/auth/logout`                  | Revoke current session                   |
| `GET /api/v1/patients`                      | Permitted patients                       |
| `GET /api/v1/patients/{patient_id}/checks`  | Paginated check history                  |
| `GET /api/v1/checks/{record_id}`            | One permitted check                      |
| `GET /api/v1/patients/{patient_id}/devices` | Heartbeat, freshness and device identity |

## Hardware provisioning and networking

```powershell
.\.venv\Scripts\python.exe -m refocus_api.cli provision-device --device-id refocus-001 --patient-id patient-a --output .local/refocus-001-credentials.json
```

This creates a dedicated hardware credential after checking the patient assignment. It does not overwrite an existing device. Give only that device credential and reachable server URL to the teammate through a private channel. Physical firmware validation is still required.

The service binds locally by default. For a trusted-LAN hardware test, deliberately bind to `0.0.0.0`, configure the host's network/firewall, and provide its reachable LAN IP. Azure requires HTTPS with certificate validation. CORS allows the local Vite origins on port 5173; change `REFOCUS_CORS_ORIGINS` to an explicit comma-separated list as needed.

## Tests and contract export

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m refocus_api.export_contracts
```

Tests use isolated SQLite databases and cover patient isolation, credential scope, expiry/logout, invalid input, independent modality results, sensor failure, heartbeat freshness, retries/conflicts, pagination and restart persistence. A schema test detects contract drift. Restricted environments must permit pytest's temporary database writes.

## Care and command workflows

Care management adds patient registration, versioned details/contacts, treatment/medications, clinician observations, own profile/preferences and caregiver assignment to an existing staff account. Scheduling adds assigned-patient appointment reads and clinician-owned versioned appointment writes with timezone/overlap validation. Notification reads and bulk per-user read/importance updates are scoped through current assignments. See generated OpenAPI for route schemas and [UI_UX_SESSION_CHECKPOINT.md](UI_UX_SESSION_CHECKPOINT.md) for the connected UI. The optional system-log extension is documented in [device-logs.md](device-logs.md).

Patient appointment discovery uses `GET /api/v1/patients/{patient_id}/appointments` with timezone-aware range bounds and keyset pagination. It is restricted to that patient; staff keep using `/api/v1/appointments`. No write permissions changed. See [patient-appointments.md](patient-appointments.md).

Patient notes/support, caregiver acknowledgements, clinician summaries/CSV, server-side filters and remote-check command lifecycle are implemented. The SQLite schema upgrade adds tables without replacing existing records or credentials. See [hardware-api-update.md](hardware-api-update.md) for command semantics and [evaluation.md](evaluation.md) for an end-to-end workflow rehearsal.

Run `.\.venv\Scripts\python.exe -u -m refocus_api.simulate_device --watch --scenario speech_only` to keep a fixture heartbeat alive and complete patient-requested checks. The simulator persists pending command/result identities in ignored `.local/fixture-device-state.json`; it refuses hardware credentials and makes no inference or hardware-performance claim.
