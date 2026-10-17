"""Opt-in TensorFlow regression: recovery preserves weights and never reads test PCM.

Run: python -m ml.tests.check_speech_batchnorm
Synthetic inputs check numerical/statistical behavior, not speech accuracy.
"""
from pathlib import Path
import json
import uuid
from unittest.mock import patch

import numpy as np
import tensorflow as tf

from ml import speech_pipeline as speech


def main():
    root = Path('.local/ml-verification/speech') / ('bn-regression-' + uuid.uuid4().hex[:8])
    source, target = root / 'source', root / 'recovered'
    config = dict(speech.DEFAULT_SPEECH_CONFIG, run_name='source', smoke_only=True,
                  positive_recordings_per_language={s: 4 for s in speech.SPLITS},
                  negative_windows={s: 4 for s in speech.SPLITS}, batch_size=3, representative_windows=6)
    partitions = speech.synthetic_speech_data(config, root / 'pcm', source)
    norm = speech.fit_speech_normalization(partitions['train'], config)
    speech.speech_json(source / 'normalization.json', norm)
    inputs = tf.keras.Input((49, 40, 1))
    x = tf.keras.layers.Conv2D(2, 1, use_bias=False, kernel_initializer='ones')(inputs)
    x = tf.keras.layers.BatchNormalization()(x)
    x = tf.keras.layers.ReLU()(x)
    x = tf.keras.layers.Conv2D(2, 1, use_bias=False, kernel_initializer='ones')(x)
    x = tf.keras.layers.BatchNormalization()(x)
    x = tf.keras.layers.GlobalAveragePooling2D()(x)
    x = tf.keras.layers.Dropout(.5)(x)
    original = tf.keras.Model(inputs, tf.keras.layers.Dense(2, activation='softmax')(x))
    before = original.get_weights()
    trainable_before = [v.numpy().copy() for v in original.trainable_weights]
    real_dataset = speech.speech_dataset
    seen_splits = []

    def guarded_dataset(rows, *args, **kwargs):
        splits = {r['split'] for r in rows}
        assert 'test' not in splits, 'Recovery read a locked test waveform'
        seen_splits.append(splits)
        return real_dataset(rows, *args, **kwargs)

    with patch.object(speech, 'speech_dataset', side_effect=guarded_dataset):
        corrected, details = speech.recalibrate_speech_batchnorm(original, partitions['train'], config, norm)
        rebatched, _ = speech.recalibrate_speech_batchnorm(original, partitions['train'], dict(config, batch_size=5), norm)
        assert details['trainable_weights_unchanged']
        for a, b in zip(before, original.get_weights()):
            np.testing.assert_array_equal(a, b)
        for a, b in zip(trainable_before, corrected.trainable_weights):
            np.testing.assert_array_equal(a, b.numpy())
        for a, b in zip(corrected.get_weights(), rebatched.get_weights()):
            np.testing.assert_allclose(a, b, rtol=1e-5, atol=1e-6)
        # Expected first-layer moments are independent of EMA initialization and batch sizes.
        clean = np.concatenate([a.numpy() for a, _ in real_dataset(partitions['train'], config, norm)])
        first = next(l for l in corrected.layers if isinstance(l, tf.keras.layers.BatchNormalization))
        np.testing.assert_allclose(first.moving_mean.numpy(), np.repeat(clean.mean(dtype=np.float64), 2), atol=1e-6)
        np.testing.assert_allclose(first.moving_variance.numpy(), np.repeat(clean.var(dtype=np.float64), 2), atol=1e-6)
        original.save(source / 'selected.keras')
        original.save(source / 'last.keras')
        source_hashes = {n: speech.speech_sha(source / n) for n in ('selected.keras', 'last.keras', 'manifest.json', 'config.json')}
        winner, saved_norm, saved_config, saved_partitions = speech.recover_speech_run(source, target)
        assert source_hashes == {n: speech.speech_sha(source / n) for n in source_hashes}
        report = json.loads((target / 'batchnorm-recovery.json').read_text())
        assert len(report['candidates']) == 2 and not report['test_evaluated'] and not report['gradient_training']
        assert saved_norm == norm and saved_partitions == partitions
        assert seen_splits and all(s <= {'train', 'validation'} for s in seen_splits)
    exported = speech.export_speech(winner, saved_norm, saved_config, saved_partitions, target)
    assert exported['test_int8'] is None and not exported['locked_test_evaluated']
    assert not (target / 'locked-test-lock.json').exists()
    print('BATCHNORM NUMERICAL/IMMUTABILITY/RECOVERY/INT8 REGRESSION PASSED:', target)


if __name__ == '__main__':
    main()
