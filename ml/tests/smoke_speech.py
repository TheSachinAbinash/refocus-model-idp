"""Opt-in DSP/training/export verification; synthetic, never accuracy evidence."""
import os
from pathlib import Path
import wave

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".local/ml-verification/speech"
os.environ.setdefault("TF_NUM_INTRAOP_THREADS", "2")
os.environ.setdefault("TF_NUM_INTEROP_THREADS", "2")

import numpy as np
from ml import speech_pipeline as speech


def main():
    import tensorflow as tf

    config = dict(speech.DEFAULT_SPEECH_CONFIG, run_name="speech-synthetic-verification-01", smoke_only=True,
                  positive_recordings_per_language={"train": 12, "validation": 3, "test": 3},
                  negative_windows={"train": 24, "validation": 6, "test": 6}, batch_size=8, max_epochs=1, representative_windows=12)
    WORK.mkdir(parents=True, exist_ok=True)
    # DSP: silence must map to the floor; input shape must reflect 49 non-padded frames.
    silence = speech.raw_logmel(tf.zeros([1, 16000]), config).numpy()
    assert silence.shape == (1, 49, 40)
    np.testing.assert_allclose(silence, math_log_floor(config), rtol=0, atol=2e-6)
    # One-second 48kHz PCM16 sine verifies length/frequency after dataset resampling.
    path = WORK / "resample-tone.wav"
    tone = (np.sin(2 * np.pi * 1000 * np.arange(48000) / 48000) * 12000).astype("<i2")
    with wave.open(str(path), "wb") as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(48000)
        stream.writeframes(tone.tobytes())
    resampled, rate, channels = speech.read_audio_16k(path)
    assert (len(resampled), rate, channels) == (16000, 48000, 1)
    assert abs(np.argmax(np.abs(np.fft.rfft(resampled))) - 1000) <= 1
    crop, start = speech.positive_window(np.concatenate((np.zeros(16000), np.ones(16000) * .2)))
    assert start == 16000 and len(crop) == 16000
    run = WORK / config["run_name"]
    partitions = speech.synthetic_speech_data(config, WORK / "pcm", run)
    model, normalization = speech.train_speech(config, partitions, run)
    report = speech.export_speech(model, normalization, config, partitions, run)
    assert report["status"] == "smoke_only_not_model_quality_evidence"
    assert report["test_int8"] is None and report["locked_test_evaluated"] is False
    assert report["validation_int8"]["shared_negative_count"] == 6
    report = speech.export_speech(model, normalization, config, partitions, run, evaluate_test=True)
    assert report["test_int8"]["English"]["binary"]["count"] == 9
    assert report["hardware_tested"] is False
    assert (run / "export/mel-weights-f32le.bin").stat().st_size == 257 * 40 * 4
    assert (run / "export/hann480-f32le.bin").stat().st_size == 480 * 4
    assert len(list((run / "export/fixtures").glob("train-*/input-int8.bin"))) == 3
    assert (run / "export/speech_model_data.h").exists()
    print("SYNTHETIC SPEECH PIPELINE PASSED; NO ACCURACY/HARDWARE EVIDENCE:", speech.bundle_speech_run(run))


def math_log_floor(config):
    import math
    return math.log(config["log_floor"])


if __name__ == "__main__":
    main()
