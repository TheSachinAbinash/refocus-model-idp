# re:Focus firmware handoff v1

**Repository status,18 October:** the owner confirms this handoff was sent to the hardware colleague. Verification results are pending. The already-sent ZIP is immutable and retains its17 October README/manifest; this repository status note does not rebuild or change it.

This bundle contains the frozen person and English speech models, training-only numerical fixtures, exported speech DSP coefficients, evidence summaries, source attribution and current device API contracts. It contains no firmware implementation, raw training corpora, Keras checkpoints, patient data or credentials. No board model, PSRAM capacity or microphone interface is assumed.

## Start here

1. Extract the ZIP and open the extracted bundle directory (its name matches `bundle_id` in the manifest). Use Python3.12 or newer for the tools. They also run from the source repository as `python -m ml.firmware_verify`.
2. Check the ZIP SHA-256 against the value supplied separately by the sender. Then run the integrity check below. File checksums detect corruption; an unsigned manifest is not independent proof of authenticity.
3. Read `ml/FROZEN_MODELS.md` and each `models/<modality>/model-contract.json`. Keep model bytes, label order, preprocessing and thresholds unchanged. Source licenses and numerical input attribution are in `ATTRIBUTION.md`, `attribution/speech` and fixture `reference.json` files.
4. Confirm board/controller/camera/microphone identities, usable flash/RAM/PSRAM, raw-waveform audio capability and Arduino-compatible inference runtime/build versions. Identify which board runs each model and which coordinates uploads. Capture, memory and runtime fit remain unverified.

Run commands from the extracted bundle directory:

```text
python tools/verify_firmware.py integrity --bundle .
python tools/verify_firmware.py template --bundle . --output ../board-run-01/report.json
```

The checker uses only Python's standard library for these commands and board comparisons. It makes no network requests and does not contact the application API. Each output path/directory must be new; keep reports outside the bundle.

## First firmware milestone: numerical fixtures

There are **four person classifier fixtures**, **two speech classifier fixtures**, and **one digital-silence DSP diagnostic**. All classifier inputs come from training partitions. No held-out inputs are provided for firmware tuning.

- Person fixture input `input-rgb96.bin`:27,648 unsigned RGB bytes,96×96, interleaved NHWC. Feed these directly into normalization and input quantization, then inference. They already passed host decoding/resizing; these fixtures do **not** prove camera JPEG decode/channel order/resize parity.
- Speech fixture input `input-pcm16le.bin`:32,000 bytes,16,000 signed little-endian PCM16 mono samples at16kHz. Feed these into the exported STFT/mel/log/normalization/quantization pipeline, then inference. Use the bundled Hann/mel coefficients and normalization, not a library's approximate default mel implementation.
- `digital-silence-dsp-only` checks DSP flooring/normalization only. Do not run or report a classifier result for it, and do not treat it as a microphone-disconnection or speech-quality test.
- Exported operator inventories include desktop `DELEGATE` entries. These describe desktop diagnostics, not extra TFLite Micro kernels or proof of Arduino operator support. Confirm the actual model operators/runtime on your board.

### Return board results

Fill the generated report template's hardware details and actual raw signed `output_int8` pair for each classifier fixture. Leave `output_int8` null for the silence diagnostic. Preserve model hashes, preprocessing versions, fixture IDs and bundle-manifest digest.

Write binary dumps beside the report at its specified relative paths, e.g. `dumps/person/144869/input-int8.bin`. Supply:

- All fixtures: the actual INT8 input tensor bytes, with no serial text/header or float conversion.
- Speech fixtures, including silence: actual normalized49×40 little-endian float32 features (7,840bytes).
- Classifier outputs: exactly two signed integers in−128..127, in exported label order. Read output tensor bytes before any dequantization/formatting. Include both values, not just the positive class or a label.

The declared `hardware_reported` provenance is a claim from the report sender. The tool cannot independently establish where dumps were produced. Share the firmware commit/build, board identity and serial evidence separately; do not relabel a desktop report as hardware evidence. If models run on different boards, describe both boards and runtime versions in the hardware fields.

```text
python tools/verify_firmware.py compare --bundle . --report ../board-run-01/report.json --output ../board-run-01/comparison.json
```

Exit0 means the **complete** fixture set passed the declared numerical comparison. Exit1 means numeric mismatch or missing fixtures; exit2 means invalid identities, malformed input, corrupt bundle, missing files or another validation error. Inspect individual results in `comparison.json`.

Default engineering comparison tolerances: input INT8 exact (`--input-lsb 0`), output within1 signed INT8 step (`--output-lsb 1`), normalized speech features within `1e-4 + 1e-5*abs(reference)`. These are provisional debugging tolerances, not board-validated acceptance or clinical criteria. The comparison additionally requires an unchanged three-state observation; a near-threshold decision flip fails even within the output-step tolerance. Never widen tolerances simply to hide a mismatch. Report maximum errors and resolve preprocessing/runtime causes before agreeing to any revised tolerance. Missing fixtures always prevent a complete pass.

No fixture pass establishes actual capture, audio resampling, RAM/flash fit, latency, sensor quality or clinical performance.

## Optional desktop reference replay

This independently recomputes normalization/input quantization from RGB96 and speech features from PCM using NumPy plus exported coefficients, then invokes the frozen TFLite classifiers. It writes real comparison dumps with explicit `desktop_diagnostic` provenance. It does not train models or evaluate test inputs.

Use the project's existing ML environment. The local verification used Python3.12.14, TensorFlow2.20.0 and NumPy2.5.4; the generated desktop report records the actual environment. Keep these dependencies separate from the application environment. NumPy FFT/GPU/kernel rounding can differ slightly from the original Colab preprocessing; inspect the comparison rather than assuming exact output. No TensorFlow runtime is bundled.

```text
python tools/verify_firmware.py reference --bundle . --output ../desktop-run-01
python tools/verify_firmware.py compare --bundle . --report ../desktop-run-01/desktop-report.json --output ../desktop-run-01/comparison.json
```

## After fixture comparison

1. Verify actual camera decode/RGB ordering/bilinear resize and microphone waveform capture, sample rate/scaling/clipping. Match the exported DSP with real captured inputs using separate reference checks. Person/speech remain independent.
2. Measure firmware+models+coefficients flash, tensor arenas, peak capture/DSP/Wi-Fi heap and inference/capture-to-feedback timing. Classifier file sizes alone do not establish fit. Begin with sequential processing if the confirmed hardware supports it; do not promise concurrent operation before measurement.
3. Integrate physical-button checks first, then Android-origin checks against isolated QA credentials supplied separately. Follow `docs/device-contract.md`, `docs/hardware-api-update.md` and `docs/device-logs.md`. JSON examples under `packages/contracts/fixtures` are labelled application fixtures and use synthetic model identities; replace with actual measured results/model versions in real firmware.
4. Verify command acknowledgement/completion correlation, stable boot/check IDs, retries, duplicates, unavailable sensors, reconnect and log uploads. Never log credentials or upload raw audio/images through the summary API.

Both models are frozen after held-out evaluation. English speech is the assessed scope; Tamil speech and extra objects/sounds remain deferred. Preserve accepted English/Tamil UI decisions. Treat dataset, desktop fixture and actual hardware evidence as separate categories.

## Rebuild from the source repository

Complete verified evidence folders must exist under ignored `.local/ml-evidence/`. From the repository root:

```text
python -m ml.firmware_bundle
```

Defaults create `.local/hardware-handoff/refocus-firmware-v1.zip` and its extracted sibling directory. Existing outputs are never overwritten; use `--output` and `--bundle-id` for a new revision. Building needs only Python's standard library. The manifest records the source commit and whether the workspace contained uncommitted changes. Raw models and generated bundles remain outside Git.
