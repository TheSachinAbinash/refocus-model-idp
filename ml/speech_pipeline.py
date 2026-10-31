"""Standalone weakly supervised speech baseline; English first, Tamil optional.

Embedded verbatim in the Colab notebook. No patient/application data is used.
The TFLite classifier consumes log-mel features; firmware must implement DSP.
"""
import csv
import hashlib
import io
import json
import math
from pathlib import Path, PurePosixPath
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.request
import wave
import zipfile


DEFAULT_SPEECH_CONFIG = {
    "run_name": "speech-en-baseline-01", "seed": 20261015,
    "languages": ["English"],
    "positive_recordings_per_language": {"train": 1000, "validation": 200, "test": 200},
    "negative_windows": {"train": 1000, "validation": 200, "test": 200},
    "sample_rate_hz": 16000, "window_samples": 16000,
    "frame_length": 480, "frame_step": 320, "fft_length": 512,
    "mel_bins": 40, "lower_edge_hz": 80.0, "upper_edge_hz": 7600.0,
    "log_floor": 1e-6, "batch_size": 32, "max_epochs": 20,
    "learning_rate": 0.001, "dropout": 0.2, "patience": 4,
    "gain_min": 0.7, "gain_max": 1.3, "time_shift_samples": 1600,
    "noise_probability": 0.5, "snr_db_min": 10.0, "snr_db_max": 30.0,
    "representative_windows": 192, "uncertainty_margin": 0.1,
    "model_size_objective_bytes": 100000, "smoke_only": False,
}
SPLITS = ("train", "validation", "test")
SPEECH_LABELS = ["non_speech", "speech"]
ESC_REVISION = "33c8ce9eb2cf0b1c2f8bcf322eb349b6be34dbb6"
ENGLISH_URL = "http://download.tensorflow.org/data/speech_commands_v0.02.tar.gz"
ENGLISH_SHA256 = "af14739ee7dc311471de98f5f9d2c9191b18aedfe957f4a6ff791c709868ff58"
TAMIL_BASE_URL = "https://www.openslr.org/resources/65/"
TAMIL_INDEX_HASHES = {
    "line_index_female.tsv": "533be052af53b1c52028a15dd4e41896d274de21bd84bb59e8bf6bbfe535be22",
    "line_index_male.tsv": "1a0c01afbc8f53538f860903e70461c494bdfb94a0ab8c379324cec0cb4e6a2e",
}


def speech_json(path, value):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def speech_sha(path):
    digest = hashlib.sha256()
    with open(path, "rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def speech_rank(seed, key):
    return hashlib.sha256(f"{seed}:{key}".encode()).hexdigest()


def speech_languages(config):
    # Old saved runs have no language key and retain their original bilingual scope.
    languages = config.get("languages", ["English", "Tamil"])
    if languages not in (["English"], ["English", "Tamil"]):
        raise ValueError("Supported language selections are ['English'] or ['English', 'Tamil'].")
    return tuple(languages)


def validate_speech_config(config):
    speech_languages(config)
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", config["run_name"]):
        raise ValueError("Use a safe lowercase run_name.")
    if (config["sample_rate_hz"], config["window_samples"], config["frame_length"],
        config["frame_step"], config["fft_length"], config["mel_bins"]) != (16000, 16000, 480, 320, 512, 40):
        raise ValueError("This baseline's fixed DSP contract is 16k mono, 1s, 480/320/512 STFT, 40 mel bins.")
    for group in ("positive_recordings_per_language", "negative_windows"):
        if set(config[group]) != set(SPLITS) or any(not isinstance(v, int) or v < 1 for v in config[group].values()):
            raise ValueError(f"{group} must specify positive counts for all partitions.")
    if not 0 < config["lower_edge_hz"] < config["upper_edge_hz"] < 8000:
        raise ValueError("Mel edges must be within Nyquist.")
    if min(config[k] for k in ("batch_size", "max_epochs", "patience")) < 1:
        raise ValueError("Batch, epoch and patience values must be positive.")
    if config["representative_windows"] < 3 or not 0 <= config["uncertainty_margin"] < .5:
        raise ValueError("Invalid representative count/uncertainty margin.")
    if not (0 <= config["noise_probability"] <= 1 and 0 <= config["time_shift_samples"] < 16000):
        raise ValueError("Invalid augmentation settings.")
    if not 0 < config["gain_min"] <= config["gain_max"] or config["snr_db_min"] > config["snr_db_max"]:
        raise ValueError("Invalid gain/SNR range.")


def safe_archive_name(name):
    path = PurePosixPath(name)
    if path.is_absolute() or ".." in path.parts or "\\" in name or ":" in name:
        raise ValueError(f"Unsafe archive member: {name!r}")
    return path


def speech_download(url, destination, expected_sha=None):
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists():
        print(f"Checking cached download: {destination.name}", flush=True)
        if expected_sha is None or speech_sha(destination) == expected_sha:
            return destination
    print(f"Downloading {destination.name}", flush=True)
    partial = destination.with_suffix(destination.suffix + ".part")
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as response, partial.open("wb") as output:
                last_report, total = time.monotonic(), 0
                while chunk := response.read(1024 * 1024):
                    output.write(chunk)
                    total += len(chunk)
                    if time.monotonic() - last_report > 15:
                        print(f"{destination.name}: {total / 1024**2:.0f} MiB", flush=True)
                        last_report = time.monotonic()
            if expected_sha and speech_sha(partial) != expected_sha:
                raise ValueError("SHA-256 mismatch; refusing dataset substitution.")
            partial.replace(destination)
            return destination
        except Exception as error:
            if attempt == 2:
                raise RuntimeError(f"Failed {url}; use the documented local-source fallback. {error}") from error
            time.sleep(attempt + 1)


def unpack_speech_archive(archive, destination):
    """Copy only regular files with bounded member sizes; never extract links."""
    destination = Path(destination)
    destination.mkdir(parents=True, exist_ok=True)
    marker = destination / (".archive-" + Path(archive).name + ".sha256")
    digest = speech_sha(archive)
    if marker.exists() and marker.read_text() == digest:
        print(f"Using cached extraction: {Path(archive).name}", flush=True)
        return
    print(f"Extracting {Path(archive).name} (many source files; this is CPU/disk work)", flush=True)
    total = 0
    def copy_member(name, size, stream):
        nonlocal total
        relative = safe_archive_name(name)
        if size > 128 * 1024**2:
            raise ValueError("Unexpected oversized archive member.")
        total += size
        if total > 8 * 1024**3:
            raise ValueError("Unexpected expanded dataset size.")
        target = destination.joinpath(*relative.parts)
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("wb") as output:
            shutil.copyfileobj(stream, output)
    if str(archive).endswith(".tar.gz"):
        with tarfile.open(archive, "r|gz") as members:
            for member in members:
                safe_archive_name(member.name)
                if member.isdir():
                    continue
                if not member.isfile():
                    raise ValueError("Links/special tar members are not supported.")
                with members.extractfile(member) as stream:
                    copy_member(member.name, member.size, stream)
    else:
        with zipfile.ZipFile(archive) as zipped:
            for member in zipped.infolist():
                safe_archive_name(member.filename)
                if member.is_dir():
                    continue
                if (member.external_attr >> 16) & 0o170000 == 0o120000:
                    raise ValueError("ZIP symlinks are not supported.")
                with zipped.open(member) as stream:
                    copy_member(member.filename, member.file_size, stream)
    marker.write_text(digest)


def locate_unique(root, suffix):
    root = Path(root)
    direct = root / suffix
    if direct.exists():
        return direct
    matches = [p for p in root.rglob(Path(suffix).name) if p.as_posix().endswith(suffix)]
    if len(matches) != 1:
        raise ValueError(f"Expected one {suffix} beneath {root}, found {len(matches)}.")
    return matches[0]


def ensure_speech_sources(data_root, local_sources=None, languages=("English", "Tamil")):
    """Download public corpora or use explicitly supplied original local roots."""
    data_root = Path(data_root)
    data_root.mkdir(parents=True, exist_ok=True)
    local_sources = local_sources or {}
    unknown = set(local_sources) - {"english", "tamil", "environment"}
    if unknown:
        raise ValueError(f"Unknown local source names: {unknown}")
    archive_names = {"english": ["speech_commands_v0.02.tar.gz"], "tamil": ["ta_in_female.zip", "ta_in_male.zip"],
                     "environment": ["esc50-pinned.zip"]}
    active_sources = ("english", "tamil", "environment") if "Tamil" in languages else ("english", "environment")
    uncached = [source for source, names in archive_names.items() if source in active_sources and source not in local_sources
                and not all((data_root / source / (".archive-" + name + ".sha256")).exists() for name in names)]
    if uncached and shutil.disk_usage(data_root).free < 14 * 1024**3:
        raise RuntimeError("Allow at least 14 GiB free for archive download/extraction, or supply existing local/Drive roots.")
    roots, ledger = {}, {}
    for source in active_sources:
        print(f"Preparing source: {source}", flush=True)
        if source in local_sources:
            roots[source] = Path(local_sources[source])
            if not roots[source].is_dir():
                raise ValueError(f"Missing local source directory: {roots[source]}")
            ledger[source] = {"mode": "local_original_corpus", "root": str(roots[source]), "archive_verified": False}
            continue
        root = data_root / source
        root.mkdir(parents=True, exist_ok=True)
        archives = []
        if source == "english":
            archives = [(ENGLISH_URL, "speech_commands_v0.02.tar.gz", ENGLISH_SHA256)]
        elif source == "environment":
            archives = [(f"https://codeload.github.com/karolpiczak/ESC-50/zip/{ESC_REVISION}", "esc50-pinned.zip", None)]
        else:
            for name, expected in TAMIL_INDEX_HASHES.items():
                speech_download(TAMIL_BASE_URL + name, root / name, expected)
            for name in ("LICENSE", "about.html"):
                speech_download(TAMIL_BASE_URL + name, root / name)
            archives = [(TAMIL_BASE_URL + name, name, None) for name in ("ta_in_female.zip", "ta_in_male.zip")]
        archive_ledger = []
        for url, name, expected in archives:
            archive = speech_download(url, data_root / "archives" / name, expected)
            unpack_speech_archive(archive, root)
            archive_ledger.append({"url": url, "sha256": speech_sha(archive), "bytes": archive.stat().st_size,
                                   "independent_expected_sha256": expected})
        roots[source] = root
        ledger[source] = {"mode": "public_download", "archives": archive_ledger}
    return roots, ledger


def english_index(root):
    root = locate_unique(root, "validation_list.txt").parent
    validation = set((root / "validation_list.txt").read_text().splitlines())
    test = set((root / "testing_list.txt").read_text().splitlines())
    if not validation or not test or validation & test:
        raise ValueError("Missing/overlapping official English split lists.")
    rows = []
    for path in sorted(root.glob("*/*.wav")):
        if path.parent.name.startswith("_"):
            continue  # Never use shared _background_noise_ recordings across splits.
        match = re.fullmatch(r"([A-Za-z0-9]+)_nohash_\d+", path.stem)
        if not match:
            raise ValueError(f"Unexpected Speech Commands filename: {path.name}")
        relative = path.relative_to(root).as_posix()
        split = "validation" if relative in validation else "test" if relative in test else "train"
        rows.append({"source_id": f"sc02:{relative}", "group_id": f"sc02:{match[1]}", "path": str(path),
                     "source": "speech_commands_v0.02", "language": "English", "label": 1, "split": split,
                     "annotation": "spoken word; derived window label is weak", "category": path.parent.name})
    available = {Path(r["path"]).relative_to(root).as_posix() for r in rows}
    if not (validation | test) <= available:
        raise ValueError("English source is incomplete relative to its supplied split lists.")
    audit_groups(rows)
    return rows


def tamil_index(root, seed):
    root = Path(root)
    paths = {}
    for path in root.rglob("*.wav"):
        if path.stem in paths:
            raise ValueError("Duplicate Tamil file IDs in local corpus.")
        paths[path.stem] = path
    rows, seen = [], set()
    for name in TAMIL_INDEX_HASHES:
        index = locate_unique(root, name)
        for line in index.read_text(encoding="utf-8").splitlines():
            file_id, transcript = line.split("\t", 1)
            file_id = Path(file_id).stem
            match = re.fullmatch(r"(taf|tag)_(\d{5})_(\d{11})", file_id)
            if not match or not transcript.strip() or file_id in seen:
                raise ValueError("Invalid/duplicate Tamil utterance metadata.")
            seen.add(file_id)
            if file_id not in paths:
                raise ValueError(f"Tamil corpus incomplete: missing {file_id}.wav")
            # Five-digit speaker ID documented in the original LREC2020 paper.
            # Conservatively group the same numeric ID across both corpus prefixes.
            rows.append({"source_id": f"slr65:{file_id}", "group_id": f"slr65:{match[2]}",
                         "path": str(paths[file_id]), "source": "OpenSLR65", "language": "Tamil", "label": 1,
                         "annotation": "transcribed utterance; derived crop label is weak", "category": match[1],
                         "transcript_sha256": hashlib.sha256(transcript.encode()).hexdigest()})
    groups = sorted({r["group_id"] for r in rows}, key=lambda g: speech_rank(seed, g))
    if len(groups) < 6:
        raise ValueError("Need at least six distinct Tamil speaker groups for this baseline split.")
    train_count = max(1, int(len(groups) * .7))
    val_count = max(1, int(len(groups) * .15))
    mapping = {g: "train" if i < train_count else "validation" if i < train_count + val_count else "test" for i, g in enumerate(groups)}
    for row in rows:
        row["split"] = mapping[row["group_id"]]
    audit_groups(rows)
    return rows


def environment_index(root, quarantine_log=None):
    meta = locate_unique(root, "meta/esc50.csv")
    root = meta.parent.parent
    rows = []
    with meta.open(newline="", encoding="utf-8") as stream:
        for entry in csv.DictReader(stream):
            fold, target = int(entry["fold"]), int(entry["target"])
            if fold not in range(1, 6):
                raise ValueError("Unexpected ESC-50 fold.")
            if 20 <= target <= 29:
                continue  # Exclude all ten human/non-speech categories initially.
            path = root / "audio" / entry["filename"]
            if not path.is_file():
                raise ValueError(f"Missing ESC-50 source file: {path.name}")
            rows.append({"source_id": f"esc50:{entry['filename']}", "group_id": f"esc50:{entry['src_file']}",
                         "path": str(path), "source": "ESC-50", "language": None, "label": 0,
                         "split": "train" if fold <= 3 else "validation" if fold == 4 else "test",
                         "category": entry["category"], "fold": fold,
                         "annotation": "environmental class; background speech absence not guaranteed"})
    if quarantine_log is not None:
        groups = {}
        for row in rows:
            groups.setdefault(row["group_id"], set()).add(row["split"])
        conflicting = {group for group, splits in groups.items() if len(splits) > 1}
        for group in sorted(conflicting):
            quarantine_log.append({"group_id": group, "partitions": sorted(groups[group]),
                "source_ids": sorted(r["source_id"] for r in rows if r["group_id"] == group),
                "reason": "all members excluded: original ESC source spans partition folds"})
        rows = [r for r in rows if r["group_id"] not in conflicting]
    audit_groups(rows)
    return rows


def audit_groups(rows):
    seen_groups, seen_sources = {}, {}
    for row in rows:
        for field, seen in (("group_id", seen_groups), ("source_id", seen_sources)):
            key = row[field]
            if key in seen and seen[key] != row["split"]:
                raise ValueError(f"{field} crosses partitions: {key}")
            seen[key] = row["split"]


def select_speech_sources(english, tamil, environment, config):
    languages = speech_languages(config)
    active_tamil = tamil if "Tamil" in languages else []
    audit_groups(english + active_tamil + environment)
    selected = {split: [] for split in SPLITS}
    for split in SPLITS:
        for rows, language in ((english, "English"), (tamil, "Tamil")):
            if language not in languages:
                continue
            pool = sorted((r for r in rows if r["split"] == split), key=lambda r: speech_rank(config["seed"], r["source_id"]))
            count = config["positive_recordings_per_language"][split]
            if len(pool) < count:
                raise ValueError(f"Insufficient {language} {split} recordings ({len(pool)} < {count}); reduce config in a new run.")
            selected[split].extend(dict(r, window_index=0) for r in pool[:count])
        pool = [dict(r, window_index=i) for r in environment if r["split"] == split for i in range(5)]
        pool.sort(key=lambda r: speech_rank(config["seed"], f"{r['source_id']}:{r['window_index']}"))
        count = config["negative_windows"][split]
        if len(pool) < count:
            raise ValueError("Insufficient environmental windows; reduce config in a new run.")
        selected[split].extend(pool[:count])
    return selected


def read_audio_16k(path):
    import numpy as np
    from scipy.signal import resample_poly

    with wave.open(str(path), "rb") as audio:
        rate, channels = audio.getframerate(), audio.getnchannels()
        if audio.getsampwidth() != 2 or audio.getcomptype() != "NONE" or channels not in (1, 2) or rate < 8000:
            raise ValueError(f"Expected uncompressed signed PCM16 mono/stereo WAV: {path}")
        samples = np.frombuffer(audio.readframes(audio.getnframes()), dtype="<i2").reshape(-1, channels)
    values = samples.astype(np.float32).mean(axis=1) / np.float32(32768.0)
    if not len(values):
        raise ValueError("Empty waveform.")
    if rate != 16000:
        divisor = math.gcd(rate, 16000)
        values = resample_poly(values, 16000 // divisor, rate // divisor, window=("kaiser", 5.0), padtype="constant").astype(np.float32)
    return np.clip(values, -1, 32767 / 32768).astype(np.float32), rate, channels


def positive_window(values):
    import numpy as np
    count = len(values)
    if count <= 16000:
        return np.pad(values, (0, 16000 - count)), 0
    starts = list(range(0, count - 16000 + 1, 8000))
    if starts[-1] != count - 16000:
        starts.append(count - 16000)
    cumulative = np.concatenate(([0.0], np.cumsum(values.astype(np.float64) ** 2)))
    energies = [cumulative[s + 16000] - cumulative[s] for s in starts]
    start = starts[int(np.argmax(energies))]
    return values[start:start + 16000], start


def audit_speech_duplicates(partitions, languages=("English", "Tamil")):
    """Remove later exact duplicates without moving their group into a new split."""
    seen_original, seen_window = {}, {}
    clean, removed = {s: [] for s in SPLITS}, []
    for split in SPLITS:
        for row in partitions[split]:
            prior_source = seen_original.get(row["source_sha256"])
            prior_window = seen_window.get(row["pcm_sha256"])
            if prior_source and prior_source["label"] != row["label"] or prior_window and prior_window["label"] != row["label"]:
                raise ValueError("Exact duplicate waveform has contradictory weak labels.")
            if (prior_source and (prior_source["split"] != split or prior_source["source_id"] != row["source_id"])) or prior_window:
                removed.append({"source_id": row["source_id"], "window_index": row["window_index"], "split": split})
                continue
            clean[split].append(row)
            seen_original[row["source_sha256"]] = row
            seen_window[row["pcm_sha256"]] = row
        if {r["language"] for r in clean[split] if r["label"] == 1} != set(languages) or not any(r["label"] == 0 for r in clean[split]):
            raise ValueError(f"{split} needs every configured language and negatives after duplicate rejection.")
    audit_groups([r for rows in clean.values() for r in rows])
    return clean, removed


def prepare_speech_data(config, data_root, run_dir, local_sources=None):
    import numpy as np

    validate_speech_config(config)
    run_dir = Path(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)
    if (run_dir / "config.json").exists() and json.loads((run_dir / "config.json").read_text()) != config:
        raise ValueError("Run settings changed: use a new run_name.")
    speech_json(run_dir / "config.json", config)
    languages = speech_languages(config)
    print(f"Speech training languages: {', '.join(languages)}", flush=True)
    if "Tamil" not in languages:
        print("Tamil deferred: no Tamil download, extraction, indexing or evaluation.", flush=True)
    roots, ledger = ensure_speech_sources(data_root, local_sources, languages)
    print("Auditing English speaker partitions", flush=True)
    english = english_index(roots["english"])
    tamil = tamil_index(roots["tamil"], config["seed"]) if "Tamil" in languages else []
    quarantined_environment = []
    environment = environment_index(roots["environment"], quarantine_log=quarantined_environment)
    selected = select_speech_sources(english, tamil, environment, config)
    speech_json(run_dir / "selected-before-windowing.json", selected)
    print("Collecting source attribution", flush=True)
    for source, root in roots.items():
        metadata = sorted(set(p for pattern in ("LICENSE*", "README*", "*index*.tsv", "*list.txt", "esc50.csv") for p in root.rglob(pattern) if p.is_file()))
        ledger[source]["metadata"] = [{"path": str(p.relative_to(root)), "sha256": speech_sha(p)} for p in metadata]
        # Preserve required attribution/indices in the evidence ZIP, but not raw WAVs.
        for path in metadata:
            target = run_dir / "source-attribution" / source / path.relative_to(root)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)
    speech_json(run_dir / "sources.json", ledger)
    cache = Path(data_root) / "pcm16k-cached-windows"
    cache.mkdir(parents=True, exist_ok=True)
    rejected = []
    for split in SPLITS:
        by_path = {}
        for row in selected[split]:
            by_path.setdefault(row["path"], []).append(row)
        complete = []
        for index, (path, rows) in enumerate(sorted(by_path.items()), 1):
            values, rate, channels = read_audio_16k(path)
            source_hash = speech_sha(path)
            for row in rows:
                if row["label"] == 1:
                    window, start = positive_window(values)
                    if len(values) < 4000 or float(np.sqrt(np.mean(window ** 2))) < 1e-5:
                        rejected.append({"source_id": row["source_id"], "split": split, "reason": "short_or_near_zero_weak_positive"})
                        continue
                else:
                    start = row["window_index"] * 16000
                    window = values[start:start + 16000]
                    if len(window) != 16000:
                        raise ValueError("Unexpected short ESC-50 recording; refusing silent padding/relabeling.")
                # Dataset conversion and reference firmware sample conversion use signed PCM16.
                pcm = np.clip(np.rint(window * 32768.0), -32768, 32767).astype("<i2")
                key = hashlib.sha256(f"{row['source_id']}:{start}:{source_hash}".encode()).hexdigest()
                pcm_path = cache / (key + ".pcm")
                pcm.tofile(pcm_path)
                row.update(start_sample_16k=start, original_rate=rate, original_channels=channels,
                           resampled_samples=len(values), pcm_path=str(pcm_path), source_sha256=source_hash,
                           pcm_sha256=hashlib.sha256(pcm.tobytes()).hexdigest())
                complete.append(row)
            if index % 250 == 0 or index == len(by_path):
                print(f"{split}: prepared {index}/{len(by_path)} recordings", flush=True)
        selected[split] = complete
    partitions, removed = audit_speech_duplicates(selected, languages)
    speech_json(run_dir / "manifest.json", partitions)
    audit = {
        "manifest_sha256": speech_sha(run_dir / "manifest.json"), "removed_exact_duplicates": removed,
        "rejected_weak_positives": rejected, "weak_window_labels": True,
        "quarantined_environment_sources": quarantined_environment,
        "languages": list(languages), "excluded_languages": ["Tamil"] if "Tamil" not in languages else [],
        "counts": {s: {g: sum((r["language"] if r["label"] else "non_speech") == g for r in rows) for g in (*languages, "non_speech")} for s, rows in partitions.items()},
        "speaker_groups": {s: {language: sorted({r["group_id"] for r in rows if r["language"] == language}) for language in languages} for s, rows in partitions.items()},
        "tamil_speaker_rule_source": "https://aclanthology.org/2020.lrec-1.800/ (section 3, filename speaker ID)" if "Tamil" in languages else None,
        "limits": "Exact source/PCM duplicates audited; near-duplicates, unannotated background voices and language/source confounds remain.",
    }
    speech_json(run_dir / "data-audit.json", audit)
    print(f"Quarantined {len(quarantined_environment)} environmental source groups spanning partition folds.")
    print(json.dumps(audit["counts"], indent=2))
    return partitions


def speech_check_run(config, partitions, run_dir):
    validate_speech_config(config)
    run_dir = Path(run_dir)
    if json.loads((run_dir / "config.json").read_text()) != config or json.loads((run_dir / "manifest.json").read_text()) != partitions:
        raise ValueError("Settings/partitions changed after preparation; choose a new run_name.")


def raw_logmel(waveforms, config):
    import tensorflow as tf

    spectrum = tf.signal.stft(waveforms, config["frame_length"], config["frame_step"],
                              fft_length=config["fft_length"], window_fn=tf.signal.hann_window, pad_end=False)
    power = tf.math.real(spectrum * tf.math.conj(spectrum))
    matrix = tf.signal.linear_to_mel_weight_matrix(config["mel_bins"], config["fft_length"] // 2 + 1,
        config["sample_rate_hz"], config["lower_edge_hz"], config["upper_edge_hz"], dtype=tf.float32)
    mel = tf.linalg.matmul(power, matrix)
    return tf.math.log(tf.maximum(mel, config["log_floor"]))


def speech_pcm_dataset(rows, config):
    import tensorflow as tf

    ds = tf.data.Dataset.from_tensor_slices(([r["pcm_path"] for r in rows], [r["label"] for r in rows]))
    def read(path, label):
        pcm = tf.io.decode_raw(tf.io.read_file(path), tf.int16, little_endian=True)
        return tf.ensure_shape(tf.cast(pcm, tf.float32) / 32768.0, (16000,)), label
    return ds.map(read, num_parallel_calls=tf.data.AUTOTUNE)


def fit_speech_normalization(train_rows, config):
    import tensorflow as tf

    total = squared = 0.0
    count = 0
    for waveforms, _ in speech_pcm_dataset(train_rows, config).batch(config["batch_size"]):
        features = tf.cast(raw_logmel(waveforms, config), tf.float64)
        total += float(tf.reduce_sum(features))
        squared += float(tf.reduce_sum(features ** 2))
        count += int(tf.size(features))
    mean = total / count
    std = math.sqrt(max(0.0, squared / count - mean * mean))
    if not math.isfinite(std) or std < 1e-6:
        raise ValueError("Degenerate train-only feature normalization.")
    return {"mean": mean, "std": std, "fit_partition": "train_clean_only", "coefficient_count": count}


def speech_dataset(rows, config, normalization, training=False, noise_rows=None):
    import numpy as np
    import tensorflow as tf

    ds = speech_pcm_dataset(rows, config)
    if training:
        ds = ds.shuffle(len(rows), seed=config["seed"], reshuffle_each_iteration=True)
        if not noise_rows or any(r["split"] != "train" or r["label"] != 0 for r in noise_rows):
            raise ValueError("Augmentation noise must come only from training environmental negatives.")
        pool = sorted(noise_rows, key=lambda r: speech_rank(config["seed"], r["source_id"] + str(r["window_index"])))[:128]
        noise = tf.constant(np.stack([np.fromfile(r["pcm_path"], dtype="<i2").astype(np.float32) / 32768.0 for r in pool]))
        def augment(values, label):
            shift = tf.random.uniform([], -config["time_shift_samples"], config["time_shift_samples"] + 1, dtype=tf.int32)
            values = tf.slice(tf.pad(values, [[config["time_shift_samples"], config["time_shift_samples"]]]), [config["time_shift_samples"] - shift], [16000])
            values *= tf.random.uniform([], config["gain_min"], config["gain_max"])
            background = noise[tf.random.uniform([], 0, len(pool), dtype=tf.int32)]
            scale = tf.sqrt(tf.reduce_mean(values ** 2) + 1e-12) / tf.sqrt(tf.reduce_mean(background ** 2) + 1e-12)
            scale *= tf.pow(10.0, -tf.random.uniform([], config["snr_db_min"], config["snr_db_max"]) / 20.0)
            scale *= tf.cast(tf.random.uniform([]) < config["noise_probability"], tf.float32)
            return tf.clip_by_value(values + background * scale, -1.0, 32767 / 32768), label
        ds = ds.map(augment, num_parallel_calls=tf.data.AUTOTUNE)
    ds = ds.batch(config["batch_size"])
    def features(waveforms, labels):
        logmel = raw_logmel(waveforms, config)
        normalized = (logmel - normalization["mean"]) / normalization["std"]
        return tf.ensure_shape(normalized[..., None], (None, 49, 40, 1)), labels
    return ds.map(features, num_parallel_calls=tf.data.AUTOTUNE).prefetch(tf.data.AUTOTUNE)


def train_speech(config, partitions, run_dir):
    import tensorflow as tf

    speech_check_run(config, partitions, run_dir)
    run_dir = Path(run_dir)
    tf.keras.utils.set_random_seed(config["seed"])
    tf.config.experimental.enable_op_determinism()
    speech_json(run_dir / "environment.json", {"python": sys.version, "tensorflow": tf.__version__,
        "keras": tf.keras.__version__, "platform": platform.platform(), "devices": [str(x) for x in tf.config.list_physical_devices()]})
    (run_dir / "pip-freeze.txt").write_text(subprocess.check_output([sys.executable, "-m", "pip", "freeze"], text=True))
    normalization = fit_speech_normalization(partitions["train"], config)
    speech_json(run_dir / "normalization.json", normalization)
    noise = [r for r in partitions["train"] if r["label"] == 0]
    inputs = tf.keras.Input((49, 40, 1), name="normalized_logmel")
    x = tf.keras.layers.Conv2D(16, 3, strides=2, padding="same", use_bias=False)(inputs)
    x = tf.keras.layers.BatchNormalization()(x)
    x = tf.keras.layers.ReLU(max_value=6)(x)
    for channels, stride in ((24, 1), (32, 2), (32, 1)):
        x = tf.keras.layers.DepthwiseConv2D(3, strides=stride, padding="same", use_bias=False)(x)
        x = tf.keras.layers.BatchNormalization()(x)
        x = tf.keras.layers.ReLU(max_value=6)(x)
        x = tf.keras.layers.Conv2D(channels, 1, use_bias=False)(x)
        x = tf.keras.layers.BatchNormalization()(x)
        x = tf.keras.layers.ReLU(max_value=6)(x)
    x = tf.keras.layers.GlobalAveragePooling2D()(x)
    x = tf.keras.layers.Dropout(config["dropout"])(x)
    model = tf.keras.Model(inputs, tf.keras.layers.Dense(2, activation="softmax", name="speech_scores")(x))
    model.compile(optimizer=tf.keras.optimizers.Adam(config["learning_rate"]), loss="sparse_categorical_crossentropy", metrics=["accuracy"])
    model.fit(speech_dataset(partitions["train"], config, normalization, True, noise),
        validation_data=speech_dataset(partitions["validation"], config, normalization),
        epochs=config["max_epochs"], shuffle=False, callbacks=[
            tf.keras.callbacks.ModelCheckpoint(str(run_dir / "best.keras"), monitor="val_loss", save_best_only=True),
            tf.keras.callbacks.ModelCheckpoint(str(run_dir / "last.keras")),
            tf.keras.callbacks.CSVLogger(str(run_dir / "history.csv")),
            tf.keras.callbacks.EarlyStopping(monitor="val_loss", patience=config["patience"], restore_best_weights=True),
            tf.keras.callbacks.TerminateOnNaN(),
        ])
    model = tf.keras.models.load_model(run_dir / "best.keras")
    loss = float(model.evaluate(speech_dataset(partitions["validation"], config, normalization), verbose=0)[0])
    if not math.isfinite(loss):
        raise ValueError("Non-finite validation loss; refusing export.")
    model.save(run_dir / "selected.keras")
    return model, normalization


def recalibrate_speech_batchnorm(model, train_rows, config, normalization):
    """Clone a checkpoint and fit only BN population moments on clean TRAIN inputs.

    No gradients, augmentation, dropout or validation/test inputs participate.
    Layers are calibrated in graph order so later layers observe already corrected
    upstream inference statistics, independent of batch ordering/EMA momentum.
    """
    if not train_rows or any(row["split"] != "train" for row in train_rows):
        raise ValueError("BatchNorm recalibration requires training-only rows.")
    import numpy as np
    import tensorflow as tf

    corrected = tf.keras.models.clone_model(model)
    corrected.set_weights(model.get_weights())
    features = np.concatenate([x.numpy() for x, _ in speech_dataset(train_rows, config, normalization)])
    if not np.isfinite(features).all():
        raise ValueError("Non-finite training features; refusing BatchNorm recalibration.")
    trainable_before = [v.numpy().copy() for v in corrected.trainable_weights]
    layers = []
    for layer in corrected.layers:
        if not isinstance(layer, tf.keras.layers.BatchNormalization):
            continue
        if layer.axis != -1 or len(layer.input.shape) != 4:
            raise ValueError("Recovery supports only this classifier's channels-last 2D BatchNorm.")
        probe = tf.keras.Model(corrected.input, layer.input)
        total = squared = None
        count = 0
        for offset in range(0, len(features), config["batch_size"]):
            values = probe(features[offset:offset + config["batch_size"]], training=False).numpy().astype(np.float64)
            if not np.isfinite(values).all():
                raise ValueError("Non-finite BatchNorm activations.")
            sums = values.sum(axis=(0, 1, 2))
            sums2 = (values * values).sum(axis=(0, 1, 2))
            total = sums if total is None else total + sums
            squared = sums2 if squared is None else squared + sums2
            count += int(np.prod(values.shape[:-1]))
        mean = total / count
        variance = np.maximum(squared / count - mean * mean, 0)
        layers.append({"name": layer.name, "population_count_per_channel": count,
                       "old_variance_mean": float(np.mean(layer.moving_variance.numpy())),
                       "new_variance_mean": float(variance.mean())})
        layer.moving_mean.assign(mean)
        layer.moving_variance.assign(variance)
    if not layers:
        raise ValueError("Checkpoint contains no BatchNorm layers.")
    if any(not np.array_equal(before, after.numpy()) for before, after in zip(trainable_before, corrected.trainable_weights)):
        raise ValueError("Trainable weights unexpectedly changed during recalibration.")
    return corrected, {"method": "sequential_clean_train_population_moments", "train_windows": len(train_rows),
                       "trainable_weights_unchanged": True, "layers": layers}


def recover_speech_run(source_run_dir, target_run_dir):
    """Recover selected/last checkpoints in a new run, selecting on validation loss.

    Existing source files remain untouched. Requires the original PCM cache.
    Never loads or scores held-out test waveforms; refuses an exposed source test.
    """
    source, target = Path(source_run_dir), Path(target_run_dir)
    if (source / "locked-test-lock.json").exists():
        raise ValueError("Source test already exposed; do not tune this cohort again.")
    if target.exists():
        raise ValueError("Recovery target already exists; choose a fresh run_name.")
    config = json.loads((source / "config.json").read_text())
    partitions = json.loads((source / "manifest.json").read_text())
    normalization = json.loads((source / "normalization.json").read_text())
    speech_check_run(config, partitions, source)
    if not partitions["validation"] or any(r["split"] != "validation" for r in partitions["validation"]):
        raise ValueError("Checkpoint selection requires validation-only rows.")
    config = dict(config, run_name=target.name, batchnorm_recovery={
        "method": "sequential_clean_train_population_moments", "source_run_name": config["run_name"],
        "checkpoint_names": ["selected.keras", "last.keras"], "selection": "validation_cross_entropy"})
    validate_speech_config(config)
    paths = [source / name for name in config["batchnorm_recovery"]["checkpoint_names"]]
    hashes = {p.name: speech_sha(p) for p in paths}
    import numpy as np
    import tensorflow as tf

    winner, best_loss = None, math.inf
    candidates = []
    for path in paths:
        original = tf.keras.models.load_model(path, compile=False)
        corrected, report = recalibrate_speech_batchnorm(original, partitions["train"], config, normalization)
        total, count = 0.0, 0
        for x, y in speech_dataset(partitions["validation"], config, normalization):
            losses = tf.keras.losses.sparse_categorical_crossentropy(y, corrected(x, training=False))
            total += float(tf.reduce_sum(tf.cast(losses, tf.float64)))
            count += int(tf.size(losses))
        loss = total / count
        if not np.isfinite(loss):
            raise ValueError("Non-finite recovery validation loss.")
        report.update(source_checkpoint=path.name, source_sha256=hashes[path.name], validation_loss=loss)
        candidates.append(report)
        print(f"Recovered {path.name}: validation loss {loss:.6f}", flush=True)
        if loss < best_loss:
            winner, best_loss = corrected, loss
            selected_name = path.name
    if any(speech_sha(p) != hashes[p.name] for p in paths):
        raise ValueError("Source checkpoint changed during recovery.")
    target.mkdir(parents=True)
    speech_json(target / "config.json", config)
    # Preserve original manifest bytes and their audit digest; cached PCM paths stay valid.
    for name in ("manifest.json", "normalization.json", "data-audit.json", "sources.json",
                 "selected-before-windowing.json", "environment.json", "pip-freeze.txt"):
        if (source / name).is_file():
            shutil.copy2(source / name, target / name)
    if (source / "history.csv").exists():
        shutil.copy2(source / "history.csv", target / "source-history.csv")
    if (source / "source-attribution").exists():
        shutil.copytree(source / "source-attribution", target / "source-attribution")
    winner.save(target / "selected.keras")
    speech_json(target / "batchnorm-recovery.json", {
        "selected_source_checkpoint": selected_name, "selection": "validation_cross_entropy",
        "candidates": candidates, "test_evaluated": False, "gradient_training": False,
        "source_run": str(source), "source_manifest_sha256": speech_sha(source / "manifest.json"),
        "tensorflow": tf.__version__, "keras": tf.keras.__version__, "python": sys.version})
    return winner, normalization, config, partitions


def speech_metrics(labels, scores, threshold):
    if len(labels) != len(scores) or not labels:
        raise ValueError("Expected nonempty paired labels and scores.")
    tp = sum(y == 1 and p >= threshold for y, p in zip(labels, scores))
    tn = sum(y == 0 and p < threshold for y, p in zip(labels, scores))
    fp = sum(y == 0 and p >= threshold for y, p in zip(labels, scores))
    fn = sum(y == 1 and p < threshold for y, p in zip(labels, scores))
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    return {"count": len(labels), "tp": tp, "tn": tn, "fp": fp, "fn": fn, "precision": precision,
            "recall": recall, "accuracy": (tp + tn) / len(labels),
            "f1": 2 * precision * recall / (precision + recall) if precision + recall else 0.0}


def speech_threshold(labels, scores):
    if set(labels) != {0, 1}:
        raise ValueError("Validation threshold selection requires both classes.")
    return max([i / 100 for i in range(5, 96)], key=lambda t: (speech_metrics(labels, scores, t)["f1"], -abs(t - .5)))


def speech_group_metrics(rows, scores, threshold, low, high, languages=None):
    languages = tuple(languages) if languages is not None else tuple(language for language in ("English", "Tamil") if any(r["language"] == language and r["label"] == 1 for r in rows))
    if {r["language"] for r in rows if r["label"] == 1} != set(languages):
        raise ValueError("Evaluation positives do not match configured languages.")
    def summarize(pairs):
        labels, values = [r["label"] for r, _ in pairs], [p for _, p in pairs]
        decided = [(r, p) for r, p in pairs if p <= low or p >= high]
        return {"binary": speech_metrics(labels, values, threshold), "uncertainty_coverage": len(decided) / len(pairs),
                "uncertain_count": len(pairs) - len(decided),
                "decided_only": speech_metrics([r["label"] for r, _ in decided], [p for _, p in decided], high) if decided else None}
    pairs = list(zip(rows, scores))
    report = {"combined": summarize(pairs)}
    for language in languages:
        report[language] = summarize([(r, p) for r, p in pairs if r["label"] == 0 or r["language"] == language])
    negatives = [p for r, p in pairs if r["label"] == 0]
    report["shared_negative_count"] = len(negatives)
    report["languages_evaluated"] = list(languages)
    report["environmental_false_positive_rate"] = sum(p >= threshold for p in negatives) / len(negatives)
    report["note"] = "Each language uses its positive windows and the same negative pool; these are not independent cohorts. Window labels are weak."
    return report


def representative_speech_rows(rows, count, seed, languages=None):
    languages = tuple(languages) if languages is not None else tuple(language for language in ("English", "Tamil") if any(r["language"] == language and r["label"] == 1 for r in rows))
    if not languages or {r["language"] for r in rows if r["label"] == 1} != set(languages):
        raise ValueError("Representative positives do not match configured languages.")
    groups = [[r for r in rows if (r["language"] if r["label"] else "non_speech") == name] for name in (*languages, "non_speech")]
    if any(not group for group in groups) or any(r["split"] != "train" for r in rows):
        raise ValueError("Representative features require training-only configured languages and non-speech.")
    selected = []
    for group in groups:
        group.sort(key=lambda r: speech_rank(seed, r["source_id"] + str(r["window_index"])))
        selected.extend(group[:max(1, count // len(groups))])
    return selected


def guard_speech_test_candidate(run_dir, model_sha256, expose_test):
    run_dir = Path(run_dir)
    lock = run_dir / "locked-test-lock.json"
    identity = {"model_sha256": model_sha256, "manifest_sha256": speech_sha(run_dir / "manifest.json"),
                "normalization_sha256": speech_sha(run_dir / "normalization.json")}
    if lock.exists() and json.loads(lock.read_text()) != identity:
        raise ValueError("Locked test already exposed for a different candidate; refusing to overwrite its INT8 artifacts.")
    if expose_test:
        speech_json(lock, identity)


def export_speech(model, normalization, config, partitions, run_dir, evaluate_test=False):
    import numpy as np
    import tensorflow as tf

    speech_check_run(config, partitions, run_dir)
    languages = speech_languages(config)
    run_dir = Path(run_dir)
    if json.loads((run_dir / "normalization.json").read_text()) != normalization:
        raise ValueError("Normalization changed after fitting.")
    output_dir = run_dir / "export"
    output_dir.mkdir(exist_ok=True)
    model.export(str(run_dir / "saved_model"), format="tf_saved_model", verbose=False,
        input_signature=[tf.TensorSpec([1, 49, 40, 1], tf.float32, name="normalized_logmel")])
    def row_features(row):
        pcm = np.fromfile(row["pcm_path"], dtype="<i2").astype(np.float32) / 32768.0
        logmel = raw_logmel(tf.constant(pcm[None]), config).numpy()
        return ((logmel - normalization["mean"]) / normalization["std"])[..., None].astype(np.float32)
    representative = representative_speech_rows(partitions["train"], config["representative_windows"], config["seed"], languages)
    speech_json(output_dir / "representative-manifest.json", representative)
    converter = tf.lite.TFLiteConverter.from_saved_model(str(run_dir / "saved_model"))
    converter.optimizations = [tf.lite.Optimize.DEFAULT]
    converter.representative_dataset = lambda: ([row_features(r)] for r in representative)
    converter.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
    converter.inference_input_type = converter.inference_output_type = tf.int8
    blob = converter.convert()
    # Guard before replacing the exported classifier/contract for a tested run.
    guard_speech_test_candidate(run_dir, hashlib.sha256(blob).hexdigest(), evaluate_test)
    tflite = output_dir / "speech-int8.tflite"
    tflite.write_bytes(blob)
    interpreter = tf.lite.Interpreter(model_content=blob, num_threads=1)
    interpreter.allocate_tensors()
    inp, out = interpreter.get_input_details()[0], interpreter.get_output_details()[0]
    assert inp["dtype"] == np.int8 and out["dtype"] == np.int8
    assert inp["shape"].tolist() == [1, 49, 40, 1] and out["shape"].tolist() == [1, 2]
    input_scale, input_zero = inp["quantization"]
    output_scale, output_zero = out["quantization"]
    if input_scale <= 0 or output_scale <= 0:
        raise ValueError("Invalid tensor quantization.")
    def quantize(features):
        return np.clip(np.rint(features / input_scale + input_zero), -128, 127).astype(np.int8)
    def predictions(rows):
        floats, quantized, saturation = [], [], []
        for row in rows:
            features = row_features(row)
            encoded = quantize(features)
            saturation.append(float(np.mean((encoded == -128) | (encoded == 127))))
            floats.append(float(model(features, training=False).numpy()[0, 1]))
            interpreter.set_tensor(inp["index"], encoded)
            interpreter.invoke()
            scores = (interpreter.get_tensor(out["index"]).astype(np.float32) - output_zero) * output_scale
            quantized.append(float(scores[0, 1]))
        return floats, quantized, saturation
    validation = partitions["validation"]
    vf, vq, vs = predictions(validation)
    threshold = speech_threshold([r["label"] for r in validation], vq)
    float_threshold = speech_threshold([r["label"] for r in validation], vf)
    low, high = max(0, threshold - config["uncertainty_margin"]), min(1, threshold + config["uncertainty_margin"])
    fl, fh = max(0, float_threshold - config["uncertainty_margin"]), min(1, float_threshold + config["uncertainty_margin"])
    report = {"status": "smoke_only_not_model_quality_evidence" if config["smoke_only"] else "weak_label_dataset_evaluation_only",
        "languages_evaluated": list(languages), "tamil_evaluated": "Tamil" in languages,
        "locked_test_evaluated": evaluate_test, "validation_int8": speech_group_metrics(validation, vq, threshold, low, high, languages),
        "validation_float": speech_group_metrics(validation, vf, float_threshold, fl, fh, languages),
        "validation_float_int8_mean_absolute_score_difference": float(np.mean(np.abs(np.array(vf) - np.array(vq)))),
        "validation_input_saturation_fraction": float(np.mean(vs)),
        "thresholds": {"int8": threshold, "float": float_threshold, "uncertain_low": low, "uncertain_high": high, "selected_on": "validation only"},
        "test_int8": None, "test_float": None, "model_bytes": len(blob), "model_sha256": speech_sha(tflite),
        "size_objective_met": len(blob) <= config["model_size_objective_bytes"], "hardware_tested": False, "clinical_validation": False}
    prediction_rows = {"validation": [{"source_id": r["source_id"], "window_index": r["window_index"], "label": r["label"], "language": r["language"], "float_score": f, "int8_score": q} for r, f, q in zip(validation, vf, vq)]}
    if evaluate_test:
        test = partitions["test"]
        tfloats, tq, ts = predictions(test)
        report.update(test_int8=speech_group_metrics(test, tq, threshold, low, high, languages),
                      test_float=speech_group_metrics(test, tfloats, float_threshold, fl, fh, languages),
                      test_float_int8_mean_absolute_score_difference=float(np.mean(np.abs(np.array(tfloats) - np.array(tq)))),
                      test_input_saturation_fraction=float(np.mean(ts)))
        prediction_rows["test"] = [{"source_id": r["source_id"], "window_index": r["window_index"], "label": r["label"], "language": r["language"], "float_score": f, "int8_score": q} for r, f, q in zip(test, tfloats, tq)]
    speech_json(output_dir / "metrics.json", report)
    speech_json(output_dir / "predictions.json", prediction_rows)
    def tensor(info):
        return {"name": info["name"], "shape": info["shape"].tolist(), "dtype": info["dtype"].__name__,
                "scale": float(info["quantization"][0]), "zero_point": int(info["quantization"][1])}
    matrix = tf.signal.linear_to_mel_weight_matrix(40, 257, 16000, config["lower_edge_hz"], config["upper_edge_hz"]).numpy()
    window = tf.signal.hann_window(480, periodic=True).numpy()
    matrix.astype("<f4").tofile(output_dir / "mel-weights-f32le.bin")
    window.astype("<f4").tofile(output_dir / "hann480-f32le.bin")
    # Convenient Arduino C++ coefficient data; the teammate still implements and
    # verifies capture/DSP. Dense mel coefficients consume 41,120 flash bytes.
    def c_floats(name, values):
        flat = values.reshape(-1)
        lines = [", ".join(f"{float(v):.9e}f" for v in flat[i:i + 8]) + "," for i in range(0, len(flat), 8)]
        return f"const float {name}[{len(flat)}] = {{\n" + "\n".join(lines) + "\n};\n"
    (output_dir / "speech_dsp_data.h").write_text(
        "#pragma once\n// Include in exactly one C++ translation unit. No DSP implementation implied.\n"
        + c_floats("g_speech_mel_weights", matrix) + c_floats("g_speech_hann", window)
        + f"const float g_speech_feature_mean = {normalization['mean']:.9e}f;\n"
        + f"const float g_speech_feature_std = {normalization['std']:.9e}f;\n", encoding="utf-8")
    contract = {"schema_version": 1, "model_version": config["run_name"], "preprocessing_version": "audio16k-logmel40-480-320-v1",
        "task": "speech_presence_not_transcription", "model_sha256": report["model_sha256"],
        "training_languages": list(languages), "unassessed_languages": ["Tamil"] if "Tamil" not in languages else [],
        "input": tensor(inp), "output": tensor(out), "label_order": SPEECH_LABELS, "speech_score_index": 1,
        "dsp": {"native_input": "16000 signed little-endian PCM16 mono samples; divide by 32768", "sample_rate_hz": 16000,
                "frame_length": 480, "frame_step": 320, "frames": 49, "pad_end": False,
                "window": "periodic Hann; exported 480 float32 coefficients", "fft_length": 512,
                "spectrum": "unnormalized RFFT power real^2+imag^2; 257 bins", "mel_shape": [257, 40],
                "mel_matrix": "TensorFlow HTK-style linear_to_mel_weight_matrix; row-major exported coefficients",
                "mel_edges_hz": [config["lower_edge_hz"], config["upper_edge_hz"]], "log": f"natural log(max(mel_power, {config['log_floor']}))",
                "normalization": normalization, "shape": [1, 49, 40, 1],
                "quantize": "clip(round_ties_to_even(feature/input_scale + input_zero_point), -128, 127)",
                "tail": "Final 160 samples of the 1-second window are outside the non-padded STFT frames",
                "host_dataset_resampling": "scipy resample_poly with gcd ratio, Kaiser5, constant padding; native 16k board capture needs no resampling"},
        "thresholds": report["thresholds"], "decision": "speech if score >= uncertain_high; non_speech if score <= uncertain_low; else uncertain",
        "scores": "Dequantized softmax output; do not apply softmax again; not calibrated confidence.",
        "dsp_sha256": {name: speech_sha(output_dir / name) for name in ("mel-weights-f32le.bin", "hann480-f32le.bin")},
        "microcontroller_status": "UNVERIFIED: classifier file excludes DSP buffers/weights and capture; measure real Arduino runtime/arena/heap/timings.",
        "quality": "Missing/clipped/unusable capture requires independent measured firmware handling and null score; no hallucination verdict.",
        "weak_labels": True}
    speech_json(output_dir / "model-contract.json", contract)
    lines = [", ".join(f"0x{b:02x}" for b in blob[i:i + 16]) + "," for i in range(0, len(blob), 16)]
    (output_dir / "speech_model_data.h").write_text("#pragma once\n// Include in exactly one C++ translation unit.\nalignas(16) const unsigned char g_speech_model[] = {\n" + "\n".join(lines) + f"\n}};\nconst unsigned int g_speech_model_len = {len(blob)};\n")
    # Train-only corpus fixtures plus a digital-silence DSP diagnostic, never test tuning inputs.
    for i, row in enumerate(representative_speech_rows(partitions["train"], len(languages) + 1, config["seed"], languages)):
        fixture = output_dir / "fixtures" / f"train-{i}"
        fixture.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(row["pcm_path"], fixture / "input-pcm16le.bin")
        features = row_features(row)
        features.astype("<f4").tofile(fixture / "normalized-logmel-f32le.bin")
        encoded = quantize(features)
        encoded.tofile(fixture / "input-int8.bin")
        interpreter.set_tensor(inp["index"], encoded)
        interpreter.invoke()
        raw_out = interpreter.get_tensor(out["index"])
        speech_json(fixture / "reference.json", {"source": row, "int8_output": raw_out.tolist(),
            "dequantized_output": ((raw_out.astype(np.float32) - output_zero) * output_scale).tolist(),
            "float_output": model(features, training=False).numpy().tolist(),
            "input_sha256": speech_sha(fixture / "input-int8.bin"), "features_sha256": speech_sha(fixture / "normalized-logmel-f32le.bin")})
    quiet = output_dir / "fixtures" / "digital-silence-dsp-only"
    quiet.mkdir(exist_ok=True)
    np.zeros(16000, dtype="<i2").tofile(quiet / "input-pcm16le.bin")
    silence = (raw_logmel(tf.zeros([1, 16000]), config).numpy() - normalization["mean"]) / normalization["std"]
    silence.astype("<f4").tofile(quiet / "normalized-logmel-f32le.bin")
    quantize(silence[..., None]).tofile(quiet / "input-int8.bin")
    speech_json(quiet / "reference.json", {"diagnostic_only": True, "not_a_microphone_quality_check": True,
                                           "raw_logmel_expected": math.log(config["log_floor"])})
    speech_json(output_dir / "operator-inventory.json", {"operators": sorted({x["op_name"] for x in interpreter._get_ops_details()}),
        "diagnostic_only": True, "note": "Private desktop API; no proof of TFLM/Arduino support; DSP is outside this graph."})
    print(json.dumps(report, indent=2))
    return report


def bundle_speech_run(run_dir):
    run_dir = Path(run_dir)
    return shutil.make_archive(str(run_dir.parent / (run_dir.name + "-evidence")), "zip", root_dir=run_dir)


def synthetic_speech_data(config, data_root, run_dir):
    """Cheap executable smoke inputs, explicitly NOT English/Tamil recordings."""
    import numpy as np

    validate_speech_config(config)
    if not config["smoke_only"]:
        raise ValueError("Synthetic inputs require smoke_only=True; never use them for dataset accuracy.")
    data_root, run_dir = Path(data_root), Path(run_dir)
    data_root.mkdir(parents=True, exist_ok=True)
    run_dir.mkdir(parents=True, exist_ok=True)
    if (run_dir / "config.json").exists() and json.loads((run_dir / "config.json").read_text()) != config:
        raise ValueError("Choose a new run_name for changed smoke settings.")
    speech_json(run_dir / "config.json", config)
    rng = np.random.default_rng(config["seed"])
    languages = speech_languages(config)
    partitions = {s: [] for s in SPLITS}
    for split in SPLITS:
        for language, label, count in ([(language, 1, config["positive_recordings_per_language"][split]) for language in languages]
                                      + [(None, 0, config["negative_windows"][split])]):
            for i in range(count):
                source = f"synthetic:{split}:{language}:{i}"
                # Random signals exercise DSP, model and grouping plumbing only.
                values = rng.normal(0, .03, 16000)
                if label:
                    values += .1 * np.sin(np.arange(16000) * 2 * np.pi * rng.uniform(100, 700) / 16000)
                pcm = np.clip(np.rint(values * 32768), -32768, 32767).astype("<i2")
                path = data_root / (hashlib.sha256(source.encode()).hexdigest() + ".pcm")
                pcm.tofile(path)
                digest = speech_sha(path)
                partitions[split].append({"source_id": source, "group_id": source, "source": "SYNTHETIC_NOT_LANGUAGE_DATA",
                    "language": language, "label": label, "split": split, "window_index": 0, "pcm_path": str(path),
                    "source_sha256": digest, "pcm_sha256": digest, "annotation": "synthetic diagnostic label only"})
    partitions, _ = audit_speech_duplicates(partitions, languages)
    speech_json(run_dir / "manifest.json", partitions)
    speech_json(run_dir / "data-audit.json", {"synthetic_only": True, "actual_English_or_Tamil_audio": False,
        "languages": list(languages),
        "note": "Language fields are dummy group labels exercising reports; not real language recordings.",
        "counts": {s: len(rows) for s, rows in partitions.items()}, "manifest_sha256": speech_sha(run_dir / "manifest.json")})
    return partitions
