# Frozen model candidates — 17 October 2026

Both candidates completed validation selection and one held-out dataset evaluation. Retain their weights, preprocessing and thresholds unchanged. Their test sets are exposed; do not tune against those results. These academic demonstrator candidates still need physical-board integration.

## Candidate identities

| | Person | Speech |
| --- | --- | --- |
| Model version | `person-baseline-01` | `speech-en-bn-recovery-01` |
| Classifier | `export/person-int8.tflite` | `export/speech-int8.tflite` |
| Classifier bytes | 305,768 | 14,088 |
| INT8 input | `[1,96,96,3]` RGB | `[1,49,40,1]` normalized log-mel |
| Output labels, shape `[1,2]` | `non_person`, `person` | `non_speech`, `speech` |
| Positive score index | 1 | 1 |
| Binary evaluation threshold | 0.45 | 0.33 |
| Device uncertainty boundaries | 0.35 / 0.55 | 0.23 / 0.43 |
| Held-out inputs | 1,000 images | 383 one-second windows |
| INT8 test accuracy | 75.30% | 93.21% |
| Precision / recall / F1 | 75.66% / 74.60% / 0.7513 | 89.19% / 99.00% / 0.9384 |
| Test TP / TN / FP / FN | 373 / 380 / 120 / 127 | 198 / 159 / 24 / 2 |
| Uncertain test inputs | 137 (13.7%) | 29 (7.57%) |

Classifier SHA-256:

```text
person: 4cfd86f6f3b16e57d0e67c4926309841252697a978f04a415f9f5deb0923dade
speech: adce821756de67015085316815dd7ab28ffb697ae5605cdfac610e8ef09d624b
```

Manifest SHA-256:

```text
person: 31106f9097c4b5e67daf4f7108a810241e1fdb87f2f911c3488a9d1f6efa3811
speech: 548938a0d2c8bea9bb348779e4eba30ee3b0108d0149e64d9daa7cfdb21ac5cd
```

Speech normalization SHA-256: `e38c93d1db09a734fd45f674dd8c1616c8b0a850f5268324cdacd3051b2e9a6b`.

The owner moved the complete extracted evidence into these local workspace folders. Actual model bytes, contract identities, manifests and test locks were rechecked against the frozen candidates on17 October:

```text
.local/ml-evidence/person-baseline-01-evidence/
.local/ml-evidence/speech-en-bn-recovery-01-evidence/
```

The final speech ZIP is also preserved at `.local/ml-evidence/speech-en-bn-recovery-01/held-out/speech-en-bn-recovery-01-evidence.zip`, ZIP SHA-256 `3c315af41929c9f45ddc85972f96677f6e235e50d68d234b6ef4bab74329d61c`.

**Generated artifacts are ignored by Git.** Pulling the repository does not download models/checkpoints/fixtures. Transfer the two evidence folders or ZIPs separately to the teammate and verify the model hashes after transfer. The paired firmware handoff is now available locally at `.local/hardware-handoff/refocus-firmware-20261017-v1.zip`. Its portable checker, numerical report format and build instructions are documented in the repository's `ml/FIRMWARE_HANDOFF.md` and the bundle README. It contains the frozen exports and seven training/DSP fixtures; desktop verification does not establish board execution.

## Firmware reference

Use each folder's `export/model-contract.json`, C model header, operator inventory and numerical fixtures:

- Person preprocessing version `rgb96-pillow-bilinear-v1`: Pillow RGB decode without EXIF transpose, bilinear stretch to96×96 without crop, RGB channel order, float32 normalization `pixel/127.5 - 1`, then contract INT8 quantization. Input scale0.007843137718737125, zero-point−1. Fixtures begin after decode/resize; camera decoding and resize parity still need independent checking.
- Speech version `audio16k-logmel40-480-320-v1`:16,000 signed PCM16 mono samples at16kHz, divide by32768,480-sample periodic Hann/320 hop/512 FFT power,40 exported HTK-style mel bins80–7600Hz, natural-log floor1e-6, saved train-only normalization, then contract INT8 quantization.49 frames; final160 samples lie outside the STFT. Input scale0.018116584047675133, zero-point−29. Transfer Hann/mel coefficients and normalization with the classifier.
- Both outputs use scale0.00390625, zero-point−128. Dequantize and read index1. Softmax is already present; scores are not calibrated confidence.
- Device observations: positive at/above the high uncertainty boundary, negative at/below the low boundary, otherwise `uncertain`. Missing/failed/unusable capture means `unable_to_assess`, with null score. Keep modalities independent. Binary evaluation thresholds differ from this three-state policy.

Classifier sizes exclude tensor arenas, capture/DSP buffers, networking and firmware. Speech also needs41,120bytes of dense mel coefficients and1,920bytes of Hann coefficients. Exact boards, PSRAM and microphone capabilities remain unconfirmed; file size does not establish board fit.

## Handoff status — 18 October 2026

The owner confirms the final firmware bundle was sent to the colleague for verification. Its original ZIP/checksum remain unchanged. Receipt/integrity acknowledgement, the exact hardware profile, board fixture dumps and physical capture/memory/timing evidence have not been returned. The existing desktop comparison is not board verification. Models and thresholds remain frozen.

## Next milestone

1. Teammate confirms component identities, waveform audio capability, wiring and Arduino-compatible runtime/build; identifies which board runs each model.
2. Colleague verifies the received bundle identity and returns on-board fixture parity results, then actual camera/microphone preprocessing evidence. Record discrepancies/tolerances and serial evidence.
3. Measure flash, tensor arenas, peak capture/DSP/network RAM and inference/capture-to-feedback timing on the complete build.
4. Connect physical-button and Android-origin checks to an isolated QA patient using the implemented [device contract](../docs/device-contract.md), [remote commands](../docs/hardware-api-update.md) and [device logs](../docs/device-logs.md). Verify stable IDs, acknowledgement, retries, reconnect and duplicates using real firmware.
5. Keep public-dataset, application-fixture and physical-board evidence separate. Broader application testing remains paused until the owner resumes it.

English speech only is evaluated; Tamil speech and extra objects/sounds are deferred. Accepted English/Tamil UI and Android version4 remain unchanged. Speech has a13.11% environmental false-positive rate; person inference also has substantial errors. No clinical or hallucination-detection effectiveness is established. The repository's `ml/VALIDATION.md` records full evaluation/recovery history; packaged evidence summaries are under `evidence/person` and `evidence/speech`.
