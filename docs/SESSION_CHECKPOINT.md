# Session checkpoint — 15 October 2026

This is the main handoff for resuming the project in the original project chat. The UI/UX implementation is accepted. The owner authorized updating documentation and committing/pushing the current source milestone to `origin/main` before ending this session. The commit containing this checkpoint records that milestone; use Git history for its final commit identity. No production deployment or scheduled continuation was requested.

## ML preparation follow-up — application testing paused

At the owner's request, **635cc00 was pushed to origin/main**, then application testing was paused. The owner will upload/run the Colab notebooks personally. The owner subsequently requested committing and pushing both ML notebooks, preparation source, safeguards and handoff documentation. The commit containing this ML follow-up records that checkpoint; use Git history for its final identity and inspect the checkout before continuing.

Start with [ml/README.md](../ml/README.md) and [ml/VALIDATION.md](../ml/VALIDATION.md). The self-contained person-presence notebook includes bounded COCO2017 annotation-derived data, grouped image-ID splits/deduplication, MobileNetV1 alpha 0.25/96px RGB training, INT8 export, metadata and train-only numerical inputs. Defaults: 6,000/1,000/1,000 train/validation/test; test evaluation stays off pending validation review. Eight safeguard tests passed. Real annotation checksum and 32-image preparation passed separately; synthetic training/conversion/inference/ZIP packaging passed. **No real-data model-quality or physical-board result exists yet.** Colab itself has not been executed. Raw data, local ML environment and synthetic artifacts are ignored.

The independent [speech Colab notebook](../ml/notebooks/02_speech_presence_colab.ipynb) is also implemented and defaults to a cheap **synthetic smoke**; set `SYNTHETIC_SMOKE=False` for real Speech Commands/OpenSLR65/ESC-50 training. Tamil speaker IDs were verified against the original paper and official indices (4,291 utterances/50 groups). The real local English speaker audit passed; two ESC source groups cross validation/test folds, so their five clips are quarantined rather than reassigned. Default real speech counts are 1,000 English+1,000 Tamil+2,000 negatives train,200+200+400 each validation/test before filtering. Crop labels are weak and source/language confounds remain.

**End-of-day handoff:** 18 ML safeguards and the synthetic speech DSP/training/INT8/inference/ZIP path passed. Four real source WAVs passed preprocessing only; no real-language model was trained/evaluated. Full corpus download/preparation and actual Colab execution remain to run. Speech exports include classifier C/TFLite data, a 49×40 log-mel contract, binary/C Hann/mel coefficients, normalization and train-only PCM→feature→INT8/output fixtures. Both notebooks and this checkpoint belong to the owner-requested ML source commit after **635cc00**. Raw datasets, generated models/evidence, credentials and local environments remain ignored. The owner asked to stop for today after the commit/push; no scheduled continuation or cloud training was started.

The exact existing ESP32-CAM/controller/mic profile remains deferred by the owner. Do not assume hardware capacity, an ESP32-S3 or raw-audio capture. Firmware/model integration, camera/DSP parity, actual memory/timings and real-device log uploads remain outstanding. Keep fixture/software, dataset-model and physical-board evidence separate.

## Patient appointments follow-up — version 4

The owner authorized implementing patient appointments. Validation checkpoint `98582b6` was pushed to `origin/main` first. Appointment implementation and handset acceptance were committed as **635cc00**, subsequently pushed to `origin/main` at the owner's request. See [patient-appointments.md](patient-appointments.md).

Android now includes Profile → Care team & care records → Appointments, with upcoming/recent periods, status, clinician, session details, English/Tamil labels and local times. The patient-scoped list API enforces own-patient reads; staff calendar access and all write permissions remain unchanged. Refresh replaces old results after rescheduling/cancellation. Accepted version 3 styling, icon, keyboard behavior, cream dock and heatmap are preserved. Clinician-observation visibility remains undecided.

Verification: **66 API tests passed**, followed by a passing targeted old-slot exclusion assertion; **31 shared tests passed / 1 existing opt-in live-test skip**; shared/web/mobile TypeScript and formatting checks passed. Native version 4 assembly and APK inspection passed. On Galaxy S23 Ultra / Android 16, the owner confirmed installation, both appointment periods, time/status/clinician/details, rescheduling without an old-slot duplicate, cancellation, Tamil readability, both Back actions, offline/reconnect and patient B isolation, then returned to QA patient A. The APK is **38,845,510 bytes**, SHA-256 `65d2518481ac50bfc815c5e5e126df5155a18b4b2ee784770b23f1855847a98f`, served at `http://192.168.1.15:8001/refocus-v4.apk` with matching bytes verified. Version 3/4 signing certificates match. The accepted v3 APK is preserved at `.local/artifacts/refocus-demo-v3.apk`.

The isolated QA API was restarted on **8001** with the new route and the same QA database. Added synthetic `QA Android appointment` (16 October, 10:00 Asia/Kolkata) and completed `QA recent appointment` (14 October) for phone testing. The existing demo table digests still match their pre-validation snapshot. Do not reseed either database.

## Cross-role validation follow-up — 15 October

The accepted milestone was inspected at `f14d614` on `main`, initially clean and matching the local `origin/main` reference. This follow-up preserves all accepted web/Android version 3 decisions and changes no application source/assets/APK. Its QA provisioning script, lifecycle test and evidence documentation are recorded in the commit containing this follow-up. The owner requested this checkpoint commit before the next task; checkpoint `98582b6` was subsequently pushed before version 4 implementation.

See [cross-role-acceptance.md](cross-role-acceptance.md) for the evidence matrix and remaining gates. The baseline API suite passed 63 tests; the new isolated registered-patient lifecycle test passed separately. Clinician web care/contact updates reached Android; the owner confirmed v2 plan refresh, notes/support, caregiver acknowledgement, reconnect and app relaunch. The caregiver read the phone note, clinician observation and appointment. A phone-requested fixture check completed and correlated with check #1, retaining fixture provenance and independent person/speech results. The owner also confirmed incorrect-password rejection, staff-account rejection and patient B isolation, then signed back into QA patient A.

**Functional gap:** Android has no patient appointment discovery/view or clinician-observation view. The API has assigned single-record reads but its appointment list is staff-only. Do not claim complete patient appointment delivery. Plan the patient appointment capability next; decide patient-facing observation scope separately. Accepted UI styling remains fixed.

All live acceptance mutations use ignored `.local/qa/workflow-ef0f687dc331/qa.sqlite3` on **8001** with separate QA credentials. The owner’s phone uses `http://192.168.1.15:8001`; the current run pointer is `.local/qa/workflow-current.json`. The QA API remains available; its fixture simulator was stopped after the completed check. Existing demo table digests matched their pre-test snapshot. No port-8000 demo server was started in this follow-up.

Physical firmware/model integration and real device-log uploads remain outstanding. Fixture results provide no hardware or model-quality evidence. Broader accessibility, localization and native expired-session testing remain separate gates.

## Current state

- Repository: `TheSachinAbinash/refocus-model-idp`, branch `main`. The remote was synchronized with local HEAD (`88cef60`) before this milestone was staged. The snapshot includes the supporting care/command/deployment work retained from the prior session as well as the approved UI implementation.
- Public spelling is **re:Focus**. Web is clinician/caregiver only; the patient uses native Android. The original WebUI Reframe mark remains unchanged. The softer native launcher icon was rendered for review and explicitly approved before bundling.
- **Web:** Quiet Care shell, responsive language-stable pastel login, assigned patients and patient-local history/treatment/observations/reports/support/details/appointments. Global Calendar has Month/Week/Agenda views; Notifications has source/state/search filters, bulk selection, per-user read/unread/importance and patient-context links. Profile and Sign out remain at the bottom of the sidebar.
- **Care/API:** patient registration, details/emergency contacts, treatment/medications, clinician observations, personal profile/preferences, existing-caregiver assignment, appointment overlap checks and version history. Reviews require change reasons; stale edits retain drafts for explicit review; uncertain delivery retries keep their original request identity. Server-side role/assignment checks remain authoritative.
- **Android:** Form Sheet login and Guided Home ring, notes/support with two equal-width request pills, three recent checks/full history, grouped Profile and Logs. Version 3 includes keyboard avoidance plus focused-input scrolling, a consistently opaque cream floating dock, one calendar month per heatmap with blank zero-count cells, and the approved softer green/sage/cream icon. The owner confirmed: **“Perfect. Everything works as expected.”** The WebUI was also explicitly accepted.
- **Device workflows:** fixture-only simulator, heartbeat/check ingestion, persistent remote-command lifecycle, notes/support, caregiver acknowledgement, clinician summaries/CSV and static web/API hosting are implemented. Fixtures stay labelled and person/speech results remain independent.
- **Logs:** optional authenticated log-batch upload, assigned stored reads, provenance and seven-day/1,000-entry retention are implemented. Firmware adoption and real-device log upload remain unverified; see [device-logs.md](device-logs.md). Existing heartbeat/check shapes were not changed for logs.

## Verification and accepted APK

- API suite: **63 passed**, with one upstream Starlette/httpx deprecation warning.
- Shared suite: **26 passed / 1 existing opt-in live-test skip**. The earlier 14 October live-client run is historical evidence, not a new run.
- Shared/web/mobile TypeScript checks and production web build passed. Browser checks passed for existing history/report/role workflows and isolated care mutations, lost-response retry, conflicts, drafts, registration, scheduling, inbox and caregiver access changes. The approved login passed 11-screen English/Tamil geometry checks.
- Mobile refinement checks passed 36 month layouts, leap years/year navigation, month-only query bounds and keyboard scroll geometry. Version 3 native release assembly, archive, manifest, ARM64/ARMv7 libraries, bundled code/assets and signature v2 checks passed.
- Accepted version 3 baseline, now archived at `.local/artifacts/refocus-demo-v3.apk`: **38,838,862 bytes**, SHA-256 `9a4d1c761d27907dd74d5a99802ace598ed53549a0077f1ccc316e6b122f9ef3`. Current `.local/artifacts/refocus-demo.apk` and web download copies contain version 4; see the latest follow-up above.
- Owner confirmation accepts the specific version 3 UI fixes. Comprehensive cross-role/accessibility acceptance, physical-board inference/model quality and real firmware logs remain separate gates. Earlier handset evidence is preserved in [android-testing.md](android-testing.md) and [the 14 October archive](archive/SESSION_CHECKPOINT_2026-10-14.md).

Source, assets, contracts, scripts and documentation belong in Git. APKs, generated native sources, build outputs, SDK/JDK caches, credentials, recordings and SQLite/user data remain ignored. The APK can be rebuilt with `scripts/build_android.ps1`; it is a locally signed research demo, not a production-store release.

## Next session

1. Read this checkpoint and [UI_UX_SESSION_CHECKPOINT.md](UI_UX_SESSION_CHECKPOINT.md). Preserve the accepted design; continue integration rather than reopening layout selection.
2. Application testing is paused. Read [the ML guide](../ml/README.md) and [verification record](../ml/VALIDATION.md). Both person/speech notebooks are ready for owner-run Colab smoke/baselines. Review their validation evidence, retain the locked-test policy and reserve time for physical integration. No ML process should be treated as a trained real-data candidate from this preparation session.
3. When the owner resumes application testing, read [patient-appointments.md](patient-appointments.md) and [cross-role-acceptance.md](cross-role-acceptance.md). Broader accessibility/large-text, localization and native session expiry remain separate gates. Use isolated QA records for scripted mutations; preserve existing demo data.
4. Integrate actual firmware checks/commands and optional logs when hardware is available. Do not present fixture results as physical-board or model evidence.
5. Docker image build/run and Azure deployment remain unverified/not performed. Revisit them after integration acceptance if needed.

## Resume locally

Check existing server processes before starting another. The last phone test used `192.168.1.15:8000`; Wi-Fi addresses can change. Windows had both loopback and all-interface port-8000 listeners, so localhost and the LAN address did not necessarily serve the same static routes. The phone-facing APK URL was verified separately. No firewall change was made in this UI session.

From the repository root, start the API/static build when needed:

```powershell
$env:PYTHONPATH = 'services/api'
$env:REFOCUS_WEB_DIRECTORY = 'apps/web/dist'
.\.venv\Scripts\python.exe -m uvicorn refocus_api.main:create_app --factory --host 0.0.0.0 --port 8000 --workers 1
```

For browser-only use, bind to `127.0.0.1`. Vite development remains `pnpm dev:web` at port 5173. A web build removes the ignored APK download copy; copy it back from `.local/artifacts` if manual phone download is needed.

Use the existing ignored `.local/demo-credentials.json` and `.local/refocus.sqlite3`. Do not reseed/reset them or print credentials. For reproducible browser mutation checks, `scripts/run-care-ui-qa.ps1` provisions its own isolated database/API on port 8001 and expects Vite on 5173 plus Playwright on `NODE_PATH`. APK build/handset instructions are in [android-testing.md](android-testing.md); API/client setup is in [development.md](development.md) and [client-development.md](client-development.md).

No message was sent to another chat. Returning to the original project chat is recommended; ask it to read this file so it receives the shared project state without assuming it has this conversation's history.
