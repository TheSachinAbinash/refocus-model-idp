# Device contract v1

The first backend milestone implements physical-check ingestion from the hardware handoff.

## Contract artifacts

- [Completion schema](../packages/contracts/device-check.v1.schema.json)
- [Heartbeat schema](../packages/contracts/heartbeat.v1.schema.json)
- [OpenAPI document](../packages/contracts/openapi.json)
- [Completion fixture](../packages/contracts/fixtures/check.v1.json)
- [Heartbeat fixture](../packages/contracts/fixtures/heartbeat.v1.json)

Pydantic models in `services/api/refocus_api/models.py` are the canonical validation source. Run `python -m refocus_api.export_contracts` with `PYTHONPATH=services/api` to regenerate artifacts. JSON Schema defines field shapes; the service additionally validates cross-field rules.

## Implemented device endpoints

| Endpoint                        | Result                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------ |
| `POST /api/v1/device/heartbeat` | `200` for a valid authenticated heartbeat                                                  |
| `POST /api/v1/device/checks`    | `201` stored; `200` identical retry; `409` conflicting contents under an existing identity |

Use `Authorization: Bearer <device-token>` and `Content-Type: application/json`. The body identity must match the device credential. Invalid credentials return `401`, identity mismatch `403`, and invalid data `422`.

Remote polling and acknowledgement are implemented. See [the hardware integration update](hardware-api-update.md) for exact acceptance, expiry, completion correlation and retry rules. Physical-button integration continues independently.

## Completion rules

Person and speech observations remain independent. Each modality includes capture status, observation, score, quality flags, versions, capture-window uptime, inference time and error code.

- `schema_version` is integer `1`.
- Successful input/model processing uses `capture_status=ok` with `detected|not_detected|uncertain`. Score, versions, paired window endpoints and inference timing are required; the error code is null.
- `unavailable|failed|unusable` capture uses `unable_to_assess`, null score/inference time, and an error/quality reason.
- An omitted modality uses `not_requested` for capture and observation, with null model outputs.
- Paired capture endpoints are ordered and fall within the overall check interval.
- Uptime and latency values are nonnegative integer milliseconds. Total latency equals completed uptime minus started uptime and includes capture-to-local-feedback time.
- Physical origin uses `button` and null command ID. App origin requires an issued command accepted by the same device and boot.
- An unsynchronized device sends null UTC capture time. A synchronized time requires an explicit timezone and is normalized to UTC.
- Unknown fields, including raw media, are rejected. An unavailable score is null rather than zero.

## Identity, provenance and history

The server assigns devices to patients at provisioning. Uploads and UI clients cannot choose that assignment. It deduplicates `(device_id, boot_id, check_id)` under a SQLite uniqueness constraint. Identical retries retain the original record and receipt time; JSON key order is immaterial. Conflicting retries preserve the original record.

Read responses wrap the original completion in `record_id`, `patient_id`, `received_at`, `data_source` and `check` fields. `data_source=fixture|hardware` comes from the provisioned credential rather than the upload. That label describes credential provisioning, not independent verification of physical sensing. Fixture events are unsuitable for the final hardware demonstration.

Server receipt and device capture times are separate. History is ordered by ingestion record ID and paginated with `before_id`; delayed offline batches do not imply capture chronology.

## Heartbeats

Heartbeats report firmware/boot identity, uptime, busy state, sensor availability, queued results and dropped results. Start with a 10-second interval. Application status is `never_seen`, `online` for a heartbeat received within 30 seconds, then `stale`. A queued completion upload does not refresh heartbeat freshness.

Retry transient network failures with bounded backoff. Remove a queued result after stored/duplicate acknowledgement. Correct rejected credentials or invalid/conflicting contents rather than changing identifiers to hide errors.

## Isolated integration workspace

The [hardware integration QA helper](HARDWARE_INTEGRATION_QA.md) provisions a separate database, assigned test accounts and distinct fixture/hardware credentials. Its software rehearsal uses fixture credentials in a disposable database copy, preserving the actual board QA history. Existing request/response contracts remain unchanged.
