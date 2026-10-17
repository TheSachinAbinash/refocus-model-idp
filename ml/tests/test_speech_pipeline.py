import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from ml import speech_pipeline as speech
from scripts.build_ml_notebooks import build_speech


class SpeechSafeguardTests(unittest.TestCase):
    def test_batchnorm_recovery_rejects_nontraining_inputs_before_tensorflow(self):
        for rows in ([], [{"split": "validation"}], [{"split": "test"}]):
            with self.assertRaisesRegex(ValueError, "training-only"):
                speech.recalibrate_speech_batchnorm(None, rows, {}, {})

    def test_recovery_rejects_exposed_test_and_existing_target(self):
        with tempfile.TemporaryDirectory() as directory:
            source, target = Path(directory) / "source", Path(directory) / "target"
            source.mkdir()
            (source / "locked-test-lock.json").write_text("{}")
            with self.assertRaisesRegex(ValueError, "already exposed"):
                speech.recover_speech_run(source, target)
            (source / "locked-test-lock.json").unlink()
            target.mkdir()
            with self.assertRaisesRegex(ValueError, "already exists"):
                speech.recover_speech_run(source, target)

    def test_english_only_reuses_complete_archives_without_contacting_tamil(self):
        import hashlib
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "archives").mkdir()
            digest = hashlib.sha256(b"cached archive").hexdigest()
            for source, name in [("english", "speech_commands_v0.02.tar.gz"), ("environment", "esc50-pinned.zip")]:
                (root / source).mkdir()
                (root / "archives" / name).write_bytes(b"cached archive")
                (root / source / (".archive-" + name + ".sha256")).write_text(digest)
            partial = root / "archives/ta_in_female.zip.part"
            partial.write_bytes(b"interrupted Tamil download")
            with patch.object(speech, "ENGLISH_SHA256", digest), patch.object(speech.urllib.request, "urlopen", side_effect=AssertionError("Unexpected download")):
                roots, ledger = speech.ensure_speech_sources(root, languages=("English",))
            self.assertEqual(set(roots), {"english", "environment"})
            self.assertNotIn("tamil", ledger)
            self.assertEqual(partial.read_bytes(), b"interrupted Tamil download")

    def test_english_only_selection_and_reports_do_not_require_tamil(self):
        config = dict(speech.DEFAULT_SPEECH_CONFIG, positive_recordings_per_language={s: 1 for s in speech.SPLITS}, negative_windows={s: 1 for s in speech.SPLITS})
        english = [dict(source_id=s + "en", group_id=s + "en", language="English", label=1, split=s) for s in speech.SPLITS]
        environment = [dict(source_id=s + "neg", group_id=s + "neg", language=None, label=0, split=s) for s in speech.SPLITS]
        partitions = speech.select_speech_sources(english, [], environment, config)
        for split, rows in partitions.items():
            self.assertEqual(len(rows), 2)
            report = speech.speech_group_metrics(rows, [.9, .1], .5, .4, .6, languages=("English",))
            self.assertNotIn("Tamil", report)
            self.assertEqual(report["languages_evaluated"], ["English"])
            self.assertEqual(report["English"]["binary"]["accuracy"], 1)
        representative = speech.representative_speech_rows(partitions["train"], 2, 1, languages=("English",))
        self.assertEqual(len(representative), 2)

    def test_old_configurations_retain_bilingual_scope(self):
        config = dict(speech.DEFAULT_SPEECH_CONFIG)
        config.pop("languages")
        self.assertEqual(speech.speech_languages(config), ("English", "Tamil"))
        with self.assertRaises(ValueError):
            speech.validate_speech_config(dict(config, languages=["Tamil"]))

    def test_tamil_numeric_speaker_group_is_disjoint_across_prefixes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            lines = {name: [] for name in speech.TAMIL_INDEX_HASHES}
            for speaker in range(10):
                for prefix, name in [("taf", "line_index_female.tsv"), ("tag", "line_index_male.tsv")]:
                    file_id = f"{prefix}_{speaker:05d}_{speaker:011d}"
                    (root / (file_id + ".wav")).write_bytes(b"metadata-only-test")
                    lines[name].append(file_id + "\ttranscript")
            for name, rows in lines.items():
                (root / name).write_text("\n".join(rows), encoding="utf-8")
            rows = speech.tamil_index(root, 42)
            groups = {}
            for row in rows:
                groups.setdefault(row["group_id"], set()).add(row["split"])
            self.assertEqual(len(groups), 10)
            self.assertTrue(all(len(splits) == 1 for splits in groups.values()))
            self.assertEqual({r["split"] for r in rows}, set(speech.SPLITS))
            self.assertEqual(rows, speech.tamil_index(root, 42))
            (root / "line_index_male.tsv").write_text("unknown_file_id\ttext", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "metadata"):
                speech.tamil_index(root, 42)

    def test_english_supplied_lists_reject_same_speaker_in_two_splits(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "yes").mkdir()
            for name in ["a_nohash_0.wav", "a_nohash_1.wav", "b_nohash_0.wav"]:
                (root / "yes" / name).write_bytes(b"metadata-only-test")
            (root / "validation_list.txt").write_text("yes/a_nohash_0.wav\n")
            (root / "testing_list.txt").write_text("yes/b_nohash_0.wav\n")
            with self.assertRaisesRegex(ValueError, "crosses partitions"):
                speech.english_index(root)
            (root / "validation_list.txt").write_text("yes/a_nohash_0.wav\nyes/a_nohash_1.wav\n")
            self.assertEqual(len(speech.english_index(root)), 3)

    def test_environment_folds_and_source_grouping_are_authoritative(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "meta").mkdir()
            (root / "audio").mkdir()
            (root / "audio/a.wav").write_bytes(b"x")
            (root / "audio/b.wav").write_bytes(b"y")
            path = root / "meta/esc50.csv"
            path.write_text("filename,fold,target,category,src_file\na.wav,1,0,dog,1\nb.wav,5,0,dog,1\n")
            with self.assertRaisesRegex(ValueError, "crosses partitions"):
                speech.environment_index(root)
            quarantined = []
            self.assertEqual(speech.environment_index(root, quarantine_log=quarantined), [])
            self.assertEqual(quarantined[0]["group_id"], "esc50:1")
            self.assertEqual(quarantined[0]["partitions"], ["test", "train"])
            path.write_text("filename,fold,target,category,src_file\na.wav,1,0,dog,1\nb.wav,5,20,crying_baby,2\n")
            rows = speech.environment_index(root)
            self.assertEqual([r["source_id"] for r in rows], ["esc50:a.wav"])

    def test_archive_paths_reject_traversal_windows_paths_and_absolute_names(self):
        for name in ["../outside.wav", "/absolute.wav", "dir/../../outside", "C:/escape", "dir\\escape"]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                speech.safe_archive_name(name)
        self.assertEqual(str(speech.safe_archive_name("audio/file.wav")), "audio/file.wav")

    def test_two_archives_in_one_tamil_root_are_cached_independently(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ["female", "male"]:
                archive = root / (name + ".zip")
                with zipfile.ZipFile(archive, "w") as zipped:
                    zipped.writestr(name + ".txt", name)
                speech.unpack_speech_archive(archive, root / "extracted")
            with patch.object(speech.zipfile, "ZipFile", side_effect=AssertionError("Cached archive was re-extracted")):
                for name in ["female", "male"]:
                    speech.unpack_speech_archive(root / (name + ".zip"), root / "extracted")

    def test_exact_recording_leakage_cannot_be_hidden_by_different_crops(self):
        rows = {split: [] for split in speech.SPLITS}
        for split in rows:
            for group, label, language in [("en", 1, "English"), ("ta", 1, "Tamil"), ("neg", 0, None)]:
                key = f"{split}-{group}"
                rows[split].append(dict(source_id=key, group_id=key, label=label, language=language,
                    split=split, window_index=0, source_sha256=key, pcm_sha256=key))
        repeated_source = dict(rows["train"][2], window_index=1, pcm_sha256="a second crop")
        rows["train"].append(repeated_source)
        leak = dict(repeated_source, split="test", source_id="test-hidden-leak", group_id="test-hidden-leak", pcm_sha256="different test crop")
        rows["test"].append(leak)
        clean, removed = speech.audit_speech_duplicates(rows)
        self.assertEqual(len(clean["train"]), 4)  # Legitimate windows from one training source survive.
        self.assertEqual(len(clean["test"]), 3)
        self.assertEqual(len(removed), 1)
        rows["test"][-1]["label"] = 1
        with self.assertRaisesRegex(ValueError, "contradictory"):
            speech.audit_speech_duplicates(rows)

    def test_language_reports_share_negatives_without_mixing_positives(self):
        rows = [dict(language="English", label=1), dict(language="Tamil", label=1),
                dict(language=None, label=0), dict(language=None, label=0)]
        report = speech.speech_group_metrics(rows, [.9, .2, .8, .1], .5, .3, .7)
        self.assertEqual(report["English"]["binary"]["tp"], 1)
        self.assertEqual(report["English"]["binary"]["fn"], 0)
        self.assertEqual(report["Tamil"]["binary"]["tp"], 0)
        self.assertEqual(report["Tamil"]["binary"]["fn"], 1)
        self.assertEqual(report["English"]["binary"]["count"], 3)
        self.assertEqual(report["environmental_false_positive_rate"], .5)
        self.assertEqual(report["shared_negative_count"], 2)

    def test_calibration_and_noise_sources_cannot_include_non_train_groups(self):
        rows = [dict(language=language, label=int(language is not None), split="train", source_id=str(language), window_index=0)
                for language in ["English", "Tamil", None]]
        self.assertEqual(len(speech.representative_speech_rows(rows, 12, 42)), 3)
        rows[0]["split"] = "test"
        with self.assertRaisesRegex(ValueError, "training-only"):
            speech.representative_speech_rows(rows, 12, 42)

    def test_lock_stops_replacing_candidate_after_test_exposure(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            speech.speech_json(root / "manifest.json", {})
            speech.speech_json(root / "normalization.json", {"mean": 0, "std": 1})
            speech.guard_speech_test_candidate(root, "candidate-a", False)
            self.assertFalse((root / "locked-test-lock.json").exists())
            speech.guard_speech_test_candidate(root, "candidate-a", True)
            speech.guard_speech_test_candidate(root, "candidate-a", False)
            with self.assertRaisesRegex(ValueError, "refusing to overwrite"):
                speech.guard_speech_test_candidate(root, "candidate-b", False)
            speech.speech_json(root / "normalization.json", {"mean": 0, "std": 2})
            with self.assertRaises(ValueError):
                speech.guard_speech_test_candidate(root, "candidate-a", True)

    def test_speech_notebook_is_current_self_contained_and_output_free(self):
        root = Path(__file__).resolve().parents[2]
        notebook = build_speech()
        self.assertEqual(notebook, json.loads((root / "ml/notebooks/02_speech_presence_colab.ipynb").read_text(encoding="utf-8")))
        self.assertIn((root / "ml/speech_pipeline.py").read_text(encoding="utf-8"), ["".join(c["source"]) for c in notebook["cells"]])
        for cell in notebook["cells"]:
            if cell["cell_type"] == "code":
                self.assertEqual(cell["outputs"], [])
                self.assertIsNone(cell["execution_count"])
                compile("".join(l for l in cell["source"] if not l.startswith("%")), "speech-notebook-cell", "exec")


if __name__ == "__main__":
    unittest.main()
