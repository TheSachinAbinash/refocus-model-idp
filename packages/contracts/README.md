# ReFocus API contracts

Canonical device models: `services/api/refocus_api/models.py`. This package contains generated JSON Schema/OpenAPI artifacts and explicitly identified fixture-device examples.

Regenerate from the repository root with `PYTHONPATH=services/api` and `python -m refocus_api.export_contracts`. Commit regenerated artifacts with model changes. An integration test detects completion-schema drift.

The server also enforces the cross-field rules described in `docs/device-contract.md`. Frontend validation may use these artifacts; the backend remains authoritative. Typed web/Android clients follow in the client-foundation milestone.
