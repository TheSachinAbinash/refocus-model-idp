# Isolated hardware integration QA

Use this environment when the hardware teammate is ready to connect firmware. The accepted web/Android UI, existing demo database, earlier workflow QA and frozen models remain unchanged. No schema or API change is required.

The helper provisions a new database, synthetic assigned patient/clinician/caregiver accounts, an unassigned patient for isolation checks, one fixture device and one hardware device using the existing provisioning functions. Credentials and generated artifacts stay under ignored `.local/qa/hardware-<id>/`.

## Prepared local run — 19 October 2026

The current run is `.local/qa/hardware-462c1dad3e46/` on default port8002. No server has been started and no private firmware header with a live LAN URL has been exported yet. The11-group software rehearsal passed in its disposable backup at `software-check-2db6fa2d3333/report.json`. The live run has zero checks, commands or heartbeats; all manual physical acceptance items remain `not_run`. Existing demo/earlier QA logical fingerprints matched before/after and after rehearsal. The previously sent firmware ZIP is unchanged.

The helper/tests and this guide are part of the source checkpoint; the run directory, private credentials and reports are local generated artifacts excluded from Git. A new checkout must prepare its own run or receive the intended private configuration separately.

Verification: all73 API integration tests passed, including seven new isolation/configuration/provenance safeguards. An existing upstream Starlette/httpx deprecation warning remains. These checks do not establish board, handset or real-network behavior.

## Prepare

From the repository root in PowerShell:

```powershell
$env:PYTHONPATH = 'services/api'
.\.venv\Scripts\python.exe -m refocus_api.hardware_qa prepare
$hardwareQaRun = (Get-Content .local/qa/hardware-current.json | ConvertFrom-Json).run_directory
```

Each prepare command creates a **fresh** run. It never reseeds an existing database or reuses an existing device credential. `hardware-current.json` is separate from the existing `workflow-current.json`. `REFOCUS_DATABASE_PATH` is deliberately ignored by these helpers: the database is fixed to the selected, marked run's `qa.sqlite3`. Setup reads logical fingerprints of existing demo/QA databases and verifies they remain unchanged. If it detects a concurrent change, inspect the saved before/after snapshots before proceeding.

Default port8002 avoids the earlier8000/8001 demo/workflow ports. If needed, choose another nonprivileged port with `prepare --port 8003`; the new run records it. Existing processes/listeners are never stopped or reconfigured.

Generated files:

| File | Purpose |
| --- | --- |
| `run.json` | Run/device identities, port, frozen specification digest and scope |
| `qa.sqlite3` | Isolated live hardware QA database |
| `credentials.private.json` | QA user credentials plus the fixture-only device credential |
| `hardware-device.private.json` | Real firmware's separate device ID/token |
| `model-identities.json` | Frozen model/preprocessing identities and uncertainty boundaries |
| `device-config.example.h` | Credential-free configuration shape |
| `templates/` | Heartbeat, unavailable-input button check, acknowledgement and log shapes |
| `hardware-acceptance.json` | Manual checklist, initially all `not_run` |
| `protected-before.json`, `protected-after.json` | Logical digests of preserved databases, with no record contents |

Templates contain placeholder identities/times and unavailable sensors with **null scores**. They are examples, not captured results. No hardware template is uploaded automatically. Use a unique identity for each actual boot, preserve each pending check's original boot/check IDs across delivery retries, and fill fields from actual firmware measurements; do not copy synthetic fixture scores/model names into hardware findings.

## Run the software transport rehearsal

```powershell
.\.venv\Scripts\python.exe -m refocus_api.hardware_qa software-check --run $hardwareQaRun
```

The helper takes a consistent SQLite backup into a fresh `software-check-<id>/qa.sqlite3` and runs the actual API in process with `TestClient`. It contacts no external server and sends **only** the fixture credential. It checks that the credential maps to the fixture device in the database; relabeling a hardware token in a file is rejected before rehearsal.

The11 groups cover credential/device scope; heartbeat freshness/recovery; button-result ingestion/retry/conflict; assigned reads/patient isolation; application restart/lost-response replay; remote polling/acknowledgement/correlation/idempotency; simulated-clock expiry/rejection/late recovery; unavailable input; independent speech-only/uncertain states; log upload/retry/conflict/assigned reads; and unchanged hardware device state.

The printed path points to `software-check-<id>/report.json`. It contains no tokens, passwords or authorization headers. The source run database is used only for backup, so neither the live hardware queue/history nor `hardware-acceptance.json` gains simulated test results. Every invocation creates another isolated rehearsal database/report.

**This is software transport evidence.** It does not test Wi-Fi loss, handset behavior, firmware persistent queues, sensors, on-board inference, model quality, memory, timing or actual hardware logs. Expiry/reconnect scenarios use a simulated clock and server restart. The physical acceptance checklist stays `not_run`.

## Start the isolated QA server when needed

In a terminal with the same `PYTHONPATH` and run variable:

```powershell
.\.venv\Scripts\python.exe -m refocus_api.hardware_qa serve --run $hardwareQaRun --host 0.0.0.0
```

The default without `--host` binds only to127.0.0.1. The LAN form allows the board/phone to reach the server on the run's recorded port. It uses the existing `apps/web/dist` if present; otherwise only the API/docs are served. It neither rebuilds nor changes the accepted UI. A binding failure means the selected address/port needs checking; the helper does not stop other processes.

Confirm `/health` from this computer and then from the board/phone network using the computer's **current reachable LAN address**. A healthy endpoint confirms reachability only; it does not prove a matching database/device assignment. Use the generated run's QA user credentials and confirm **QA Hardware Patient A**. Do not use earlier demo or workflow credentials. A phone's `127.0.0.1` points to the phone, and `0.0.0.0` is a bind address, not a client URL. Keep certificate verification enabled if using HTTPS. No firewall/Azure change is made by this helper.

## Export the private firmware configuration

After confirming the current reachable origin, use this command with that address (replace the placeholder):

```text
python -m refocus_api.hardware_qa config --run <run-directory> --server-url http://<server-LAN-IP>:8002
```

It writes `device-config.private.h` **inside the selected run**, containing the base origin, hardware device ID/bearer token, frozen model/preprocessing versions, policy version and both uncertainty boundaries. It does not contain Wi-Fi credentials or hardware pin assignments. Existing files are never overwritten; use `--name device-config-lan2.private.h` for a deliberate new endpoint configuration without rotating the token or changing records. A changed saved model specification is rejected.

Share this private configuration directly with the firmware teammate, separately from Git, public documents, logs and the model ZIP. The previously sent model bundle is immutable and is not rebuilt or modified. The fixture token is for software tooling only. Firmware must use the hardware token; summaries derive their `fixture|hardware` label from the provisioned credential. That label alone does not establish actual physical sensing.

## Manual acceptance when the board arrives

Record each item in `hardware-acceptance.json` as `passed`, `failed`, `blocked` or `not_run`, with actual evidence paths and notes. Do not infer a pass from the automated report.

1. Confirm exact board/controller/camera/mic/display, flash/RAM/PSRAM, pin/voltage mapping and build/runtime versions; decide which board runs each model.
2. Verify the received model ZIP hash, then return actual board fixture dumps to the [portable comparator](../ml/FIRMWARE_HANDOFF.md). Verify real camera decoding/resizing and16kHz PCM capture separately.
3. Record flash, tensor arenas, peak capture/DSP/network RAM, inference time and capture-to-feedback latency on the complete build.
4. Press the physical button: one device check, stable boot/check identity, separate person/speech findings, local feedback and one assigned API history record.
5. Request a remote check from QA patient A on Android. Firmware polls, persists identity, acknowledges acceptance, runs once and uploads the correlated completion. Confirm the assigned caregiver/clinician can read it; patient B cannot.
6. Retry a lost acknowledgement/result using the same identity/payload. Confirm stored/duplicate handling and no second inference/check. A conflicting payload must fail rather than create a replacement identity.
7. Disable the board's network after acceptance. Keep its pending result; restore connectivity and confirm original result delivery. Test late delivery after server timeout separately. Preserve the original accepted boot ID for a queued completion across restart; a new boot cannot claim another boot's accepted command.
8. Test actual unavailable sensors, uncertain outputs, silent visible person and off-camera speech. Scores for unprocessed input must be null, and modality findings remain independent.
9. Upload actual ordered operational logs, retry, test conflicts and confirm assigned stored reads while the board is disconnected. Do not upload credentials, identifying patient text or raw images/audio.

Use the unchanged [device contract](device-contract.md), [remote command rules](hardware-api-update.md) and [log contract](device-logs.md) as the API reference. Detailed model contracts and numerical fixtures are in the previously sent bundle. Manual Android/physical acceptance and broader application testing resume only when the owner and hardware are ready; no new APK is required for this setup.
