# Patient appointments

Android version code 4 adds **Profile → Care team & care records → Appointments**, using the accepted version 3 visual system. The screen is read-only; clinicians continue creating and reviewing changes in the existing web calendar. The icon, keyboard fix, cream dock and monthly device-history heatmap are retained.

## Patient experience

- **Upcoming:** appointments intersecting the next 365 days, including ongoing and cancelled sessions, earliest first.
- **Recent 90 days:** appointments that ended within the last 90 days, newest first.
- Each appointment shows its title, current status, start/end date and time, clinician and any session details. Times use the phone's timezone, which is explicitly displayed. Labels and dates support English and Tamil; clinician-authored text is shown as entered.
- Refresh replaces the selected period with all current pages. A rescheduled appointment no longer occupies its former slot; cancellations remain visible with their saved status when within the selected period. There are loading, empty, connection-error and stale-data states. Access denial clears cached results; session expiry returns to sign-in.
- Back returns to Care team; Back again returns to Profile. Switching periods starts a fresh resource scope. Records are held in memory and cleared on sign-out; no persistent patient cache was added.

## API and shared client

`GET /api/v1/patients/{patient_id}/appointments?from_utc=...&to_utc=...`

The caller must be the authenticated patient identified by the path. Another patient's ID returns 404; staff use the existing staff calendar and receive 403 on this patient-only endpoint. Missing/user-invalid or device credentials return 401. This route grants no appointment-writing permissions and does not expand `/api/v1/appointments` access.

Both bounds must contain timezone offsets, increase in time and span at most 367 days. The overlap window is half-open: `start_at < to_utc` and `end_at > from_utc`. Optional `limit` is 1–200 (default 100); `after_id` is a nonnegative keyset cursor. Responses reuse the appointment page contract: `items` and nullable `next_after_id`. Only the latest version of each appointment is returned, with all statuses included.

`ApiClient.patientAppointments` performs encoded, authenticated, schema-validated reads. `loadPatientAppointments` loads all pages, rejects nonadvancing cursors and cross-patient records, deduplicates versions and sorts by appointment time. A failed later page rejects the whole load so the UI cannot present a partial download as complete.

## Verification — 15 October 2026

- API suite: **66 passed**, one existing upstream Starlette/httpx deprecation warning. New checks cover patient isolation, staff/device rejection, latest versions, rescheduling/cancellation, pagination, range validation and timezone offsets. An additional targeted rerun passed after adding the old-slot exclusion assertion.
- Shared suite: **31 passed / 1 existing opt-in live-test skip**, covering path/auth/schema, pagination, refresh replacement, partial failures, patient scope, bounded periods and English/Tamil date formatting across local midnight.
- Shared/web/mobile TypeScript checks passed.
- Native version 4 assembly and APK inspection passed; its signing certificate matches version 3 and the phone-facing QA download matches the verified bytes. The owner confirmed in-place installation, navigation, scheduled appointment time/clinician/details and the completed recent appointment on Galaxy S23 Ultra / Android 16. The owner also confirmed rescheduling without an old-slot duplicate, cancellation, Tamil readability, both Back actions, offline stale-data messaging/recovery and patient B isolation. See [android-testing.md](android-testing.md); full accessibility and native session-expiry acceptance remain separate.

The isolated QA API is on port 8001, using the existing ignored `.local/qa/workflow-ef0f687dc331` run. Added records: `QA Android appointment` (16 October 2026, 10:00–10:30 Asia/Kolkata) and `QA recent appointment` (14 October, completed). All text is synthetic. Original demo records remain separate.

The owner also saw the earlier `QA workflow review` (15 October, 22:00–22:30) in Upcoming while that session was still ongoing. This is expected overlap-window behavior, not a duplicate or a new mutation. After its end it belongs in Recent on refresh; the record is preserved.

The clinician API then rescheduled `QA Android appointment` to **16 October, 11:00–11:30** with revised details (version 2). The owner confirmed the updated details/time appeared once on Refresh and the old 10:00 slot disappeared. The same isolated record was subsequently cancelled (version 3); the owner confirmed Cancelled at the revised time after Refresh. No existing QA or demo appointment was deleted.

Handset acceptance passed for those appointment scenarios. Reschedule/cancel mutations used the clinician API on isolated QA records; the existing web calendar was not modified, and manual calendar date editing was not revalidated in this pass. The owner returned to QA patient A after testing patient B. Existing demo table fingerprints remained unchanged.

Clinician observations remain staff-facing in the UI pending a patient-visibility decision. This work adds no hardware/model or firmware-log evidence.
