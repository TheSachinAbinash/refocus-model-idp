# Stored external-device logs

This is an optional extension for development/troubleshooting, independent of the unchanged heartbeat/check contracts. The API and native Profile > Logs reader are implemented; real firmware upload has not yet been demonstrated.

Send `POST /api/v1/device/logs` with the same device-only bearer credential used for its heartbeat. The credential's device must match `device_id`. The generated schema is `packages/contracts/device-logs.v1.schema.json`.

```json
{
  "schema_version": 1,
  "device_id": "refocus-001",
  "boot_id": "boot-unique-id",
  "batch_id": "batch-unique-id",
  "firmware_version": "firmware-version",
  "entries": [{ "uptime_ms": 250, "level": "info", "message": "Device initialized" }]
}
```

Each batch contains 1–100 entries ordered by uptime within that boot. Levels are `debug`, `info`, `warning`, `error`; messages are nonblank and at most 1,000 characters. Uptime is elapsed milliseconds, not a synchronized timestamp. Server receipt time is recorded separately.

First upload returns 201 `stored`; an identical retry of `(device_id, boot_id, batch_id)` returns 200 `duplicate`. Changed content under that identity returns 409. Retain the original payload and identity for delivery retries. Deduplication is bounded by retention: seven days and at most 1,000 retained batch identities per device. A retry after its identity expires may be accepted again.

At most the newest 1,000 log entries per device are retained, with seven-day expiry by receipt time. Expiry runs during upload/read, rather than a scheduled purge. Stored reads do not require a fresh device heartbeat:

`GET /api/v1/patients/{patient_id}/devices/{device_id}/logs?limit=40&before_id=…`

Patient, assigned clinician and assigned caregiver can read the matching device's logs. Responses include fixture/hardware provenance, last synchronization time, boot/firmware context and a pagination cursor. The native screen retains an already loaded copy in memory during service failures; a cold offline launch cannot fetch previously unloaded logs.

Firmware must omit credentials, tokens, patient-identifying text and raw audio/images. The server rejects several common credential patterns, which is not comprehensive redaction. Prefer short operational messages such as initialization, sensor availability and retry status. Never send the device credential inside a log entry. Logs do not affect clinical findings, emergency alerts or remote-command completion.

Firmware handoff acceptance: upload a real boot's ordered batch; retry identically; verify conflict on changed content; confirm assigned native reads while the device is disconnected; check provenance, pagination and retention. Do not label fixtures as hardware logs.
