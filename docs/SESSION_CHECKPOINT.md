# Session checkpoint — 15 October 2026

This is the main handoff for resuming the project in the original project chat. The UI/UX implementation is accepted. The owner authorized updating documentation and committing/pushing the current source milestone to `origin/main` before ending this session. The commit containing this checkpoint records that milestone; use Git history for its final commit identity. No production deployment or scheduled continuation was requested.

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
- Current local APK: `.local/artifacts/refocus-demo.apk`, **version code 3**, **38,838,862 bytes**, SHA-256 `9a4d1c761d27907dd74d5a99802ace598ed53549a0077f1ccc316e6b122f9ef3`. A copy is in ignored `apps/web/dist/refocus-demo.apk`. The phone-facing download returned HTTP 200 with the matching length before owner acceptance.
- Owner confirmation accepts the specific version 3 UI fixes. Comprehensive cross-role/accessibility acceptance, physical-board inference/model quality and real firmware logs remain separate gates. Earlier handset evidence is preserved in [android-testing.md](android-testing.md) and [the 14 October archive](archive/SESSION_CHECKPOINT_2026-10-14.md).

Source, assets, contracts, scripts and documentation belong in Git. APKs, generated native sources, build outputs, SDK/JDK caches, credentials, recordings and SQLite/user data remain ignored. The APK can be rebuilt with `scripts/build_android.ps1`; it is a locally signed research demo, not a production-store release.

## Next session

1. Read this checkpoint and [UI_UX_SESSION_CHECKPOINT.md](UI_UX_SESSION_CHECKPOINT.md). Preserve the accepted design; continue integration rather than reopening layout selection.
2. Run a cross-role acceptance pass using the updated phone app: clinician registration/treatment/observations/appointment, patient care details/check/note/support, caregiver assigned access/acknowledgement, then confirm the acknowledgement and reconnect behavior on Android. Use isolated QA records for scripted mutations.
3. Keep broader accessibility/large-text, English/Tamil, relaunch/re-authentication and role/isolation coverage explicit. Owner acceptance of the UI refinements does not imply every scenario has been retested.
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
