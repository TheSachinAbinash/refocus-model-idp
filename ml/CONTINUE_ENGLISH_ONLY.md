# Continue the existing Colab session with English only

**If you already completed `speech-en-baseline-01` and supplied its results:** use [RECOVER_SPEECH_BATCHNORM.md](RECOVER_SPEECH_BATCHNORM.md) instead. Its validation collapse was traced to stored BatchNorm statistics; repeating these preparation/training steps is unnecessary for recovery.

The owner deferred Tamil on 17 October after the OpenSLR download progressed at roughly 2 MiB per 15 seconds. English had already downloaded. This continuation keeps the same VM, paths and completed source cache. It leaves any partial Tamil file untouched and does not request/index Tamil. Environmental negatives still come from ESC-50; that archive may need its first download.

1. **Stop only the running preparation cell** using its square stop button. Do not restart, disconnect or delete the runtime.
2. In the same speech notebook, insert a new code cell **immediately above “Prepare and audit data”**, below the existing Settings cell.
3. Paste and run the following. When the upload chooser opens, select the updated **`speech_pipeline.py`** from this repository's `ml` folder. Upload the Python source file, not the notebook or an evidence ZIP.

```python
from google.colab import files
uploaded = files.upload()
exec(uploaded["speech_pipeline.py"].decode("utf-8"))

SYNTHETIC_SMOKE = False
CONFIG = dict(DEFAULT_SPEECH_CONFIG)
RUN_DIR = RUN_ROOT / CONFIG["run_name"]
validate_speech_config(CONFIG)
print(json.dumps(CONFIG, indent=2))
```

4. Confirm `run_name` is **`speech-en-baseline-01`**, `languages` is **`["English"]`**, and `smoke_only` is **`false`**. `DATA_ROOT`, `RUN_ROOT` and `LOCAL_SOURCES` retain their existing values; no cache is moved/deleted. The new run name keeps the interrupted bilingual configuration separate.
5. Run the existing **Prepare and audit data** cell again. Expect “Tamil deferred” and cached English checks, followed by environmental data/preprocessing. The source checks may read the English archive to verify its checksum, but should not download it again if complete and valid.
6. Continue downward through training, checkpoint download, INT8 export and final download. Keep **`EVALUATE_LOCKED_TEST=False`**. Do not rerun the old Pipeline source cell afterwards: it would restore the old bilingual implementation in memory. If the runtime resets, use the updated notebook instead; its embedded source already supports English-only operation.

Target counts before duplicate/quality filtering: train **1,000 English + 1,000 negatives**; validation **200 + 200**; locked test **200 + 200**. Model/DSP settings remain unchanged. English-only results establish no Tamil performance; English/Tamil application interface support is unchanged.

Return `metrics.json`, `data-audit.json` and `history.csv` after real training. The updated notebook also defaults to English only; Tamil can be explicitly enabled later with a new run name and balanced negative counts.
