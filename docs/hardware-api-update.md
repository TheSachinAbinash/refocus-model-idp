# Hardware integration update: remote checks

The existing v1 heartbeat/completion shapes are unchanged. Remote polling and acknowledgement are now implemented alongside patient notes/support and clinician reports. Share this update with the hardware teammate before firmware integration.

## Poll and acknowledge

Authenticate using the separately provisioned device bearer credential. Poll `GET /api/v1/device/commands/next` while able to accept work. `204` means no queued command; `200` carries:

```json
{
  "schema_version": 1,
  "command_id": "cmd-example",
  "type": "check",
  "modalities": ["vision", "audio"],
  "expires_in_ms": 30000
}
```

The actual remaining duration decreases on repeated delivery. New requests expire if not accepted within 30 seconds. Use a relative timer; no synchronized wall clock is needed. Polling alone does not accept a command. Only the credential's device can retrieve its work.

Before executing, persist the command identity and intended boot, then send `POST /api/v1/device/commands/{command_id}/ack`:

```json
{
  "schema_version": 1,
  "boot_id": "your-current-boot-id",
  "status": "accepted",
  "reason_code": null
}
```

The response is the server's command record. Execute only after its `status` confirms `accepted`. If the acknowledgement response is lost, retry with the same command/boot/state. Repeated accepted acknowledgements are idempotent. A completion that already exists returns `completed` on an accepted acknowledgement retry; do not execute again. A different boot cannot claim an already accepted command.

Reject a queued command with `status=rejected` and a non-null reason such as `busy` or `unsupported_command`. If execution cannot finish after acceptance, use `status=failed` with a reason such as `capture_timeout`. Capture/model failures that can be represented in a normal completion should still upload the independent modality results (`unable_to_assess` as appropriate).

## Complete and retry

Upload the existing completion body to `POST /api/v1/device/checks`, using `origin=app`, the issued `command_id`, and the boot that accepted it. The server verifies the correlation and atomically stores the check and completes the command. Physical checks still use `origin=button` and null command ID.

- Identical result retry: `200` duplicate with the original record; first result: `201` stored.
- Changed contents under the same device/boot/check identity: `409`.
- Unissued, unaccepted, rejected or differently owned command: `409`/`404` as appropriate.
- Only one active remote command per device can be queued/accepted; physical-button busy handling still belongs to firmware.
- The server marks an accepted request failed if no result arrives within 120 seconds. This is a server receipt timeout, not a measured capture-time limit.
- A delayed result from that accepted boot is still stored after a server completion timeout, with `late_completion=true`; the command becomes completed. This preserves real queued findings after reconnection. Expired-before-acceptance/rejected/device-failed commands cannot be completed this way.

Keep a processed-command cache and pending uploads across restarts where hardware permits. Once the device accepted and started a check, do not execute it again because a poll or acknowledgement was repeated. Retain the same result payload/IDs until the server confirms stored/duplicate. Never regenerate IDs to evade a conflict.

## Contract and fixture tools

An optional system-log upload/read extension is now available independently of check/heartbeat payloads. See [device-logs.md](device-logs.md) and `packages/contracts/device-logs.v1.schema.json` for batch identities, bounded retries, retention and the firmware handoff checklist. API/client support is implemented; hardware adoption is unverified.

- `packages/contracts/remote-command.v1.schema.json`
- `packages/contracts/command-ack.v1.schema.json`
- Updated `packages/contracts/openapi.json`
- Physical heartbeat/completion schemas remain unchanged.

The software-only simulator is `python -m refocus_api.simulate_device --watch`, with `PYTHONPATH=services/api`. It accepts the fixture credential only and labels every synthetic result as fixture data. Scenarios are `baseline`, `speech_only`, `unavailable_audio` and `uncertain`. This validates application transport/state, not model quality, electrical behavior or actual Arduino execution.
