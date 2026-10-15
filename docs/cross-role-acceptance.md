# Cross-role acceptance — 15 October 2026

Baseline inspected: `main` at `f14d6149fdf6ffbb6f818084723e59c5df2ca961`, initially clean and matching the local `origin/main` reference. The accepted web UI and Android version 3 were used without application changes. The approved icon, keyboard behavior, cream navigation dock and monthly heatmap remain intact.

## Isolation and evidence

All browser/phone mutations use a fresh SQLite database in ignored `.local/qa/workflow-ef0f687dc331`, served on port **8001**. The phone uses `http://192.168.1.15:8001`; credentials are in that run's ignored `credentials.json`. These are separate from the existing demo accounts. `.local/qa/workflow-current.json` records paths without credentials. Network addresses can change.

`scripts/prepare-workflow-qa.py` creates a fresh run and records a read-only row-count/digest snapshot of every existing demo table. A subsequent comparison with `.local/refocus.sqlite3` matched all tables. No demo reset/reseed was performed. Tests use the existing per-test temporary database fixture, independently of both the demo and phone QA databases.

Phone evidence is owner-reported on the **Galaxy S23 Ultra, Android 16**, using the previously accepted version 3 APK. Browser evidence is direct interaction with the built web UI. Automated API evidence does not substitute for a phone screen or a physical board.

## Results

| Workflow | Automated API | Web / Android evidence |
| --- | --- | --- |
| Clinician registers patient, assigns caregiver | Passed in a fresh temporary database | Phone uses separately seeded QA patient A; registration UI not repeated this pass |
| Clinician treatment and recorded medications | Patient/caregiver reads; forbidden writes; v1/v2, stale conflict and retry passed | Clinician saved v1 in web; owner confirmed plan and placeholder medication on Android; clinician saved v2 and owner confirmed refresh |
| Patient identity and emergency contacts | Caregiver contact update allowed; identity edits denied; patient writes denied | Clinician saved synthetic emergency contact; owner confirmed it on Android |
| Clinician observations and patient notes | Assigned reads and isolation passed | Clinician observation saved in web; caregiver sees it alongside `QA-v3 phone note`, explicitly labelled self-reported |
| Appointments | Clinician create; assigned single-record reads; staff list; non-clinician writes denied | Clinician created `QA workflow review`; caregiver calendar displays it without create controls. Android has no appointment view (gap below) |
| Patient support → caregiver acknowledgement | Duplicate submission retry, acknowledgement permissions/idempotency and notification-read distinction passed | Owner saved `QA-v3 phone support` as Special request; caregiver acknowledged it in web; owner confirmed acknowledgement on Android |
| Reconnect | Restart persistence and revoked-access enforcement passed | Owner disabled connectivity, observed a connection error, restored Wi-Fi/refreshed and confirmed intact saved entries |
| Role/assignment boundaries | Unassigned patient and device credentials denied; caregiver revocation blocks reads, writes, old retries and inbox access | Caregiver web exposes assigned records and omits clinician observation/appointment editing. Owner confirmed incorrect-password rejection, staff-account rejection, patient B isolation, then signed back into A |
| Fixture command/history | Existing command/ingestion tests passed | Owner confirmed completed command, Fixture label and independent expected results; caregiver history shows the same command and check #1 |
| Relaunch/re-authentication | Logout revocation and persisted records passed | Owner closed/reopened version 3 and confirmed v2 plan, note and acknowledged support remained available |

The baseline API suite passed **63 tests**. The added `tests/integration/test_cross_role_acceptance.py` passed separately (**1 test**), covering the full registered-patient lifecycle, record versions, scheduling, notes/support, permissions, revocation and restart persistence. One upstream Starlette/httpx deprecation warning remains. The first sandbox run could not create its Windows temporary directory; reruns with unique writable basetemp directories passed. That setup failure is not a product failure.

The staff appointment was saved for the time actually shown in its review: **15 October, 22:00–22:30 Asia/Calcutta**. Automated datetime fill attempts did not change those fields in this browser session, so this pass does not establish manual date/time editing or rescheduling acceptance. Earlier scheduling tests remain historical evidence.

Local browser proof: `.local/previews/workflow-acceptance/caregiver-ack.png` and `caregiver-fixture-history.png` in the same directory. Screenshots and synthetic runtime records remain ignored. Temporary QA browser tabs were closed after verification; the QA API remains available for the phone.

## Functional gaps and remaining gates

These findings apply to accepted version 3. The subsequent version 4 appointment implementation and its separate validation are recorded in [patient-appointments.md](patient-appointments.md).

- **Patient appointment discovery is missing:** version 3 has no appointment list/screen. The API permits a patient to read an assigned appointment by known record ID, but `/api/v1/appointments` is staff-only. Clinician-to-patient appointment delivery cannot be accepted end to end until patient discovery and a patient-facing view are implemented.
- **Android has no clinician-observation view.** Those records are visible to assigned staff in the web UI; the API permits patient reads. Decide whether patients should see them before adding a screen. Treatment/care-team/contact visibility already works.
- Full large-text/TalkBack, detailed English/Tamil content, expired-session native behavior and all calendar editing scenarios are not established by this pass. Preserve earlier targeted UI acceptance as its own evidence.

## Fixture versus hardware

The QA simulator used only `fixture-001` credentials and the `speech_only` scenario. The owner confirmed command completion and a labelled fixture with person `not_detected` and speech `detected`. Caregiver web history showed command `cmd-70dfe6a1d86b4cf382249d54a90c3a88`, completed and correlated with check **#1**. The simulator was stopped after the check. It performs no inference; these results prove transport/correlation/rendering only.

**Outstanding:** firmware integration, actual external-board checks/commands, model quality/latency and real device-log uploads. None are validated by these API, browser or phone results. Docker/Azure deployment remains a separate gate.

## Repeat safely

1. Inspect checkout and existing listeners. Do not overwrite an active port-8001 QA session.
2. From the repository root, set `PYTHONPATH=services/api` and run `.venv/Scripts/python.exe scripts/prepare-workflow-qa.py` for a new isolated run. This updates the ignored current-run pointer; existing run folders are retained.
3. Set `REFOCUS_DATABASE_PATH` to the pointer's `database` value and `REFOCUS_WEB_DIRECTORY=apps/web/dist`. Start `refocus_api.main:create_app --factory --host 0.0.0.0 --port 8001 --workers 1` with the repository Python interpreter for LAN phone access.
4. Read QA credentials locally without printing them; use QA staff in web and QA patient in Android. Keep synthetic text and change reasons explicit.
5. Use the integration suite for automated mutations. Compare demo snapshots read-only after testing. Do not upload credentials, SQLite files or APKs to Git.

No application code, accepted UI assets or APK was changed during this acceptance pass. Validation additions are recorded in the commit containing this report, at the owner's request before the next task. Checkpoint `98582b6` was subsequently pushed before version 4 appointment implementation.
