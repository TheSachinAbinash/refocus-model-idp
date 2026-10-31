# Session checkpoint — 14 October 2026

Work resumed at the owner's request. Current work is saved in the checkout and is **not committed or pushed**. The last remote commit is `88cef60` on `main` at `TheSachinAbinash/refocus-model-idp`. The owner installed the APK manually on a Samsung Galaxy S23 Ultra running Android 16.

## Completed in this session

- Patient notes and support requests, optional check linkage, idempotent submissions and assigned-patient access.
- Caregiver acknowledgement, preserving the original acknowledgement actor/time.
- Clinician server-side receipt-date/person/speech/source filters, observation counts and CSV export with spreadsheet formula protection.
- Persistent remote commands: queued, accepted, completed, rejected, expired and failed. Acceptance is correlated to device/boot, results are stored atomically, and delayed uploads after a server completion timeout remain visible.
- Fixture-only device client with persisted pending command/result retry state and independent modality scenarios.
- Shared English/Tamil workflows connected to web and native Android source.
- Built web UI served with FastAPI at one origin; container configuration, deployment/backup instructions, hardware API update and evaluation/handset guides.
- Portable Microsoft JDK 17.0.20.1 and Android command-line tools downloaded from official sources and verified by SHA-256. SDK platform 36, build tools 36.0.0, platform tools, NDK 27.1.12297006 and CMake 3.22.1 are installed under ignored `.local`.

The owner chose local Android tooling and explicitly authorized acceptance of Google's SDK terms. No cloud build account is needed. Toolchain paths are in `.local/android-toolchain.json`.

## Verification

- **49 backend integration tests passed**, including command concurrency/retries/restart, care permissions, CSV filtering and backup safety. One existing Starlette/httpx deprecation warning remains.
- **27 shared-client tests passed**, including the opt-in live API test for all four demo accounts.
- Shared/web/Android type checks passed; web production build and Android Hermes export passed.
- The normal Android Hermes export also passed after the new build-specific Metro configuration was added. The release source map contains one React production entrypoint and one React Native entrypoint.
- Browser verified patient note/support creation, caregiver acknowledgement returning to the patient, a remote fixture check appearing in history, and clinician filtering/CSV download. The export contained exactly the filtered record.
- After resuming, browser verification covered failed note delivery with retained draft, exactly one stored note after retry, and Tamil care/report screens at phone and desktop widths without page overflow.
- Unified web/API route test and Compose configuration validation passed. Docker image build/run is unverified because Docker Desktop's daemon was not running.
- A consistent local SQLite backup exists at `.local/backups/pre-handset.sqlite3`. Development records remain explicitly identifiable as software-demo entries; sensor checks retain fixture provenance.

## Local APK build

The initial release build failed during Gradle startup with:

```text
java.io.IOException: Unable to establish loopback connection
```

This was resolved by scoping Java temporary/socket files to `.local/java-tmp`. Native compilation subsequently hit Ninja's Windows path limit for generated objects and dependency headers. The build script now uses a temporary short drive mapping, puts generated app CMake files in `.local/cxx`, requests path hashing at 240 characters, and disables Kotlin incremental caching across the mapped/physical roots. A build-specific Metro override resolves the shared workspace package through the mapped root. **Release assembly succeeded**, including release lint checks. Its temporary drive mapping has been removed. The log is `.local/android-build.log`; SDK installation log is `.local/android-sdk-install.log`.

The APK is `.local/artifacts/refocus-demo.apk`, 33,942,736 bytes, SHA-256 `14aaf5faec74a4cc6561e414bf6cb4cde4291f50e6a3908eb54fd74232105802`. `scripts/inspect_android.py` passed archive, package (`org.refocus.research`), minimum SDK 24/target 36, both ARM ABI libraries, bundled JavaScript (1,575,420 bytes), release debug flag, local HTTP flag and APK v2 signature checks. Inspection metadata is `.local/artifacts/refocus-demo.verification.json`.

A copy is served at `http://192.168.1.15:8000/refocus-demo.apk` from ignored `apps/web/dist`. Its download route returned HTTP 200 with the correct length, and the copy's SHA-256 matches. On a Samsung Galaxy S23 Ultra running Android 16, the owner confirmed installation, launch, patient A sign-in/history, switching to Tamil, saving a note, sending support and a remote fixture check reaching completed. Read-only backend verification found one "Phone test" note (#3), one support request (#2), and a completed command linked to fixture check #3 with matching command identity.

The caregiver web dashboard displayed those phone submissions and the completed fixture check. After the agent acknowledged support request #2, the owner confirmed the acknowledgement appeared on the phone. The owner also confirmed a connection error while offline and recovery after restoring connectivity/refreshing, with saved entries retained. The acknowledgement is persisted in the backend. Screenshot evidence is `.local/previews/phone-support-acknowledged.png`.

The main fixture-based Android demo workflow has passed on this handset. Relaunch/re-authentication, incorrect credentials, staff-account rejection, patient B isolation and detailed keyboard/accessibility checks remain additional native acceptance checks. Browser Tamil-layout and failed-submission/reconnect checks are complete. Keep fixture software tests separate from real Arduino/model validation.

## Resume

From the repository root:

```powershell
$env:PYTHONPATH = 'services/api'
$env:REFOCUS_WEB_DIRECTORY = 'apps/web/dist'
.\.venv\Scripts\python.exe -m uvicorn refocus_api.main:create_app --factory --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000` for the built UI or run `pnpm dev:web` for the development UI on 5173. The current session's server is bound to `0.0.0.0:8000` for manual phone testing; its LAN health URL `http://192.168.1.15:8000/health` returned version `0.3.0`. The owner confirmed this URL also returns `status: ok` in the phone browser. Local credentials are in ignored `.local/demo-credentials.json`; do not commit or print them.

For a fixture device, run `.\.venv\Scripts\python.exe -u -m refocus_api.simulate_device --watch --scenario speech_only`. It uses `.local/fixture-device-state.json`. This watcher is currently active for handset remote-check testing. Stop it before recording real hardware evidence.

For the APK, run `scripts/build_android.ps1`. It regenerates Expo Android sources and builds an ARM64/ARMv7 release variant with bundled JS and a local demonstration signing key. It sets SDK/JDK/Gradle/temp/CMake paths locally; no global PATH/registry edits were made. Downloads, build caches, generated native sources, databases, credentials and APK artifacts are ignored by Git.

Review the working changes and complete outstanding verification before the next requested commit/push. No Azure resource was deployed or changed.
