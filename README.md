# re:Focus

re:Focus is an academic research demonstrator that connects an embedded person/speech sensing device to a patient Android application and clinician/caregiver web dashboards.

The device captures camera and microphone input, performs inference on Arduino-compatible hardware, and provides local feedback. The application service receives device summaries and makes check history, user-reported experiences, and support requests available to the assigned users.

## Project status

As of 19 October 2026, the approved web and Android UI implementation is accepted. The staff-only Quiet Care web workspace includes patient registration, versioned details/contacts, treatment/medications, clinician observations, caregiver assignment, Month/Week/Agenda scheduling, a notification inbox and personal profiles. The patient-only native app uses Form Sheet login and Guided Home, a device status ring, monthly activity history, notes/support and grouped Profile/Logs. English/Tamil clients preserve independent person/speech findings and fixture provenance. The delivery window is two weeks with two contributors.

The service and clients can be exercised with labelled fixtures while hardware work proceeds. The owner accepted Android version 3's keyboard visibility fix, opaque cream dock, monthly heatmap and softer icon. Its isolated Galaxy S23 Ultra/Android 16 workflow checks passed care-record refresh, notes/support, acknowledgement, reconnect, relaunch, account isolation and remote fixture checks. Version 4 adds [patient appointments](docs/patient-appointments.md), preserving those UI decisions; its appointment workflow also passed handset checks. Broader accessibility and actual hardware/model/log integration remain. See the [session checkpoint](docs/SESSION_CHECKPOINT.md), [UI decisions](docs/ux-design-decisions.md) and [Android build/testing guide](docs/android-testing.md).

Both person and recovered English speech models have frozen held-out dataset results: INT8 accuracy75.30% and93.21% respectively. Their complete evidence is verified locally under ignored `.local/ml-evidence/`; model files are transferred separately from Git. Physical-board execution, capture/preprocessing parity, memory/timing and real device logs remain outstanding. See [frozen model identities and integration steps](ml/FROZEN_MODELS.md). The owner sent the paired firmware handoff ZIP and portable fixture comparison tool to the hardware colleague on18 October. Board verification and the colleague's hardware profile/results are pending; see [the handoff guide](ml/FIRMWARE_HANDOFF.md). An [isolated hardware QA setup](docs/HARDWARE_INTEGRATION_QA.md) now provisions dedicated accounts/device credentials, private config templates and a fixture-only transport rehearsal in a disposable database copy; physical acceptance remains pending.

## Responsibilities

Application testing is paused while hardware integration proceeds. The owner completed the Colab person and English speech baselines and their frozen test evaluations. Tamil speech training is deferred at the owner's request; English/Tamil UI support remains unchanged. The owner handles application/ML preparation, while the teammate owns hardware, firmware and physical validation.

| Workstream  | Owner             | Deliverables                                                                                                                                     |
| ----------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Application/ML preparation | Project owner | Backend, shared web/Android foundation, dashboards, Android app, deployment/tests and Colab dataset/training preparation |
| Hardware | Hardware teammate | Component identification, wiring, Arduino C++ firmware, capture/DSP parity, embedded model deployment, local feedback, communication and bench tests |

The hardware teammate has received a separate implementation handoff. The v1 device API is implemented; use [the current contract](docs/device-contract.md), [remote-check update](docs/hardware-api-update.md) and [device-log extension](docs/device-logs.md) when integrating firmware. Earlier handoff documents contain historical proposed-API and training assignments.

## Demonstration scope

- Person presence and speech presence, with independent results for each modality.
- Physical device activation and local OLED/speaker feedback.
- Device status, latest result and history in the patient Android app.
- Optional patient notes and support requests.
- Assigned-patient history and support-request acknowledgement for caregivers.
- Assigned-patient history, filters, simple trends and CSV export for clinicians.
- Tamil and English interface text; speech training/evaluation starts with English, with Tamil model work deferred at the owner's request.
- Local server deployment, with the existing Azure VM available for a remote demonstration.

Additional objects/sounds are stretch work after the required flow passes. The approved record-editing/scheduling workflows are demonstrator features; a comprehensive EHR, iOS, full speech transcription, OTA model updates and a finished wearable enclosure remain outside the committed two-week scope.

## Result semantics

The application reports what the device observed during a specific capture window. It preserves missing-input, failed-capture and uncertain results. Person detection and speech detection remain independent: a silent person can produce a visual detection, and an off-camera voice can produce a speech detection.

Use these observation states consistently across firmware, API, web and Android:

| Observation        | Meaning                                                       |
| ------------------ | ------------------------------------------------------------- |
| `detected`         | Valid model output meets the configured positive threshold    |
| `not_detected`     | Usable input supports no detection in the captured window     |
| `uncertain`        | Processed input falls within the policy's uncertainty range   |
| `unable_to_assess` | Sensor/model unavailable, capture failed, or input unsuitable |
| `not_requested`    | The modality was intentionally omitted                        |

Capture status is recorded separately as `ok`, `unavailable`, `failed`, `unusable`, or `not_requested`. Invalid or missing model scores are `null`.

Sensor observations do not establish whether a user's perception is a hallucination. User-reported experiences remain identifiable as self-reports. This demonstrator's evaluation covers technical and scripted bench behavior; clinical outcomes are follow-up research.

## Planned architecture

```mermaid
flowchart LR
  Device[Arduino-compatible device\nCapture, inference and local feedback] --> API[FastAPI service]
  API --> DB[(SQLite)]
  API --> Web[Clinician and caregiver web dashboards]
  API --> Android[Patient Android app]
  Android --> Commands[Remote check request]
  Commands --> API
  API --> Device
```

The backend stores and distributes device results. Inference runs on the external hardware. Local device checks continue when the server is unavailable; summary synchronization and app-origin commands require connectivity.

| Component         | Initial direction                                                                  |
| ----------------- | ---------------------------------------------------------------------------------- |
| Backend           | Python, FastAPI and SQLite on one service instance                                 |
| Web               | React, TypeScript and Vite, with responsive staff views                            |
| Android           | React Native and Expo, delivered as an installable APK                             |
| Shared foundation | TypeScript API contracts, validation, translations, client logic and design tokens |
| Device transport  | Wi-Fi with JSON over HTTP(S); device-specific bearer credentials                   |
| Hosting           | Local integration first; the same service deployed to Azure when useful            |

Browser and native screens need platform-specific components. Shared logic and contracts keep their records and behavior consistent.

## Proposed repository layout

The backend, contracts, web client, native patient app, shared client package and integration tests exist.

```text
refocus/
  apps/
    web/                    # Clinician and caregiver views
    mobile/                 # Patient Android app
  services/
    api/                    # Backend, persistence and authorization
  packages/
    contracts/              # Device and application API definitions
    shared/                 # Client utilities, translations and design tokens
  docs/
    device-contract.md      # Frozen firmware/backend contract
    development.md          # Setup and local workflows
    demo.md                 # End-to-end demonstration instructions
  tests/
    integration/            # Device-to-application scenarios
  README.md
```

## Device API baseline

Heartbeat, completion, command polling and acknowledgement are implemented. Device requests use an assigned `device_id` and `Authorization: Bearer <device-token>`. The [hardware API update](docs/hardware-api-update.md) details remote commands.

| Endpoint                                        | Purpose                                                                    | Success response                        |
| ----------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------- |
| `POST /api/v1/device/heartbeat`                 | Firmware/version, uptime, busy state, sensor availability and queue status | `200`                                   |
| `POST /api/v1/device/checks`                    | Completed hardware check                                                   | `201` stored; `200` identical duplicate |
| `GET /api/v1/device/commands/next`              | Retrieve an app-origin check command                                       | `200` command; `204` none               |
| `POST /api/v1/device/commands/{command_id}/ack` | Accept or reject a command                                                 | `200`                                   |

Completion records include stable device/boot/check IDs, command ID when applicable, origin, firmware/model/preprocessing/policy versions, clock status, capture windows, observations, quality/error codes, scores and measured timings.

- Retries retain the original IDs and payload. The service deduplicates by `(device_id, boot_id, check_id)`.
- Conflicting contents under the same identity receive `409`.
- Device ownership comes from the credential; a mismatched body identity is rejected.
- Unsynchronized UTC timestamps remain `null`; the service records receipt time separately.
- Remote commands have expiry and duplicate-execution protection.
- Normal device traffic contains summaries rather than raw camera/audio recordings.

See the [device contract](docs/device-contract.md), [hardware command update](docs/hardware-api-update.md) and generated [contracts](packages/contracts/README.md). Patient notes/support, caregiver acknowledgements, clinician reporting/export and remote commands use the same server-side assignments.

## First milestones

1. Define and validate the v1 device contract, including unavailable inputs, duplicate uploads, timing and command expiry.
2. Build the backend heartbeat/check ingestion path and persistence with meaningful integration tests.
3. Add demo accounts, role authorization and explicit patient/device assignments.
4. Establish the shared client foundation and connect web/Android device status and history.
5. Complete remote checks, patient notes, caregiver support acknowledgements and clinician export.
6. Integrate the actual device, evaluate Tamil/English flows and failure scenarios, and package the demonstration.

Hardware integration proceeds alongside application work. Mark development fixtures explicitly and distinguish them from real device events.

## Completion criteria

A physical check must produce hardware findings and local feedback, upload a summary, appear in the assigned patient's Android history, and be visible to the authorized clinician/caregiver web accounts. The system must handle unavailable sensors, repeated triggers, duplicate uploads, server disconnection/reconnection and restart behavior.

The final package includes build/setup instructions, the web/service deployment, Android APK, device contract, demonstration script and recorded technical results. Hardware firmware, wiring, model artifacts and bench evidence are supplied by the hardware workstream.

## Development setup

Follow the [backend guide](docs/development.md) to provision accounts and start the API, and the [client guide](docs/client-development.md) for web/Android setup. The [deployment guide](docs/deployment.md) covers unified web/API hosting and backups. The [evaluation script](docs/evaluation.md) covers care workflows, remote fixture checks and remaining physical-board gates. [Android testing](docs/android-testing.md) documents the local APK build and handset checklist.

Keep credentials in local environment/configuration files. Commit example configuration with placeholders. Keep generated databases, recordings, build outputs and private user records out of Git. Access to patient records must be enforced by the backend as well as reflected in the UI.
