# ML training workstream

Application checkpoint **635cc00** is pushed to `origin/main`. Application testing is paused at the owner's request. This directory starts new model training code; no old re:Focus model or inference implementation is reused. The owner runs Colab, while the hardware teammate retains firmware, wiring, capture, on-board deployment and physical testing responsibilities.

## Start here: person baseline

1. Upload [01_person_presence_colab.ipynb](notebooks/01_person_presence_colab.ipynb) through **File → Upload notebook** at [Google Colab](https://colab.research.google.com/).
2. Choose **Runtime → Change runtime type → GPU** if available. Use a fresh runtime. Run the dependency cell before importing TensorFlow; restart if Colab requests it.
3. Optionally mount your own Drive using the commented cell and set `RUN_ROOT` to a folder there. Otherwise `/content` is temporary. Run settings and data preparation first; inspect the printed class counts/audit.
4. Recommended first check: uncomment the complete **smoke settings** block (64 train / 32 validation / 32 test, one epoch per stage). Run training and export, then download the evidence ZIP. This tests the pipeline, not accuracy.
5. For the actual baseline, restore defaults, use a new run name, and run again: **6,000 train / 1,000 validation / 1,000 held-out test**, 96×96 RGB, MobileNetV1 alpha 0.25, ImageNet initialization, batch 32, Adam 1e-3 for 3 head epochs then 1e-4 for up to 7 fine-tuning epochs, dropout 0.2, patience 4. No full COCO image archive is needed.
6. Leave `EVALUATE_LOCKED_TEST=False`. Download the training checkpoint ZIP before conversion and the final evidence ZIP afterwards. Return `export/metrics.json`, `export/model-contract.json`, `data-audit.json`, and the stage-history CSVs for review. If something fails, return the error and environment information instead of guessing a fix.
7. After choosing the final model/configuration using validation alone, set `EVALUATE_LOCKED_TEST=True`, rerun export, and download the final ZIP. Do not tune on test findings or remove the test lock to evaluate a different candidate against the same exposed test.

Free Colab resource limits/GPU availability vary; there is no completion-time guarantee. See [Colab's FAQ](https://research.google.com/colaboratory/faq.html). Keep checkpoints outside the runtime or download them while the session is alive. Re-running training starts both stages afresh; automatic interrupted-stage resume is not implemented. `*-best.keras` and `*-last.keras` remain usable for deliberate recovery; save them with the configuration and manifests. Never change data/settings under an existing run name.

## What the notebook does

Annotations derive binary labels without a manual annotation project. COCO train2017 supplies training examples; disjoint subsets of val2017 supply validation and held-out test. Original image IDs are split before augmentation. Source-byte and resized-RGB SHA-256 checks remove exact duplicates across all partitions; conflicting duplicate labels stop the run. Near-duplicates and shared human identities are not resolved by this audit. Balanced counts are sampling choices, not natural deployment prevalence. This is **our COCO2017-derived task**, not an official Visual Wake Words benchmark score.

The clean model graph has no training augmentation. Conversion requires integer-only built-in operators and INT8 input/output, with representative data from training only. Validation selects the operating threshold; a configurable ±0.1 score margin creates an exploratory uncertainty band, not calibrated confidence or a validated quality detector. Missing/unusable sensor input still requires firmware quality/error handling. Float and INT8 evaluations and selective coverage are reported separately.

The export includes:

- `person-int8.tflite`, SHA-256, byte count, and aligned C model bytes.
- A versioned JSON contract with label order, input/output shapes, quantization scales/zero points, exact preprocessing reference and provisional thresholds.
- Train-only RGB and quantized input fixtures, raw output bytes/scores and source attribution.
- Validation reports/predictions, optional locked-test reports, split manifest/digest, duplicate audit, training histories, checkpoint selection, environment and public-initialization digest.

The **500,000-byte** model-size objective is a planning target. File size, successful desktop inference and strict INT8 conversion do not establish Arduino operator support or memory fit. Reference preprocessing stretches to 96px with **Pillow BILINEAR**, then normalizes `pixel/127.5 - 1`. A camera resizer must match the numerical fixtures; do not silently substitute a different algorithm/channel order. The scores already pass through softmax; do not apply it a second time.

## Data downloads and fallback

The official COCO **HTTP** annotation and sample-image endpoints returned 200 during preparation on 15 October. The HTTPS image host failed hostname verification; the old documented Google Storage bucket returned 404. No certificate checking is disabled. The 252,907,541-byte official annotation ZIP was downloaded and verified against SHA-256 `113a836d90195ee1f884e704da6304dfaaecff1f023f49b6ca93c4aaae470268`; a 32-image preparation smoke check also passed. Image hashes record received data; there is no independent published image hash verification in this baseline. The full subset download and Colab execution must still be exercised in the user's environment.

If the provider is unavailable, stop rather than silently train on partial/different data. Obtain the official **2017 Train/Val annotations** from the [COCO download page](https://cocodataset.org/#download), place `annotations_trainval2017.zip` in Colab Files or your Drive, and set `ANNOTATIONS_PATH` to it. The checksum remains mandatory. If individual images are blocked, manually obtain/extract official train2017 and val2017 archives into a folder and set `LOCAL_IMAGES` to the parent containing `train2017/` and `val2017/`. These full image archives are much larger; use Drive/local storage if needed. Do not substitute COCO2014 splits or an unverified re-labelled archive.

## Speech notebook

Upload [02_speech_presence_colab.ipynb](notebooks/02_speech_presence_colab.ipynb) to Colab and run cells in order in a fresh runtime. It is self-contained and detects speech presence, without transcription or language classification. **The default `SYNTHETIC_SMOKE=True` is a cheap pipeline check with no real English/Tamil recordings and no accuracy evidence.** It runs without downloading corpora. Download its evidence ZIP before moving on.

For real training, set `SYNTHETIC_SMOKE=False`, retain a new baseline run name, and rerun preparation/training/export. Default counts before filtering: **1,000 English + 1,000 Tamil + 2,000 environmental windows for train**, and **200 + 200 + 400 each for validation and held-out test**. Source selection and grouping precede crops/augmentation. The small depthwise CNN uses batch32, Adam1e-3, dropout0.2, up to20 epochs and patience4. Training-only gain, zero-filled time shifts and environmental-noise mixing use only training negatives. Representative INT8 features cover both training languages and negatives.

First-time real-data downloads total several GB (English archive 2.43GB, Tamil archives 1.37GB together, plus ESC-50). **Allow 14 GiB free** for caching/extraction/run output, even when selecting fewer training examples. Downloads are cached; smaller sample counts do not shrink the original archives. `LOCAL_SOURCES` can point to complete original folders already in your Drive. The English root needs WAV class directories and official validation/testing lists; Tamil needs both `line_index_{female,male}.tsv` files and matching WAVs beneath the root; ESC needs `meta/esc50.csv` and `audio/`. Unknown/failed downloads, unsafe archives or missing files stop preparation. Keep dataset downloads in `/content`; optional Drive persistence is better used for `RUN_ROOT` checkpoints, or existing corpora you already own.

The Tamil [original paper, section 3](https://aclanthology.org/2020.lrec-1.800/) verifies five-digit speaker IDs in filenames. These are grouped conservatively across corpus prefixes before seeded 70/15/15 assignment. English retains official speaker-separated lists. Environmental folds remain 1–3/4/5, **excluding every member of a source group that spans partitions**. Local metadata auditing found two such ESC source groups; exclusions are recorded rather than moved into another fold. All ten human/non-speech ESC categories (targets 20–29) are excluded initially. Remaining categories can still contain background voices.

Speech Commands has an independently pinned [official TFDS checksum](https://github.com/tensorflow/datasets/blob/master/tensorflow_datasets/datasets/speech_commands/checksums.tsv). Tamil index hashes were verified from OpenSLR; ESC downloads use a pinned author-repository revision. Tamil/ESC archive hashes are recorded after downloading, not described as independently verified checksums. Local corpus roots retain file/metadata hashes but are not automatically authenticated as exact archive copies.

Labels on one-second positive crops are **weak**, inherited from word/utterance annotations. The crop with maximum window energy is selected; energy is not speech ground truth. Exact source/PCM duplicates and too-short/near-zero weak positives are audited, so final counts may differ. Report English/Tamil independently using the same negative pool, environmental false positives, uncertainty coverage, input saturation and float/INT8 differences. Language/corpus recording confounds and unlabelled background voices remain material limitations. See [DATASETS.md](DATASETS.md).

Leave `EVALUATE_LOCKED_TEST=False` while reviewing validation. Freeze the candidate before opting into test evaluation; after exposure, the speech pipeline refuses replacing the INT8 candidate in that run. Best/last checkpoints save each epoch; training-cell reruns start afresh. No automatic interrupted-stage resume is supplied. Return `export/metrics.json`, `export/model-contract.json`, `data-audit.json` and `history.csv` for review, with the final ZIP retained.

Firmware outputs include INT8 TFLite/C data, a **[1,49,40,1] feature-input contract**, periodic Hann and mel matrices as binary/C coefficients, train-only normalization, and PCM→feature→INT8→output fixtures for both language groups and negatives. Native capture is 16 kHz PCM16 mono; the classifier graph excludes capture/DSP. The final 160 samples lie outside the unpadded STFT. The **100,000-byte classifier objective excludes** dense mel weights (41,120 bytes), Hann coefficients, microphone/DSP buffers, tensor arena and Wi-Fi memory. Digital silence is a DSP diagnostic and cannot determine whether a microphone is disconnected. No speech model trained on real language recordings has been produced yet.

Within the two-week schedule: one baseline per modality; at most two targeted validation-driven changes if justified; freeze the final candidates, evaluate the locked test, then prioritize physical integration. Extra objects/sounds stay deferred. Reconfirm remaining calendar days before promising a delivery date.

## Hardware acceptance remains separate

Exact ESP32-CAM/controller/microphone models are still deferred to the teammate. Do not assume an ESP32-S3, working PSRAM, a raw-audio mic or a particular tensor arena. The teammate must prove the chosen Arduino-compatible runtime/build and operators on the actual board. Espressif's official [person detection example](https://components.espressif.com/components/espressif/esp-tflite-micro/versions/1.3.7/examples/person_detection?language=en) uses ESP-IDF; it is not a drop-in Arduino sketch.

For each candidate measure camera/audio/DSP buffers, tensor arena, Wi-Fi heap and flash together, plus capture-to-feedback and inference times separately. Verify fixture preprocessing/output parity first, followed by real captured input. Current numerical fixtures start at resized RGB96 bytes; camera/JPEG decoding and resizing parity still require a separate firmware check. If inference is sequential, report separate capture windows and reuse buffers only when lifetimes do not overlap. Unavailable inputs produce null scores. Keep independent person/speech findings and retain the current device API semantics. Firmware adoption and real device-log uploads remain outstanding.

## Development and verification

Canonical sources are `ml/person_pipeline.py` and `ml/speech_pipeline.py`. Regenerate both self-contained notebooks after edits:

```powershell
.\.venv\Scripts\python.exe scripts/build_ml_notebooks.py
.\.venv\Scripts\python.exe -m unittest discover -s ml/tests -v
```

ML artifacts/datasets stay out of Git. Use `.local/` locally and `/content` or your own Drive in Colab. No application credentials, patient records or application fixtures belong in training. Local verification and Colab execution are distinct; see [VALIDATION.md](VALIDATION.md) for what was actually run.
