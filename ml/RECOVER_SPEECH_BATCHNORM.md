# Recover the English speech run without retraining

**Completed-run note, 17 October:** The owner has completed this recovery and the frozen held-out test. Do not rerun recovery or tune this candidate against that exposed test. The instructions below preserve the recovery procedure for the research record. See [VALIDATION.md](VALIDATION.md) for final results and artifact identity.

The supplied `speech-en-baseline-01` validation report predicts every clip as speech at its chosen threshold, with every clip inside the uncertainty band. Do not freeze that export or open its test set. The float model also fails, so INT8 conversion is not the main cause.

Local diagnosis used the owner's archived checkpoints and original train/validation recordings, verifying source and PCM hashes. Recomputing BatchNorm population statistics from **clean training inputs only**, with every trainable weight unchanged, recovered useful validation predictions. The selected checkpoint reached 87.0% validation accuracy/F1 0.881; the last checkpoint reached 93.2%/F1 0.938, each at its validation-selected threshold. These are diagnostic float results, not held-out or hardware evidence. BatchNorm's stored moving statistics differ from its training-batch statistics; see the [official Keras behavior](https://keras.io/api/layers/normalization_layers/batch_normalization/).

The recovery function compares just these two existing checkpoints using validation cross-entropy, then exports a separate candidate. It does not perform another gradient-training run. It preserves the source run and requires the original PCM cache; completed datasets are reused. Keep `EVALUATE_LOCKED_TEST=False`.

## In your existing Colab notebook

1. Stop any running cell. Keep the current runtime and data cache. Add **one new code cell immediately above “Strict INT8 export and validation”**, after training and the first checkpoint-download cell. Do not rerun preparation or training.
2. Paste the following into that cell. Run it and upload the updated **`speech_pipeline.py`** from this repository's `ml` folder.

```python
from google.colab import files
uploaded = files.upload()
exec(uploaded['speech_pipeline.py'].decode('utf-8'))

SOURCE_RUN_DIR = RUN_ROOT / 'speech-en-baseline-01'
RUN_DIR = RUN_ROOT / 'speech-en-bn-recovery-01'
model, normalization, CONFIG, partitions = recover_speech_run(SOURCE_RUN_DIR, RUN_DIR)
EVALUATE_LOCKED_TEST = False
print('Recovered candidate:', RUN_DIR)
```

3. Run the existing **Strict INT8 export and validation** cell, then the **Download evidence and stop** cell. Do not rerun earlier settings, embedded pipeline source, preparation or training cells: they would reset your recovered variables or replace the candidate.
4. Return the new evidence ZIP, or its `export/metrics.json` and `batchnorm-recovery.json`, for review before evaluating the held-out test.

If the recovery directory already exists, use a fresh suffix such as `speech-en-bn-recovery-02`; do not delete or overwrite prior evidence. If the runtime has reset, checkpoints alone are insufficient because the PCM cache also needs restoring/preparing. Do not blindly rerun this cell against missing caches. The recovery refuses source runs whose test has already been exposed.

English only remains the model scope. Tamil UI support is unchanged. Board DSP, memory, timing and actual microphone performance remain separate checks.
