"""Opt-in synthetic pipeline exercise; never model-quality or board evidence.

Run from repo root using an isolated TensorFlow environment:
  python -m ml.tests.smoke_person
Downloads public ImageNet initialization if not already cached.
"""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".local/ml-verification"
os.environ.setdefault("KERAS_HOME", str(WORK / "keras-cache"))
os.environ.setdefault("TF_NUM_INTRAOP_THREADS", "2")
os.environ.setdefault("TF_NUM_INTEROP_THREADS", "2")

import numpy as np
from ml import person_pipeline as pipeline


def main():
    config = dict(pipeline.DEFAULT_CONFIG, run_name="synthetic-smoke-only", train_images=16,
                  validation_images=8, test_images=8, batch_size=4,
                  head_epochs=1, fine_tune_epochs=1, representative_images=8, smoke_only=True)
    run = WORK / config["run_name"]
    run.mkdir(parents=True, exist_ok=True)
    pipeline.write_json(run / "config.json", config)
    rng = np.random.default_rng(config["seed"])
    partitions = {}
    next_id = 0
    for split, count in [("train", 16), ("validation", 8), ("test", 8)]:
        rows = []
        for i in range(count):
            rgb = rng.integers(0, 256, (96, 96, 3), dtype=np.uint8)
            path = WORK / f"synthetic-{next_id}.rgb"
            rgb.tofile(path)
            rows.append({"image_id": next_id, "label": i % 2, "rgb_path": str(path), "split": split,
                         "source": "synthetic_random_pixels_no_real_world_meaning"})
            next_id += 1
        partitions[split] = rows
    pipeline.write_json(run / "manifest.json", partitions)
    model = pipeline.train_person(config, partitions, run)
    report = pipeline.export_person(model, config, partitions, run)
    assert report["status"] == "smoke_only_not_model_quality_evidence"
    assert report["test_int8"] is None and report["locked_test_evaluated"] is False
    # Exercise locked-test plumbing only on explicitly synthetic data.
    report = pipeline.export_person(model, config, partitions, run, evaluate_test=True)
    assert report["test_int8"]["count"] == 8
    assert report["hardware_tested"] is False
    assert (run / "export/person_model_data.h").exists()
    assert len(list((run / "export/fixtures").glob("*/input-int8.bin"))) == 4
    print("SYNTHETIC PIPELINE PASSED; NO MODEL QUALITY OR HARDWARE CLAIM:", pipeline.bundle_run(run))


if __name__ == "__main__":
    main()
