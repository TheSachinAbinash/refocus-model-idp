# re:Focus — Run Guide & Credentials

This guide provides full instructions, terminal commands, network configuration, and account credentials for running the **re:Focus** backend, web dashboard, and mobile application.

---

## 1. Quick Overview

| Component | Target Users | URL / Port | Technology |
| :--- | :--- | :--- | :--- |
| **Backend API** | System Core | `http://0.0.0.0:8000` | FastAPI (Python) |
| **Web Dashboard** | Clinicians & Caregivers | `http://127.0.0.1:5173` | React, Vite, TypeScript |
| **Mobile App** | Patients | Connects to `http://<MAC_IP>:8000` | React Native, Expo (Android APK) |

---

## 2. Terminal Commands to Run Everything

All commands should be executed from the repository root:
```bash
cd /Users/gurunath_m/Downloads/refocus-model-idp-main
```

### Terminal 1: Backend API Server (Required)

The backend handles database persistence, authentication, device check ingestion, and synchronizes both web and mobile clients.

```bash
# 1. Set Python path
export PYTHONPATH=services/api

# 2. Start the server (bound to 0.0.0.0 so phone can connect over Wi-Fi)
./.venv/bin/python -m uvicorn refocus_api.main:create_app --factory --host 0.0.0.0 --port 8000
```

> **Find your laptop's Wi-Fi IP address (to enter in the phone app):**
> ```bash
> ipconfig getifaddr en0
> ```
> *Example output: `192.168.0.101`*

---

### Terminal 2: Web Dashboard (Clinician & Caregiver Portal)

The web dashboard is where staff review patient check history, respond to support requests, manage care teams, and view device logs.

```bash
pnpm --filter @refocus/web dev
```

* **Open in Browser:** [http://127.0.0.1:5173](http://127.0.0.1:5173)

---

### Terminal 3 (Optional): Mobile App Development Bundler

*(Only required if you are developing or running via Expo Go instead of using the installed standalone APK)*:

```bash
pnpm --filter @refocus/mobile start
```

If using the **installed APK** on your phone:
1. Simply tap the **re:Focus** app icon on your phone.
2. Ensure your phone is on the **same Wi-Fi network** as your laptop.
3. On the login screen, enter your laptop's IP address into the **Server Address** field:
   ```text
   http://192.168.0.101:8000
   ```

---

## 3. Account Credentials Reference

The local SQLite database (`.local/refocus.sqlite3`) is provisioned with the following accounts:

### 📱 Mobile App (Patient Accounts)

> The mobile app is restricted to **Patient** accounts only. Staff logins will be rejected.

| Account | Role | Username | Password | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Patient A** | `patient` | `patient.a@refocus.test` | `ztqIzLJgc0G-MJyBowRVbaU-9HzVfppzlWEgGlUT9mc` | Assigned to `fixture-001` device, primary demo account with check history |
| **Patient B** | `patient` | `patient.b@refocus.test` | `CHTrP0H_xCBnOeazRz6lUPoiRX-zURuLdBOJr-u9ow0` | Unassigned clean patient account |

---

### 💻 Web Dashboard (Staff Accounts)

> The web dashboard is restricted to **Clinician** and **Caregiver** staff accounts only. Patient logins will be rejected.

| Role | Name | Username | Password | Permissions & Views |
| :--- | :--- | :--- | :--- | :--- |
| **Clinician** | Demo Clinician | `clinician@refocus.test` | `FoHcgaT2Fin-Cx3gWdemddxoM08OXIsaIyemP5vhu1Q` | Care records, treatment plans, medication, clinical observations, scheduling, export |
| **Caregiver** | Demo Caregiver | `caregiver@refocus.test` | `DuPR3WSNyARJp3uJhAkSOcqWOnQeR_qhXz8mydFzwdM` | Assigned patient alerts, note review, support request acknowledgements |

---

### 📡 Hardware / Simulated Device Credentials

For sending sensor check readings or authenticating an ESP32/firmware device:

| Property | Value |
| :--- | :--- |
| **Device ID** | `fixture-001` |
| **Assigned Patient** | `patient-a` |
| **Data Source** | `fixture` |
| **Bearer Token** | `Dlg1q8JZoXe920lqDvqX3mCEbvoKV3fE4RxUZrDhsjY` |

---

## 4. Useful Helper Commands

### Simulate Device Sensor Readings (Heartbeat & Detection)
To simulate the physical device capturing person & speech presence and reporting it to both the phone and dashboard:
```bash
export PYTHONPATH=services/api
./.venv/bin/python -m refocus_api.emit_fixture
```

### View Live API Documentation (Swagger UI)
Open in your browser:
* **Interactive Docs:** [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)
* **API Health Check:** [http://127.0.0.1:8000/health](http://127.0.0.1:8000/health)

### Re-generate / Reset All Credentials & Database
If you ever want to wipe the demo database and create fresh random credentials:
```bash
rm -f .local/refocus.sqlite3 .local/demo-credentials.json
export PYTHONPATH=services/api
./.venv/bin/python -m refocus_api.cli seed-demo
cat .local/demo-credentials.json
```
