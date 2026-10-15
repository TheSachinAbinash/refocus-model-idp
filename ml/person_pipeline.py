"""Standalone person-presence baseline, embedded in the uploadable Colab notebook.

No application, account, fixture, or hardware dependencies. Heavy imports are lazy
so partition/evaluation safeguards can be verified without installing TensorFlow.
"""

import concurrent.futures
import hashlib
import io
import json
import math
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import time
import urllib.request
import zipfile


DEFAULT_CONFIG = {
    "run_name": "person-coco2017-baseline-01",
    "seed": 20261015,
    "train_images": 6000,
    "validation_images": 1000,
    "test_images": 1000,
    "person_bbox_fraction": 0.005,
    "image_size": 96,
    "alpha": 0.25,
    "batch_size": 32,
    "head_epochs": 3,
    "fine_tune_epochs": 7,
    "head_learning_rate": 0.001,
    "fine_tune_learning_rate": 0.0001,
    "dropout": 0.2,
    "patience": 4,
    "representative_images": 256,
    "uncertainty_margin": 0.1,
    "model_size_objective_bytes": 500000,
    "download_workers": 8,
    "smoke_only": False,
}

ANNOTATIONS_URL = "http://images.cocodataset.org/annotations/annotations_trainval2017.zip"
ANNOTATIONS_SHA256 = "113a836d90195ee1f884e704da6304dfaaecff1f023f49b6ca93c4aaae470268"
LABELS = ["non_person", "person"]


def write_json(path, value):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def validate_config(config):
    if not config["run_name"] or any(c not in "abcdefghijklmnopqrstuvwxyz0123456789-_" for c in config["run_name"]):
        raise ValueError("Use a lowercase run_name containing only letters, digits, - and _.")
    for name in ("train_images", "validation_images", "test_images"):
        if config[name] < 2 or config[name] % 2:
            raise ValueError(f"{name} must be positive, even, and at least two.")
    if config["image_size"] != 96 or config["alpha"] != 0.25:
        raise ValueError("This baseline contract is 96x96 RGB, MobileNetV1 alpha=0.25.")
    if not 0 < config["person_bbox_fraction"] < 1:
        raise ValueError("Invalid person bbox threshold.")
    for name in ("batch_size", "head_epochs", "fine_tune_epochs", "patience", "download_workers"):
        if config[name] < 1:
            raise ValueError(f"{name} must be >= 1.")
    if config["representative_images"] < 2:
        raise ValueError("INT8 representative data must include both classes.")
    if not 0 <= config["uncertainty_margin"] < 0.5:
        raise ValueError("Invalid uncertainty margin.")


def rank_key(seed, value):
    return hashlib.sha256(f"{seed}:{value}".encode()).hexdigest()


def rows_from_coco(document, source, min_fraction):
    """Positive iff any annotated person bbox occupies > min_fraction of image.

    This deliberately uses bbox width*height, NOT segmentation-mask `area`.
    Crowd annotations are included. Tiny/absent annotations are task-negatives.
    """
    person_ids = {c["id"] for c in document["categories"] if c["name"] == "person"}
    if len(person_ids) != 1:
        raise ValueError("Expected exactly one person category.")
    images = {x["id"]: x for x in document["images"]}
    positive = set()
    for annotation in document["annotations"]:
        if annotation["category_id"] not in person_ids:
            continue
        image = images[annotation["image_id"]]
        box = annotation["bbox"]
        if max(0, box[2]) * max(0, box[3]) > min_fraction * image["width"] * image["height"]:
            positive.add(image["id"])
    licenses = {x["id"]: x for x in document.get("licenses", [])}
    return [
        {
            "image_id": image_id, "source": source,
            "label": int(image_id in positive), "file_name": image["file_name"],
            "width": image["width"], "height": image["height"],
            "source_url": f"http://images.cocodataset.org/{source}/{image['file_name']}",
            "flickr_url": image.get("flickr_url"),
            "license": licenses.get(image.get("license"), {"id": image.get("license")}),
        }
        for image_id, image in sorted(images.items())
    ]


def balanced_take(rows, count, seed):
    chosen, rest = [], []
    for label in (0, 1):
        pool = sorted((r for r in rows if r["label"] == label), key=lambda r: rank_key(seed, r["image_id"]))
        if len(pool) < count // 2:
            raise ValueError(f"Insufficient class {label} examples for requested subset.")
        chosen.extend(pool[:count // 2])
        rest.extend(pool[count // 2:])
    return sorted(chosen, key=lambda r: r["image_id"]), rest


def make_partitions(train_rows, val_rows, config):
    train, _ = balanced_take(train_rows, config["train_images"], config["seed"])
    validation, remaining = balanced_take(val_rows, config["validation_images"], config["seed"])
    test, _ = balanced_take(remaining, config["test_images"], config["seed"])
    partitions = {"train": train, "validation": validation, "test": test}
    seen = set()
    for split, rows in partitions.items():
        for row in rows:
            if row["image_id"] in seen:
                raise ValueError("COCO image ID overlaps partitions.")
            seen.add(row["image_id"])
            row["split"] = split
    return partitions


def fetch(url, target, expected_sha256=None):
    """Atomic download. No certificate bypass or alternate unverified mirror."""
    target = Path(target)
    if target.exists() and (expected_sha256 is None or sha256_file(target) == expected_sha256):
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".part")
    last_error = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as response, partial.open("wb") as out:
                shutil.copyfileobj(response, out)
            if expected_sha256 and sha256_file(partial) != expected_sha256:
                raise ValueError("Archive SHA-256 mismatch; refusing to use it.")
            partial.replace(target)
            return target
        except Exception as error:
            last_error = error
            time.sleep(attempt + 1)
    raise RuntimeError(f"Download failed: {url}. See ml/README.md manual-data fallback. {last_error}")


def deduplicate(partitions):
    """Keep first exact source/RGB duplicate; never move images across splits."""
    seen = {"source_sha256": {}, "rgb_sha256": {}}
    clean = {split: [] for split in partitions}
    removed = []
    for split, rows in partitions.items():
        for row in rows:
            matches = [seen[key][row[key]] for key in seen if row[key] in seen[key]]
            if matches:
                if any(prior["label"] != row["label"] for prior in matches):
                    raise ValueError("Duplicate images have conflicting labels; inspect source annotations.")
                removed.append({"split": split, "image_id": row["image_id"], "duplicate_of": matches[0]["image_id"]})
            else:
                clean[split].append(row)
            # Record dropped items too, so duplicate chains cannot bridge partitions.
            for key in seen:
                seen[key][row[key]] = row
    for split, rows in clean.items():
        if {row["label"] for row in rows} != {0, 1}:
            raise ValueError(f"Deduplication left {split} without both classes.")
    return clean, removed


def prepare_data(config, data_dir, run_dir, annotations_path=None, local_images=None):
    from PIL import Image

    validate_config(config)
    data_dir, run_dir = Path(data_dir), Path(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)
    config_file = run_dir / "config.json"
    if config_file.exists() and json.loads(config_file.read_text()) != config:
        raise ValueError("Existing run has different settings; choose a new run_name.")
    write_json(config_file, config)
    archive = Path(annotations_path) if annotations_path else fetch(
        ANNOTATIONS_URL, data_dir / "annotations_trainval2017.zip", ANNOTATIONS_SHA256
    )
    if sha256_file(archive) != ANNOTATIONS_SHA256:
        raise ValueError("Unexpected annotation archive; expected official COCO2017 train/val ZIP.")
    with zipfile.ZipFile(archive) as zipped:
        def load(source):
            with zipped.open(f"annotations/instances_{source}.json") as stream:
                return rows_from_coco(json.load(stream), source, config["person_bbox_fraction"])
        partitions = make_partitions(load("train2017"), load("val2017"), config)
    write_json(run_dir / "selected-before-download.json", partitions)
    flat = [row for rows in partitions.values() for row in rows]
    cache = data_dir / f"rgb-{config['image_size']}-pillow-bilinear"
    cache.mkdir(parents=True, exist_ok=True)

    def cache_one(row):
        rgb_file = cache / f"{row['source']}-{row['image_id']:012d}.rgb"
        metadata_file = rgb_file.with_suffix(".json")
        if rgb_file.exists() and metadata_file.exists():
            meta = json.loads(metadata_file.read_text())
            if rgb_file.stat().st_size == 96 * 96 * 3 and sha256_file(rgb_file) == meta["rgb_sha256"]:
                row.update(meta)
                row["rgb_path"] = str(rgb_file)
                return
        if local_images:
            source_file = Path(local_images) / row["source"] / row["file_name"]
            raw = source_file.read_bytes()
        else:
            # Bounded concurrency, retry transient host errors; do not skip failed examples.
            raw = None
            for attempt in range(3):
                try:
                    with urllib.request.urlopen(row["source_url"], timeout=45) as response:
                        raw = response.read()
                    break
                except Exception:
                    if attempt == 2:
                        raise
                    time.sleep(attempt + 1)
        with Image.open(io.BytesIO(raw)) as image:
            if image.size != (row["width"], row["height"]):
                raise ValueError(f"Unexpected source dimensions for {row['image_id']}")
            rgb = image.convert("RGB").resize((96, 96), Image.Resampling.BILINEAR).tobytes()
        meta = {"source_sha256": hashlib.sha256(raw).hexdigest(), "rgb_sha256": hashlib.sha256(rgb).hexdigest()}
        rgb_file.write_bytes(rgb)
        write_json(metadata_file, meta)
        row.update(meta)
        row["rgb_path"] = str(rgb_file)

    with concurrent.futures.ThreadPoolExecutor(max_workers=config["download_workers"]) as pool:
        for index, _ in enumerate(pool.map(cache_one, flat), 1):
            if index % 250 == 0 or index == len(flat):
                print(f"Cached {index}/{len(flat)}", flush=True)
    partitions, removed = deduplicate(partitions)
    manifest = run_dir / "manifest.json"
    write_json(manifest, partitions)
    write_json(run_dir / "data-audit.json", {
        "annotations_sha256": sha256_file(archive), "manifest_sha256": sha256_file(manifest),
        "removed_exact_duplicates": removed,
        "counts": {s: {LABELS[y]: sum(r["label"] == y for r in rows) for y in (0, 1)} for s, rows in partitions.items()},
        "identity_disjoint": False, "note": "COCO image IDs and exact source/resized bytes audited; identities/near-duplicates unknown.",
    })
    print(json.loads((run_dir / "data-audit.json").read_text())["counts"])
    return partitions


def dataset(rows, config, training=False):
    import tensorflow as tf

    ds = tf.data.Dataset.from_tensor_slices(([r["rgb_path"] for r in rows], [r["label"] for r in rows]))
    def decode(path, label):
        image = tf.reshape(tf.io.decode_raw(tf.io.read_file(path), tf.uint8), (96, 96, 3))
        return tf.cast(image, tf.float32) / 127.5 - 1.0, label
    ds = ds.map(decode, num_parallel_calls=tf.data.AUTOTUNE)
    if training:
        ds = ds.shuffle(len(rows), seed=config["seed"], reshuffle_each_iteration=True)
        def augment(image, label):
            image = tf.image.random_flip_left_right(image)
            image = tf.image.random_brightness(image, max_delta=0.1)
            image = tf.image.random_contrast(image, lower=0.9, upper=1.1)
            return tf.clip_by_value(image, -1.0, 1.0), label
        ds = ds.map(augment, num_parallel_calls=tf.data.AUTOTUNE)
    return ds.batch(config["batch_size"]).prefetch(tf.data.AUTOTUNE)


def check_run_inputs(config, partitions, run_dir):
    validate_config(config)
    run_dir = Path(run_dir)
    if json.loads((run_dir / "config.json").read_text()) != config:
        raise ValueError("Settings changed after preparation; choose a new run_name and prepare again.")
    if json.loads((run_dir / "manifest.json").read_text()) != partitions:
        raise ValueError("Partitions changed after audit; prepare a new run.")


def train_person(config, partitions, run_dir):
    import tensorflow as tf

    run_dir = Path(run_dir)
    check_run_inputs(config, partitions, run_dir)
    tf.keras.utils.set_random_seed(config["seed"])
    tf.config.experimental.enable_op_determinism()
    if not tf.config.list_physical_devices("GPU"):
        print("No GPU assigned. Select a GPU runtime or run smoke settings only; free GPU is not guaranteed.")
    write_json(run_dir / "environment.json", {
        "python": sys.version, "tensorflow": tf.__version__, "keras": tf.keras.__version__,
        "platform": platform.platform(), "devices": [str(d) for d in tf.config.list_physical_devices()],
    })
    (run_dir / "pip-freeze.txt").write_text(subprocess.check_output([sys.executable, "-m", "pip", "freeze"], text=True))
    base = tf.keras.applications.MobileNet(
        input_shape=(96, 96, 3), alpha=config["alpha"], include_top=False, weights="imagenet",
    )
    # Keras uses its 224-resolution ImageNet weights for this fully convolutional 96px input.
    # Preserve the actual downloaded public initialization weights as a digest.
    base.save_weights(run_dir / "initialization.weights.h5")
    initialization_sha = sha256_file(run_dir / "initialization.weights.h5")
    (run_dir / "initialization.weights.h5").unlink()
    write_json(run_dir / "initialization.json", {"source": "Keras MobileNetV1 ImageNet alpha=0.25 no-top", "weights_sha256": initialization_sha})
    inputs = tf.keras.Input((96, 96, 3), name="normalized_rgb")
    base.trainable = False
    x = base(inputs, training=False)  # Frozen BN statistics during both training phases.
    x = tf.keras.layers.GlobalAveragePooling2D()(x)
    x = tf.keras.layers.Dropout(config["dropout"])(x)
    outputs = tf.keras.layers.Dense(2, activation="softmax", name="presence_scores")(x)
    model = tf.keras.Model(inputs, outputs)
    train_ds = dataset(partitions["train"], config, training=True)
    val_ds = dataset(partitions["validation"], config)

    def fit_stage(name, epochs, learning_rate):
        model.compile(optimizer=tf.keras.optimizers.Adam(learning_rate), loss="sparse_categorical_crossentropy", metrics=["accuracy"])
        model.fit(train_ds, validation_data=val_ds, epochs=epochs, shuffle=False, callbacks=[
            tf.keras.callbacks.ModelCheckpoint(str(run_dir / f"{name}-best.keras"), monitor="val_loss", save_best_only=True),
            tf.keras.callbacks.ModelCheckpoint(str(run_dir / f"{name}-last.keras")),
            tf.keras.callbacks.CSVLogger(str(run_dir / f"{name}-history.csv")),
            tf.keras.callbacks.EarlyStopping(monitor="val_loss", patience=config["patience"], restore_best_weights=True),
            tf.keras.callbacks.TerminateOnNaN(),
        ])

    fit_stage("head", config["head_epochs"], config["head_learning_rate"])
    # Capture the head candidate; a fine-tuning regression must not replace it automatically.
    head_loss = float(model.evaluate(val_ds, verbose=0)[0])
    base.trainable = True
    for layer in base.layers:
        if isinstance(layer, tf.keras.layers.BatchNormalization):
            layer.trainable = False
    fit_stage("fine", config["fine_tune_epochs"], config["fine_tune_learning_rate"])
    fine_loss = float(model.evaluate(val_ds, verbose=0)[0])
    if not all(map(math.isfinite, [head_loss, fine_loss])):
        raise ValueError("Non-finite validation loss; no export is allowed.")
    stage = "head" if head_loss <= fine_loss else "fine"
    model = tf.keras.models.load_model(run_dir / f"{stage}-best.keras")
    model.save(run_dir / "selected.keras")
    write_json(run_dir / "selection.json", {"criterion": "minimum validation loss", "head_loss": head_loss, "fine_loss": fine_loss, "selected": stage})
    return model


def binary_metrics(labels, scores, threshold):
    if len(labels) != len(scores) or not labels:
        raise ValueError("Expected paired nonempty labels/scores.")
    tp = sum(y == 1 and p >= threshold for y, p in zip(labels, scores))
    tn = sum(y == 0 and p < threshold for y, p in zip(labels, scores))
    fp = sum(y == 0 and p >= threshold for y, p in zip(labels, scores))
    fn = sum(y == 1 and p < threshold for y, p in zip(labels, scores))
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    return {"tp": tp, "tn": tn, "fp": fp, "fn": fn, "count": len(labels),
            "accuracy": (tp + tn) / len(labels), "precision": precision, "recall": recall,
            "f1": 2 * precision * recall / (precision + recall) if precision + recall else 0.0}


def choose_threshold(labels, scores):
    if set(labels) != {0, 1}:
        raise ValueError("Threshold calibration requires both validation classes.")
    # Validation-only F1; deterministic tie break favors threshold nearest 0.5.
    candidates = [i / 100 for i in range(5, 96)]
    return max(candidates, key=lambda t: (binary_metrics(labels, scores, t)["f1"], -abs(t - 0.5)))


def selective_metrics(labels, scores, low, high):
    pairs = [(y, p) for y, p in zip(labels, scores) if p <= low or p >= high]
    decided = binary_metrics([y for y, _ in pairs], [p for _, p in pairs], high) if pairs else None
    return {"uncertain": len(labels) - len(pairs), "coverage": len(pairs) / len(labels), "decided_only": decided}


def export_person(model, config, partitions, run_dir, evaluate_test=False):
    import numpy as np
    import tensorflow as tf

    run_dir = Path(run_dir)
    check_run_inputs(config, partitions, run_dir)
    export_dir = run_dir / "export"
    export_dir.mkdir(exist_ok=True)
    # Use Keras' inference export: directly saving the training object can leave
    # uninitialized READ_VARIABLE nodes in the TFLite calibration graph.
    model.export(str(run_dir / "saved_model"), format="tf_saved_model", verbose=False,
                 input_signature=[tf.TensorSpec([1, 96, 96, 3], tf.float32, name="normalized_rgb")])
    representative, _ = balanced_take(partitions["train"], min(config["representative_images"] // 2 * 2, min(sum(r["label"] == y for r in partitions["train"]) for y in (0, 1)) * 2), config["seed"])
    def input_float(row):
        return np.fromfile(row["rgb_path"], dtype=np.uint8).reshape(1, 96, 96, 3).astype(np.float32) / 127.5 - 1.0
    def representative_dataset():
        for row in representative:
            yield [input_float(row)]
    converter = tf.lite.TFLiteConverter.from_saved_model(str(run_dir / "saved_model"))
    converter.optimizations = [tf.lite.Optimize.DEFAULT]
    converter.representative_dataset = representative_dataset
    converter.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
    converter.inference_input_type = tf.int8
    converter.inference_output_type = tf.int8
    blob = converter.convert()  # Fail rather than silently export a float/hybrid model.
    model_file = export_dir / "person-int8.tflite"
    model_file.write_bytes(blob)
    interpreter = tf.lite.Interpreter(model_content=blob, num_threads=1)
    interpreter.allocate_tensors()
    input_info, output_info = interpreter.get_input_details()[0], interpreter.get_output_details()[0]
    assert input_info["dtype"] == np.int8 and output_info["dtype"] == np.int8
    assert input_info["shape"].tolist() == [1, 96, 96, 3]
    assert output_info["shape"].tolist() == [1, 2]
    input_scale, input_zero = input_info["quantization"]
    output_scale, output_zero = output_info["quantization"]
    if input_scale <= 0 or output_scale <= 0:
        raise ValueError("Invalid per-tensor I/O quantization.")

    def quantize(image):
        # Explicit ties-to-even reference; firmware must match fixture bytes.
        return np.clip(np.rint(image / input_scale + input_zero), -128, 127).astype(np.int8)
    def predict_int8(rows):
        scores = []
        for row in rows:
            interpreter.set_tensor(input_info["index"], quantize(input_float(row)))
            interpreter.invoke()
            output = interpreter.get_tensor(output_info["index"]).astype(np.float32)
            scores.append(float((output[0, 1] - output_zero) * output_scale))
        return scores
    validation = partitions["validation"]
    validation_labels = [r["label"] for r in validation]
    val_int8 = predict_int8(validation)
    threshold = choose_threshold(validation_labels, val_int8)
    low, high = max(0, threshold - config["uncertainty_margin"]), min(1, threshold + config["uncertainty_margin"])
    # Test labels/scores never enter model selection, representative data, or threshold tuning.
    test = partitions["test"] if evaluate_test else []
    test_labels = [r["label"] for r in test]
    test_lock = run_dir / "locked-test-lock.json"
    if evaluate_test:
        identity = {"model_sha256": sha256_file(model_file), "manifest_sha256": sha256_file(run_dir / "manifest.json")}
        if test_lock.exists() and json.loads(test_lock.read_text()) != identity:
            raise ValueError("The locked test was already exposed for a different model/manifest in this run.")
        write_json(test_lock, identity)
    test_int8 = predict_int8(test)
    val_float = model.predict(dataset(validation, config), verbose=0)[:, 1].tolist()
    test_float = model.predict(dataset(test, config), verbose=0)[:, 1].tolist() if test else []
    float_threshold = choose_threshold(validation_labels, val_float)
    report = {
        "status": "smoke_only_not_model_quality_evidence" if config["smoke_only"] else "dataset_evaluation_only",
        "locked_test_evaluated": evaluate_test,
        "validation_int8": binary_metrics(validation_labels, val_int8, threshold),
        "validation_float": binary_metrics(validation_labels, val_float, float_threshold),
        "validation_selective_int8": selective_metrics(validation_labels, val_int8, low, high),
        "test_int8": binary_metrics(test_labels, test_int8, threshold) if test else None,
        "test_float": binary_metrics(test_labels, test_float, float_threshold) if test else None,
        "thresholds": {"int8": threshold, "float": float_threshold, "selected_on": "validation only", "uncertain_low": low, "uncertain_high": high},
        "test_selective_int8": selective_metrics(test_labels, test_int8, low, high) if test else None,
        "validation_float_int8_mean_absolute_score_difference": float(np.mean(np.abs(np.array(val_float) - np.array(val_int8)))),
        "test_float_int8_mean_absolute_score_difference": float(np.mean(np.abs(np.array(test_float) - np.array(test_int8)))) if test else None,
        "model_bytes": len(blob), "size_objective_met": len(blob) <= config["model_size_objective_bytes"],
        "model_sha256": sha256_file(model_file), "hardware_tested": False, "clinical_validation": False,
    }
    write_json(export_dir / "metrics.json", report)
    write_json(export_dir / "predictions.json", {
        split: [{"image_id": r["image_id"], "label": r["label"], "int8_person_score": score, "float_person_score": fscore} for r, score, fscore in zip(rows, scores, fscores)]
        for split, rows, scores, fscores in [("validation", validation, val_int8, val_float), ("test", test, test_int8, test_float)]
    })
    def tensor_info(info):
        return {"name": info["name"], "shape": info["shape"].tolist(), "dtype": str(info["dtype"].__name__),
                "scale": float(info["quantization"][0]), "zero_point": int(info["quantization"][1])}
    contract = {
        "schema_version": 1, "model_version": config["run_name"], "model_sha256": report["model_sha256"],
        "task": "annotated_person_bbox_presence", "label_order": LABELS, "person_score_index": 1,
        "input": tensor_info(input_info), "output": tensor_info(output_info),
        "preprocessing": {"version": "rgb96-pillow-bilinear-v1", "decode": "Pillow RGB; no EXIF transpose",
                          "resize": "Pillow BILINEAR stretch to 96x96, no crop, uint8 RGB interleaved NHWC",
                          "normalize": "float32(pixel)/127.5 - 1", "quantize": "clip(round_ties_to_even(normalized/scale + zero_point), -128, 127)"},
        "scores": "Dequantized softmax scores; do not apply softmax again. Not calibrated confidence.",
        "thresholds": report["thresholds"], "decision": "person if score >= uncertain_high; non_person if score <= uncertain_low; otherwise uncertain",
        "dataset": "COCO2017 derived subset; bbox width*height / image width*height > configured threshold; includes crowd",
        "person_bbox_fraction": config["person_bbox_fraction"],
        "microcontroller_status": "UNVERIFIED: firmware must measure operator support, tensor arena, capture/DSP/Wi-Fi heap, flash and timings",
    }
    write_json(export_dir / "model-contract.json", contract)
    lines = [", ".join(f"0x{b:02x}" for b in blob[i:i + 16]) + "," for i in range(0, len(blob), 16)]
    (export_dir / "person_model_data.h").write_text(
        "#pragma once\n// Generated INT8 model. Compile in exactly one translation unit.\nalignas(16) const unsigned char g_person_model[] = {\n"
        + "\n".join(lines) + f"\n}};\nconst unsigned int g_person_model_len = {len(blob)};\n", encoding="utf-8")
    # Train-only numerical fixtures; test images stay out of firmware tuning.
    fixture_count = min(4, min(sum(r["label"] == y for r in partitions["train"]) for y in (0, 1)) * 2)
    fixtures, _ = balanced_take(partitions["train"], fixture_count, config["seed"])
    for row in fixtures:
        fixture_dir = export_dir / "fixtures" / str(row["image_id"])
        fixture_dir.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(row["rgb_path"], fixture_dir / "input-rgb96.bin")
        image = input_float(row)
        encoded = quantize(image)
        encoded.tofile(fixture_dir / "input-int8.bin")
        interpreter.set_tensor(input_info["index"], encoded)
        interpreter.invoke()
        output = interpreter.get_tensor(output_info["index"])
        write_json(fixture_dir / "reference.json", {"source": row, "int8_output": output.tolist(),
            "dequantized_output": ((output.astype(np.float32) - output_zero) * output_scale).tolist(),
            "float_output": model(image, training=False).numpy().tolist(),
            "rgb_sha256": sha256_file(fixture_dir / "input-rgb96.bin"), "int8_sha256": sha256_file(fixture_dir / "input-int8.bin")})
    write_json(export_dir / "operator-inventory.json", {
        "diagnostic_only": True,
        "operators": sorted({x["op_name"] for x in interpreter._get_ops_details()}),
        "note": "Desktop interpreter diagnostic uses private API; not proof of TFLM or Arduino support.",
    })
    print(json.dumps(report, indent=2))
    return report


def bundle_run(run_dir):
    run_dir = Path(run_dir)
    # Exclude dataset cache/recordings and avoid adding an archive to itself.
    return shutil.make_archive(str(run_dir.parent / (run_dir.name + "-evidence")), "zip", root_dir=run_dir)
