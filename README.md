# re:Focus — Person & Speech Sensing System

> **Patent Granted** · Edge-to-application assistive sensing system pairing INT8-quantized embedded models with a FastAPI/SQLite service, clinician and caregiver React dashboards, and a bilingual English/Tamil React Native Android app.

re:Focus captures camera and microphone windows on Arduino-compatible edge hardware, runs local quantized inference, and syncs structured observation summaries to a role-isolated backend so patients, caregivers, and clinicians can track check history, initiate remote checks, and handle support requests.

---

## Frozen INT8 Model Results

Both models were trained and evaluated on frozen, deduplicated held-out test sets with explicit uncertainty thresholds:

| Modality | Model ID | Architecture / Input | TFLite Size | Held-Out Accuracy | F1 Score | Uncertainty Policy |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **Speech** | `speech-en-bn-recovery-01` | 49×40 log-mel CNN (`[1, 49, 40, 1]`) | 14 KB | **93.21%** *(99.0% recall)* | `0.9384` | `0.23 – 0.43` |
| **Person** | `person-baseline-01` | MobileNetV1 α=0.25 (`[1, 96, 96, 3]` RGB) | 305 KB | **75.30%** *(79.4% decided)* | `0.7513` | `0.35 – 0.55` |

> Model binaries and dataset artifacts are excluded from Git via `.gitignore`; portable firmware packaging, C headers, and desktop TFLite parity tooling live in [`ml/`](ml/README.md).

---

## System Architecture

```mermaid
flowchart LR
  Device["Arduino-Compatible Edge Device\n(Camera & Mic Capture · INT8 Inference · Local Feedback)"] -->|POST /api/v1/device/checks| API["FastAPI Service\n(Auth · Role Isolation · Idempotency)"]
  API --> DB[("SQLite WAL")]
  API --> Web["Clinician & Caregiver Web Portals\n(React · TypeScript · Vite)"]
  API --> Android["Patient Android App\n(React Native · Expo · EN / TA)"]
  Android -->|Remote Check Request| API
  API -->|GET /api/v1/device/commands/next| Device
```

### Stack

| Layer | Technologies |
| :--- | :--- |
| **Edge ML & DSP** | Python, TensorFlow / TFLite INT8 quantization, 16 kHz log-mel DSP, C headers |
| **Backend** | Python 3.12, FastAPI, SQLite (WAL mode), opaque bearer sessions, Docker Compose |
| **Web Portal** | React, TypeScript, Vite (clinician & caregiver workspaces, scheduling, CSV export) |
| **Mobile App** | React Native, Expo (Android APK, bilingual English & Tamil, device status & appointments) |
| **Shared Contracts** | TypeScript API contracts, validation, i18n translations, design tokens |

---

## Core Capabilities

- **Independent Modality Semantics**: Records person and speech presence separately (`detected`, `not_detected`, `uncertain`, `unable_to_assess`, `not_requested`) with explicit capture status (`ok`, `unavailable`, `failed`, `unusable`, `not_requested`).
- **Idempotent Device API (`v1`)**:
  - `POST /api/v1/device/heartbeat` — firmware version, uptime, busy state, and sensor health
  - `POST /api/v1/device/checks` — deduplicated check upload by `(device_id, boot_id, check_id)` with conflict protection (`409`)
  - `GET /api/v1/device/commands/next` & `POST /api/v1/device/commands/{command_id}/ack` — remote check polling and acknowledgement
- **Role-Isolated Workflows**: Server-enforced patient assignments across patient, caregiver, and clinician roles, supporting notes, support acknowledgements, appointments, and CSV reporting.
- **Automated Verification**: 73 API integration tests (isolation, token expiry, idempotency, restart recovery) and 33 ML pipeline & firmware-bundle safeguards.

---

## Repository Layout

```text
refocus/
├── apps/
│   ├── web/              # Clinician & caregiver web dashboards (React + Vite)
│   └── mobile/           # Patient Android app (React Native + Expo)
├── services/
│   └── api/              # FastAPI backend, SQLite persistence & CLI tools
├── packages/
│   ├── contracts/        # Shared device & application API contracts
│   └── shared/           # Shared TypeScript client logic, i18n (EN/TA) & tokens
├── ml/                   # Colab pipelines, frozen model contracts & firmware packager
├── docs/                 # API contracts, setup, deployment & testing guides
└── tests/                # End-to-end integration tests
```

---

## Quick Start

### Local API & Web Client

Requires **Python 3.12** and **Node.js / pnpm**.

```powershell
# 1. Install backend dependencies & seed isolated demo accounts
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r services/api/requirements.lock.txt
$env:PYTHONPATH = "services/api"
.\.venv\Scripts\python.exe -m refocus_api.cli seed-demo

# 2. Start the FastAPI server (http://127.0.0.1:8000/docs)
.\.venv\Scripts\python.exe -m uvicorn refocus_api.main:create_app --factory --host 127.0.0.1 --port 8000

# 3. Start the web portal (in another terminal)
pnpm install
pnpm dev:web
```

Run the backend test suite:

```powershell
$env:PYTHONPATH = "services/api"
.\.venv\Scripts\python.exe -m pytest -q
```

### Docker Compose

```powershell
docker compose build
docker compose run --rm api python -m refocus_api.cli seed-demo --output /data/demo-credentials.json
docker compose up -d
```

---

## Documentation

| Guide | Topic |
| :--- | :--- |
| [Device Contract](docs/device-contract.md) | Frozen v1 firmware/backend payload & observation schema |
| [Remote Commands](docs/hardware-api-update.md) | App-origin check polling, expiry & idempotency rules |
| [Device Logs](docs/device-logs.md) | Structured operational log upload & retry contract |
| [Backend Development](docs/development.md) | API provisioning, auth, tests & fixture simulator |
| [Client Development](docs/client-development.md) | Web & React Native / Expo client setup |
| [Deployment Guide](docs/deployment.md) | Single-origin serving, Docker Compose & backup/rollback |
| [ML & Frozen Models](ml/FROZEN_MODELS.md) | Model identities, preprocessing specs & firmware handoff |
