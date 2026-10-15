# Current software demonstration

This exercises the applications while hardware development proceeds. Fixtures do not satisfy the final physical-device acceptance gate.

1. Start the API using [development.md](development.md), and emit one labelled fixture.
2. Run `pnpm dev:web` and open `http://127.0.0.1:5173`.
3. Sign in using the local clinician account. Only patient A should be assigned.
4. Open the assigned patient workspace from Patients. Confirm that the fixture's person and speech results remain independent (the latest result depends on the last emitted fixture/simulator scenario). Confirm the fixture label. Overview shows device check activity and three recent checks; full History, Observations/patient notes, Support and clinician Reports are patient-local pages.
5. Open check details. The device has an unsynchronized clock: capture time must be unavailable while server receipt time is present. Inspect model/preprocessing versions and measured timings.
6. Filter history to hardware: this fixture must disappear. Clear the filter to recover the record.
7. Switch the interface to Tamil. Check the overview, history and narrow layout.
8. Sign out and attempt a patient-account web sign-in. The web should direct the patient to Android without loading patient records. Use the native app with patient B to verify empty history/no assigned device and no residual patient A records.
9. Verify the caregiver account sees the assigned patient A record.
10. Continue with patient notes, caregiver acknowledgement, remote fixture checks and clinician export using [evaluation.md](evaluation.md).
11. Install the APK and repeat the patient flow when the Android handset is available, following [android-testing.md](android-testing.md).

The redesigned web includes persisted profile/preferences, patient registration, details/emergency contacts, treatment/medications, clinician observations and caregiver assignment. Review a change with its reason before confirming; previous versions remain readable. Calendar has Month/Week/Agenda views with patient names/times and clinician appointment editing. Notifications has source/state/search filters, selection, read/unread, importance and patient-context links; reading is separate from acknowledging support.

For mutation acceptance, use `scripts/run-care-ui-qa.ps1` with Playwright on `NODE_PATH`. It provisions a fresh isolated database/API and exercises saves, delivery retries, conflicts, draft recovery, registration, profile identity, appointments, inbox actions, caregiver access and narrow Tamil rendering. `scripts/verify-web-ui.cjs` covers live read-only and intercepted-fixture scenarios. See [UI_UX_SESSION_CHECKPOINT.md](UI_UX_SESSION_CHECKPOINT.md) for current implementation and remaining handset/firmware gates. Optional device logs are described in [device-logs.md](device-logs.md); an empty Logs page is expected until firmware uploads a batch.

A one-time fixture heartbeat becomes overdue after thirty seconds. To observe a recent heartbeat, emit the fixture again and refresh immediately. The identical completion is deduplicated, so history must still contain one copy of that check.

Application changes do not require changes to the frozen physical-button heartbeat/completion contract. Hardware integration replaces fixture provisioning with a separately provisioned hardware device credential; the same clients then display `hardware` provenance.
