# Demonstration and evaluation record

Maintain separate software-fixture, dataset-model and physical-board results. The fixture device validates transport and workflow behavior; its scores, timings and sensor states are synthetic and must not be included in hardware accuracy/latency results.

## Software rehearsal

1. Authenticate as patient A. Write a note and request support, optionally linked to a check.
2. Authenticate as the assigned caregiver. Read the patient's self-report and acknowledge support.
3. Return to the patient account and confirm acknowledgement. Verify patient B cannot read those records.
4. Run the fixture device with `--watch`. Request a remote check in the patient UI and observe queued/accepted/completed states, then the correlated check.
5. Repeat with off-camera speech and unavailable audio scenarios. Each modality must retain its independent state; unavailable must have a null score.
6. Stop the fixture device, wait for heartbeat expiry, and verify remote request controls do not claim availability. An already queued command expires before acceptance after 30 seconds.
7. Exercise interrupted upload/restart in the automated simulator test; the persisted payload remains identical on retry.
8. As clinician, apply receipt-date, source and person/speech filters. Verify report counts and CSV contain the same filtered records.
9. Test the built web/API origin and backup/restart path. On Android, repeat the patient flow after the APK is installed on the handset.

## Physical-board gate

For each case, record actual input conditions, expected technical handling, observed person/speech states, capture-quality reason, firmware/model/preprocessing/policy versions, board memory, timings, local feedback and synchronized application record ID.

| Case | Technical handling to verify |
| --- | --- |
| Silent person | Visual and audio findings remain independent |
| Off-camera English speech | Speech assessment proceeds without a visual detection |
| Off-camera Tamil speech | Same independent workflow, evaluated separately by language |
| Empty scene/quiet input | Negative/uncertain results reflect usable captured input, not missing sensors |
| Dark/blocked/poor input | Preserve validated quality limitations and uncertainty |
| Disconnected microphone/camera | Explicit unavailable/failed input and null model score |
| Repeated button/remote requests | Bounded busy policy; no overlapping unintended execution |
| Server disconnected/reconnected | Local checks continue; retained results upload once by identity |
| Power loss/restart | Document actual persistence of queued results and processed commands |
| Delayed command completion | Result remains attributable to the accepted boot/command; late receipt is visible |

Measure capture-to-feedback latency separately from model inference time. Include camera, audio/DSP, inference and Wi-Fi memory together. Record dropped-result counts and queue capacity. Do not infer model fit from the `.tflite` file size alone.

## Model evaluation supplied by the hardware workstream

Record dataset sources/versions/licences, split hashes, subject/source-separated partitions, training configuration, checkpoint/export hashes, float-to-INT8 parity and held-out precision/recall/confusion matrices. Report Tamil and English speech results separately. Use the board preprocessing fixtures to confirm matching image channels/scales and audio feature extraction.

The handover should make measured technical capability, untested cases and known limits explicit. Patient benefit and clinical effectiveness require subsequent collaborator-led research; this two-week demonstrator does not establish either.
