"""Build the self-contained Colab notebook from reviewed, testable source."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def build():
    cells = []
    def add(kind, source):
        cell = {"cell_type": kind, "metadata": {}, "source": source.splitlines(keepends=True)}
        if kind == "code":
            cell.update(execution_count=None, outputs=[])
        cells.append(cell)

    add("markdown", """# re:Focus — person presence baseline 01

Upload this notebook to [Google Colab](https://colab.research.google.com/). Select **Runtime → Change runtime type → GPU** if available. Run cells in order. No repository clone, application credentials or hardware is required.

This is new training code using a **COCO2017-derived binary subset**, not the official Visual Wake Words benchmark. A positive has at least one annotated person bbox occupying **more than 0.5%** of the original image; small/unannotated people can be task-negatives. No identity, clinical or board-performance claim is made. Public ImageNet initialization is used; no old re:Focus model/code is carried over.

Default: **6,000 train / 1,000 validation / 1,000 test**, balanced before exact deduplication. Train images come from COCO train2017; validation and locked test are disjoint subsets of COCO val2017. No subject-disjoint guarantee. Read `ml/README.md` and `ml/DATASETS.md` in the repository for terms, limits and recovery.

Colab storage is temporary and free GPU availability varies. Optionally mount your own Drive **before configuration**, and point RUN_ROOT there to preserve epoch checkpoints. Keep DATA_ROOT under `/content` for speed. Without Drive, download evidence/checkpoints during the session. Model files are unverified for Arduino until your teammate checks actual hardware.
""")
    add("code", "# Run before any TensorFlow import in a fresh runtime. If Colab requests a restart, restart then rerun from here.\n%pip install -q tensorflow==2.20.0 keras==3.15.1 pillow==11.3.0\n")
    add("markdown", "## Optional persistence\nOnly run the following cell if you want checkpoints in your Google Drive. You authorize Drive access in Colab yourself. Otherwise skip it and use local defaults.\n")
    add("code", "# Uncomment only if you want Drive persistence.\n# from google.colab import drive\n# drive.mount('/content/drive')\n")
    add("markdown", "## Pipeline source\nEmbedded from `ml/person_pipeline.py`; the notebook is self-contained. Run this cell once.\n")
    add("code", (ROOT / "ml/person_pipeline.py").read_text(encoding="utf-8"))
    add("markdown", "## Settings\nStart with a small smoke run if you want to check downloads, training and export first. It is not accuracy evidence. Use a **new run_name** for every changed configuration. The baseline permits only a small number of planned validation-driven variants; do not tune on test results.\n")
    add("code", """CONFIG = dict(DEFAULT_CONFIG)
# Optional smoke run: uncomment ALL of the following settings.
# CONFIG.update(run_name='person-smoke-01', train_images=64, validation_images=32,
#               test_images=32, head_epochs=1, fine_tune_epochs=1,
#               representative_images=32, smoke_only=True)
DATA_ROOT = Path('/content/refocus-data')
RUN_ROOT = Path('/content/refocus-runs')
# After mounting Drive, alternatively use:
# RUN_ROOT = Path('/content/drive/MyDrive/refocus-ml-runs')
RUN_DIR = RUN_ROOT / CONFIG['run_name']
ANNOTATIONS_PATH = None  # Optional uploaded official annotations_trainval2017.zip
LOCAL_IMAGES = None     # Optional folder containing train2017/ and val2017/ JPEGs
validate_config(CONFIG)
print(json.dumps(CONFIG, indent=2))
""")
    add("markdown", "## Annotated data and split audit\nDownloads the 253 MB annotation ZIP (pinned SHA-256) and only selected JPEGs. Original image bytes are not retained: cached 96px RGB is roughly 211 MiB for 8,000 examples, plus annotation parsing RAM and run artifacts. JPEG transfer volume is larger and variable. Official COCO HTTP endpoints are used because the HTTPS image host failed certificate verification during preparation; annotations are hash-checked. Image bytes are recorded by SHA-256 but lack an independently published checksum. No TLS verification is disabled. If a download fails, stop and use the manual-data instructions; failed examples are never silently dropped.\n")
    add("code", "partitions = prepare_data(CONFIG, DATA_ROOT, RUN_DIR, ANNOTATIONS_PATH, LOCAL_IMAGES)\n")
    add("markdown", "## Train head, then fine-tune\nMobileNetV1 alpha 0.25, 96px RGB, batch 32, Adam: 3 head epochs at 1e-3, up to 7 fine-tuning epochs at 1e-4, dropout 0.2, early stopping patience 4. The backbone uses frozen batch-normalization statistics. Only train examples are flipped or brightness/contrast augmented; no crop can remove the labelled person. Selection uses validation loss, including retaining the head if fine-tuning regresses. Best/last `.keras` and CSV files are saved each epoch. This cell starts training afresh when rerun; it does not automatically resume an interrupted stage.\n")
    add("code", "model = train_person(CONFIG, partitions, RUN_DIR)\n")
    add("markdown", "## Save a checkpoint copy now\nRun this before export to preserve completed training if the runtime ends or conversion fails. Downloading a ZIP does not evaluate the locked test.\n")
    add("code", "from google.colab import files\ncheckpoint_zip = bundle_run(RUN_DIR)\nfiles.download(checkpoint_zip)\n")
    add("markdown", "## INT8 export and validation\nRepresentative images come **only from train**. Thresholds are selected **only on validation**. Leave EVALUATE_LOCKED_TEST=False for the first run and return the validation report for review. After choosing/fixing the final candidate on validation alone, set it True and rerun this cell once to evaluate the held-out test. Do not tune from test results or reset the test lock. Scores are dequantized softmax values, not calibrated probabilities. Strict INT8 conversion fails if float fallback is needed. Generated C bytes, model contract, train-only numerical fixtures and reports are for firmware integration; file size does not prove RAM/operator fit.\n")
    add("code", "EVALUATE_LOCKED_TEST = False\nreport = export_person(model, CONFIG, partitions, RUN_DIR, evaluate_test=EVALUATE_LOCKED_TEST)\n")
    add("markdown", "## Download results\nKeep the final evidence ZIP. Share `export/metrics.json`, `export/model-contract.json`, `data-audit.json` and logs for review. Give your teammate the TFLite/C data and numerical fixtures only as an **unverified candidate**. Do not upload application data, credentials or patient records. Speech training is provided in the separate `02_speech_presence_colab.ipynb`.\n")
    add("code", "evidence_zip = bundle_run(RUN_DIR)\nprint(evidence_zip)\nfiles.download(evidence_zip)\n")
    return {"nbformat": 4, "nbformat_minor": 5, "metadata": {
        "colab": {"name": "01_person_presence_colab.ipynb", "provenance": []},
        "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
        "language_info": {"name": "python"}, "accelerator": "GPU",
    }, "cells": [dict(cell, id=f"refocus-{i:02d}") for i, cell in enumerate(cells)]}


def build_speech():
    cells = []
    def add(kind, source):
        cell = {"cell_type": kind, "metadata": {}, "source": source.splitlines(keepends=True)}
        if kind == "code":
            cell.update(execution_count=None, outputs=[])
        cells.append(cell)

    add("markdown", """# re:Focus — speech presence (English first; Tamil optional)

Self-contained notebook: upload to [Colab](https://colab.research.google.com/), use a fresh Python runtime, select GPU if available, and run in order. No application account, private repository clone or hardware is required. Detect **speech presence**, without transcription or language classification.

**Default first run is a cheap synthetic pipeline smoke test. It contains no language recordings and produces no accuracy evidence.** Afterwards switch SYNTHETIC_SMOKE=False and choose a new run name for the real annotated-corpus baseline. English is enabled by default; **Tamil is deferred and is not downloaded or evaluated**. Initial English/environmental downloads still total several GB. Allow at least 14 GiB free or use existing corpus roots on your own Drive.

Real sources: [Speech Commands v0.02](https://arxiv.org/abs/1804.03209) (English) and [ESC-50](https://github.com/karolpiczak/ESC-50) (environmental negatives). Optional [OpenSLR65](https://www.openslr.org/65/) Tamil requires explicitly adding Tamil to LANGUAGES and a separate run. Word/utterance labels are not exact 1-second speech boundaries; environmental classes do not guarantee no background voices. **Window labels are weak; this is not a clean VAD benchmark.** Retain source attribution/licenses (CC BY4 / ESC CC BY-NC; optional Tamil CC BY-SA4). Research demonstration only.

English retains official speaker-separated lists. If enabled later, Tamil uses documented speaker IDs and a seeded 70/15/15 group split. ESC retains folds 1–3/4/5 and quarantines original sources spanning partitions. Splits precede crops/augmentation; exact source and PCM duplicates are audited. Reports name only enabled languages. English-only results establish no Tamil performance; source confounds remain.

The INT8 classifier consumes **[1,49,40,1] normalized log-mel features**; it does not contain microphone capture or DSP. Your teammate must match the exported coefficients and PCM→features→INT8 fixtures and measure actual Arduino memory/operators/timings. Successful export does not prove board fit. No old re:Focus code/models or patient records are used.
""")
    add("code", "# Run before any TensorFlow imports. Restart the runtime if Colab requests it.\n%pip install -q tensorflow==2.20.0 keras==3.15.1 scipy==1.16.2\n")
    add("markdown", "## Optional persistent storage\nColab storage is temporary; free GPU availability varies. Mount Drive yourself only if wanted, then change RUN_ROOT below. Save/download checkpoints before the runtime ends.\n")
    add("code", "# Optional; otherwise skip this cell.\n# from google.colab import drive\n# drive.mount('/content/drive')\n")
    add("markdown", "## Pipeline source\nEmbedded verbatim from `ml/speech_pipeline.py`; no hidden repository dependency.\n")
    add("code", (ROOT / "ml/speech_pipeline.py").read_text(encoding="utf-8"))
    add("markdown", "## Settings\nEnglish-only baseline: 1,000 English positives + 1,000 negatives for training; 200 + 200 for validation and the same for locked test, before duplicate/weak-positive filtering. Tamil is optional and deferred by default. One energy-selected 1s crop per positive recording; nonoverlapping negative windows. Use a new run name when changing language selection.\n")
    add("code", """CONFIG = dict(DEFAULT_SPEECH_CONFIG)
LANGUAGES = ['English']  # Tamil is deferred. Optional future selection: ['English', 'Tamil'].
CONFIG['languages'] = LANGUAGES
CONFIG['run_name'] = 'speech-en-baseline-01' if len(LANGUAGES) == 1 else 'speech-en-ta-baseline-01'
CONFIG['negative_windows'] = {s: n * len(LANGUAGES) for s, n in CONFIG['positive_recordings_per_language'].items()}
SYNTHETIC_SMOKE = True  # First cheap check. Set False for the real annotated-corpus run.
if SYNTHETIC_SMOKE:
    CONFIG.update(run_name='speech-en-synthetic-smoke-01' if len(LANGUAGES) == 1 else 'speech-en-ta-synthetic-smoke-01', smoke_only=True,
        positive_recordings_per_language={'train': 12, 'validation': 3, 'test': 3},
        negative_windows={'train': 12 * len(LANGUAGES), 'validation': 3 * len(LANGUAGES), 'test': 3 * len(LANGUAGES)},
        batch_size=8, max_epochs=1, representative_windows=12)
DATA_ROOT = Path('/content/refocus-speech-data')
RUN_ROOT = Path('/content/refocus-runs')
# After optional Drive mount, use:
# RUN_ROOT = Path('/content/drive/MyDrive/refocus-ml-runs')
RUN_DIR = RUN_ROOT / CONFIG['run_name']
LOCAL_SOURCES = {}  # Empty = download the real original corpora when SYNTHETIC_SMOKE=False.
# To reuse complete original corpora already on your Drive, for example (Tamil not required):
# LOCAL_SOURCES = {'english': '/content/drive/MyDrive/datasets/speech_commands_v0.02',
#                  'tamil': '/content/drive/MyDrive/datasets/openslr65',
#                  'environment': '/content/drive/MyDrive/datasets/ESC-50'}
validate_speech_config(CONFIG)
print(json.dumps(CONFIG, indent=2))
""")
    add("markdown", "## Prepare and audit data\nThe real path downloads/caches the original corpora with no account needed. Speech Commands has a pinned official checksum, Tamil indices have verified hashes, ESC-50 uses a pinned repository revision; other archive hashes are recorded after download, not independently authenticated checksums. No failed downloads are silently skipped. Archive extraction rejects traversal/links/oversized members. Source permissions/attribution are preserved in evidence. Local sources must be complete original folders, not arbitrary relabelled clips.\n")
    add("code", """if SYNTHETIC_SMOKE:
    partitions = synthetic_speech_data(CONFIG, DATA_ROOT / 'synthetic', RUN_DIR)
else:
    partitions = prepare_speech_data(CONFIG, DATA_ROOT, RUN_DIR, LOCAL_SOURCES)
""")
    add("markdown", "## Train and save checkpoints\nNative waveform reference: 16kHz PCM16 mono. Host resampling is a dataset conversion step; frame 480, hop 320, FFT512, periodic Hann, power spectrum, 40 HTK-style mel bins (80–7600Hz), natural-log floor 1e-6, global mean/std from **clean training features only**. This makes 49 frames; the last 160 samples are outside the unpadded STFT. Compact depthwise CNN, batch32, Adam1e-3, dropout0.2, up to20 epochs, patience4. Training-only gain/zero-filled time shift/noise at 10–30dB SNR use training environmental sources only. Validation/test stay clean. Checkpoints save each epoch; rerunning this cell starts training afresh, not automatic recovery.\n")
    add("code", "model, normalization = train_speech(CONFIG, partitions, RUN_DIR)\n")
    add("markdown", "## Download a checkpoint copy before conversion\nUse this ZIP for deliberate recovery if export/runtime fails; no locked test is evaluated here. Automatic interrupted-run resume is not implemented.\n")
    add("code", "from google.colab import files\nfiles.download(bundle_speech_run(RUN_DIR))\n")
    add("markdown", "## Strict INT8 export and validation\nRepresentative features contain training examples from enabled languages and negatives only. Threshold is selected on validation F1, with a provisional ±0.1 uncertainty band. Reports name only enabled languages and record float/INT8 differences and input saturation. These scores are not calibrated probabilities; do not apply softmax again. Leave EVALUATE_LOCKED_TEST=False while reviewing validation. After freezing the final candidate, opt into its test once; do not tune from test results. No default accuracy threshold implies clinical/hardware acceptance.\n")
    add("code", "EVALUATE_LOCKED_TEST = False\nreport = export_speech(model, normalization, CONFIG, partitions, RUN_DIR, evaluate_test=EVALUATE_LOCKED_TEST)\n")
    add("markdown", "## Download evidence and stop\nSave the final ZIP. Return `export/metrics.json`, `export/model-contract.json`, `data-audit.json` and `history.csv` for review. Firmware candidates include TFLite/C data, tensor quantization, Hann/mel coefficients, normalization and train-only PCM/feature/INT8/output fixtures. Digital silence is a DSP diagnostic, not a disconnected-microphone detector. The 100KB classifier objective excludes DSP coefficients, buffers, tensor arena, microphone and Wi-Fi memory. **No physical deployment/accuracy claim follows from this notebook.** No automatic cloud job or application testing starts afterwards.\n")
    add("code", "evidence_zip = bundle_speech_run(RUN_DIR)\nprint(evidence_zip)\nfiles.download(evidence_zip)\n")
    return {"nbformat": 4, "nbformat_minor": 5, "metadata": {
        "colab": {"name": "02_speech_presence_colab.ipynb", "provenance": []},
        "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
        "language_info": {"name": "python"}, "accelerator": "GPU",
    }, "cells": [dict(cell, id=f"refocus-speech-{i:02d}") for i, cell in enumerate(cells)]}


if __name__ == "__main__":
    for name, notebook in [("01_person_presence_colab.ipynb", build()), ("02_speech_presence_colab.ipynb", build_speech())]:
        target = ROOT / "ml/notebooks" / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(notebook, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        print(target)
