import copy
import json
from pathlib import Path
import tempfile
import unittest

from ml import person_pipeline as pipeline
from scripts.build_ml_notebooks import build


class DataAndEvidenceTests(unittest.TestCase):
    def test_bbox_rule_not_segmentation_area_and_strict_boundary(self):
        document = {
            "categories": [{"id": 1, "name": "person"}, {"id": 2, "name": "cat"}],
            "images": [{"id": i, "width": 100, "height": 100, "file_name": f"{i}.jpg"} for i in range(5)],
            "annotations": [
                {"category_id": 1, "image_id": 0, "bbox": [0, 0, 5, 10], "area": 9999},
                {"category_id": 1, "image_id": 1, "bbox": [0, 0, 6, 10], "area": 1},
                {"category_id": 2, "image_id": 2, "bbox": [0, 0, 100, 100]},
                {"category_id": 1, "image_id": 3, "bbox": [0, 0, 100, 100], "iscrowd": 1},
            ],
        }
        self.assertEqual([r["label"] for r in pipeline.rows_from_coco(document, "train2017", .005)], [0, 1, 0, 1, 0])

    def test_seeded_partitions_are_disjoint_balanced_and_order_independent(self):
        config = dict(pipeline.DEFAULT_CONFIG, train_images=12, validation_images=6, test_images=6)
        train = [{"image_id": i, "label": i % 2} for i in range(40)]
        val = [{"image_id": i, "label": i % 2} for i in range(100, 140)]
        a = pipeline.make_partitions(copy.deepcopy(train), copy.deepcopy(val), config)
        b = pipeline.make_partitions(copy.deepcopy(train[::-1]), copy.deepcopy(val[::-1]), config)
        self.assertEqual(a, b)
        sets = [set(r["image_id"] for r in rows) for rows in a.values()]
        self.assertEqual(sum(map(len, sets)), len(set.union(*sets)))
        for rows in a.values():
            self.assertEqual(sum(r["label"] for r in rows), len(rows) // 2)

    def test_overlapping_upstream_ids_and_insufficient_classes_fail(self):
        config = dict(pipeline.DEFAULT_CONFIG, train_images=4, validation_images=2, test_images=2)
        rows = [{"image_id": i, "label": i % 2} for i in range(8)]
        with self.assertRaises(ValueError):
            pipeline.make_partitions(copy.deepcopy(rows), copy.deepcopy(rows), config)
        with self.assertRaises(ValueError):
            pipeline.balanced_take([{"image_id": 1, "label": 0}], 2, 1)

    def test_distinct_originals_with_identical_resized_input_cannot_leak(self):
        def row(i, label, source, rgb):
            return dict(image_id=i, label=label, source_sha256=source, rgb_sha256=rgb)
        partitions = {
            "train": [row(1, 0, "a", "a"), row(2, 1, "b", "b")],
            "validation": [row(3, 0, "c", "a"), row(4, 0, "d", "d"), row(5, 1, "e", "e")],
            "test": [row(6, 0, "f", "f"), row(7, 1, "g", "g")],
        }
        clean, removed = pipeline.deduplicate(partitions)
        self.assertEqual([r["image_id"] for r in clean["validation"]], [4, 5])
        self.assertEqual(removed, [{"split": "validation", "image_id": 3, "duplicate_of": 1}])
        partitions["validation"][0]["label"] = 1
        with self.assertRaisesRegex(ValueError, "conflicting labels"):
            pipeline.deduplicate(partitions)

    def test_validation_threshold_and_uncertain_samples_are_accounted_for(self):
        labels, scores = [0, 0, 1, 1], [.1, .4, .6, .9]
        threshold = pipeline.choose_threshold(labels, scores)
        self.assertEqual(threshold, .5)
        self.assertEqual(pipeline.binary_metrics(labels, scores, threshold)["f1"], 1)
        selective = pipeline.selective_metrics(labels, scores, .3, .7)
        self.assertEqual(selective["coverage"], .5)
        self.assertEqual(selective["uncertain"], 2)
        self.assertEqual(selective["decided_only"]["count"], 2)
        with self.assertRaises(ValueError):
            pipeline.choose_threshold([1], [.9])

    def test_changed_settings_or_manifest_cannot_silently_reuse_a_run(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            config = dict(pipeline.DEFAULT_CONFIG)
            partitions = {"train": [{"image_id": 1, "label": 1}]}
            pipeline.write_json(root / "config.json", config)
            pipeline.write_json(root / "manifest.json", partitions)
            pipeline.check_run_inputs(config, partitions, root)
            with self.assertRaisesRegex(ValueError, "Settings changed"):
                pipeline.check_run_inputs(dict(config, batch_size=8), partitions, root)
            with self.assertRaisesRegex(ValueError, "Partitions changed"):
                pipeline.check_run_inputs(config, {"train": []}, root)

    def test_evidence_zip_does_not_include_dataset_cache_or_itself(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            run = root / "run"
            run.mkdir()
            (run / "config.json").write_text("{}")
            (root / "dataset-secret.bin").write_bytes(b"not a run artifact")
            archive = pipeline.bundle_run(run)
            pipeline.bundle_run(run)
            import zipfile
            with zipfile.ZipFile(archive) as zipped:
                self.assertEqual(zipped.namelist(), ["config.json"])

    def test_notebook_contains_current_source_valid_python_and_no_outputs(self):
        notebook = build()
        root = Path(__file__).resolve().parents[2]
        self.assertEqual(json.loads((root / "ml/notebooks/01_person_presence_colab.ipynb").read_text(encoding="utf-8")), notebook)
        source = (root / "ml/person_pipeline.py").read_text(encoding="utf-8")
        self.assertIn(source, ["".join(c["source"]) for c in notebook["cells"]])
        for cell in notebook["cells"]:
            if cell["cell_type"] == "code":
                self.assertEqual(cell["outputs"], [])
                self.assertIsNone(cell["execution_count"])
                python = "".join(line for line in cell["source"] if not line.startswith("%"))
                compile(python, "notebook-cell", "exec")


if __name__ == "__main__":
    unittest.main()
