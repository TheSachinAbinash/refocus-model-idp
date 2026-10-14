# Current software demonstration

This exercises the applications while hardware development proceeds. Fixtures do not satisfy the final physical-device acceptance gate.

1. Start the API using [development.md](development.md), and emit one labelled fixture.
2. Run `pnpm dev:web` and open `http://127.0.0.1:5173`.
3. Sign in using the local clinician account. Only patient A should be assigned.
4. Confirm that the latest fixture reports person detected and speech not detected independently. Confirm the fixture label.
5. Open check details. The device has an unsynchronized clock: capture time must be unavailable while server receipt time is present. Inspect model/preprocessing versions and measured timings.
6. Filter history to hardware: this fixture must disappear. Clear the filter to recover the record.
7. Switch the interface to Tamil. Check the overview, history and narrow layout.
8. Sign out and sign in with patient B. Verify an empty history and no assigned device; patient A's data must not remain visible.
9. Verify the caregiver account sees the assigned patient A record.
10. Run the native patient app on Android when a handset/emulator is available. Sign in with patient A and verify the same result/history and language change.

A one-time fixture heartbeat becomes overdue after thirty seconds. To observe a recent heartbeat, emit the fixture again and refresh immediately. The identical completion is deduplicated, so history must still contain one copy of that check.

Application changes do not require changes to the frozen physical-button heartbeat/completion contract. Hardware integration replaces fixture provisioning with a separately provisioned hardware device credential; the same clients then display `hardware` provenance.
