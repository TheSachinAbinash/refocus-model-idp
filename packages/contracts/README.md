# ReFocus API contracts

Canonical device models: `services/api/refocus_api/models.py`. This package contains generated JSON Schema/OpenAPI artifacts and explicitly identified fixture-device examples.

Regenerate from the repository root with `PYTHONPATH=services/api` and `python -m refocus_api.export_contracts`. Commit regenerated artifacts with model changes. An integration test detects completion-schema drift.

The server also enforces the cross-field rules described in `docs/device-contract.md`. Typed web/Android response validation lives in `packages/shared`; the backend remains authoritative. Remote-command and acknowledgement schemas accompany the unchanged physical-check and heartbeat shapes.

`device-logs.v1.schema.json` is the optional system-log batch extension, separate from check/heartbeat payloads. See `docs/device-logs.md` for credential scope, idempotency/retention bounds and firmware acceptance. OpenAPI also describes care-record versions, registration/assignment, profile, appointments and notification inbox routes.
