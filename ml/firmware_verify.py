"""Portable bundle integrity, desktop replay and board-dump comparison CLI.

Copied unchanged into the firmware bundle. Integrity/compare use only Python's
standard library; desktop replay additionally needs NumPy and TensorFlow 2.20.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path, PurePosixPath
import struct
import sys


def read_json(path):
    def reject(value):
        raise ValueError(f"Non-finite JSON number: {value}")
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError(f"Duplicate JSON key: {key}")
            result[key] = value
        return result
    return json.loads(Path(path).read_text(encoding="utf-8"), parse_constant=reject, object_pairs_hook=unique)


def write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def inside(root, name):
    """Portable relative paths only; symlink escapes and Windows paths fail."""
    if not isinstance(name, str) or not name or "\\" in name or ":" in name:
        raise ValueError(f"Invalid relative path: {name!r}")
    part = PurePosixPath(name)
    if part.is_absolute() or any(p in (".", "..") for p in name.split("/")):
        raise ValueError(f"Unsafe relative path: {name!r}")
    target = (Path(root) / Path(*part.parts)).resolve()
    if not target.is_relative_to(Path(root).resolve()):
        raise ValueError(f"Path escapes root: {name}")
    return target


def verify_bundle(bundle):
    bundle = Path(bundle)
    manifest = read_json(bundle / "bundle-manifest.json")
    if manifest.get("schema_version") != 1 or not manifest.get("files"):
        raise ValueError("Unsupported or empty bundle manifest.")
    for name, entry in manifest["files"].items():
        path = inside(bundle, name)
        if not path.is_file() or path.stat().st_size != entry["bytes"] or sha256(path) != entry["sha256"]:
            raise ValueError(f"Bundle checksum/length mismatch: {name}")
    for name, model in manifest["models"].items():
        if model["path"] not in manifest["files"] or model["contract"] not in manifest["files"]:
            raise ValueError("Model/contract missing from integrity inventory.")
        if sha256(inside(bundle, model["path"])) != model["sha256"]:
            raise ValueError(f"Model identity mismatch: {name}")
        contract = read_json(inside(bundle, model["contract"]))
        if contract["model_sha256"] != model["sha256"] or contract["model_version"] != model["version"]:
            raise ValueError(f"Model contract mismatch: {name}")
    ids = [f["id"] for f in manifest["fixtures"]]
    if not ids or len(ids) != len(set(ids)):
        raise ValueError("Missing or duplicate bundle fixture identities.")
    for fixture in manifest["fixtures"]:
        if fixture["model"] not in manifest["models"]:
            raise ValueError("Fixture references an unknown model.")
        for name in [fixture["source_input"], *(a["path"] for a in fixture["compare_artifacts"].values())]:
            if name not in manifest["files"]:
                raise ValueError("Fixture artifact missing from integrity inventory.")
    return manifest


def observation(raw, contract):
    score = (raw[1] - contract["output"]["zero_point"]) * contract["output"]["scale"]
    limits = contract["thresholds"]
    return "detected" if score >= limits["uncertain_high"] else "not_detected" if score <= limits["uncertain_low"] else "uncertain"


def int8_vector(value):
    if not isinstance(value, list) or len(value) != 2 or any(type(v) is not int or not -128 <= v <= 127 for v in value):
        raise ValueError("output_int8 must contain exactly two signed INT8 integers.")
    return value


def compare_artifact(expected, actual, kind, input_lsb, feature_atol, feature_rtol):
    expected, actual = Path(expected).read_bytes(), Path(actual).read_bytes()
    if len(expected) != len(actual) or not expected:
        raise ValueError(f"Artifact byte length differs: expected {len(expected)}, received {len(actual)}.")
    if kind == "int8":
        a = struct.unpack(f"{len(expected)}b", expected)
        b = struct.unpack(f"{len(actual)}b", actual)
        delta = [abs(x - y) for x, y in zip(a, b)]
        return {"pass": max(delta) <= input_lsb, "max_absolute_lsb": max(delta),
                "different_values": sum(d != 0 for d in delta), "count": len(a), "allowed_lsb": input_lsb}
    if kind != "float32le" or len(expected) % 4:
        raise ValueError("Unsupported fixture artifact encoding.")
    a = struct.unpack(f"<{len(expected)//4}f", expected)
    b = struct.unpack(f"<{len(actual)//4}f", actual)
    if any(not math.isfinite(x) for x in (*a, *b)):
        raise ValueError("Non-finite reference or device feature values.")
    delta = [abs(x-y) for x, y in zip(a, b)]
    outside = sum(d > feature_atol + feature_rtol * abs(x) for x, d in zip(a, delta))
    return {"pass": outside == 0, "max_absolute_error": max(delta),
            "rmse": math.sqrt(sum(d*d for d in delta)/len(delta)), "outside_tolerance": outside,
            "count": len(a), "atol": feature_atol, "rtol": feature_rtol}


def compare_report(bundle, report_path, *, input_lsb=0, output_lsb=1, feature_atol=1e-4, feature_rtol=1e-5):
    if (type(input_lsb) is not int or type(output_lsb) is not int or
            min(input_lsb, output_lsb) < 0 or max(input_lsb, output_lsb) > 255 or
            any(not math.isfinite(x) or x < 0 for x in (feature_atol, feature_rtol))):
        raise ValueError("Tolerances must be finite and nonnegative; INT8 tolerances are integer 0..255.")
    manifest = verify_bundle(bundle)
    report = read_json(report_path)
    if not isinstance(report,dict):
        raise ValueError("Report must be a JSON object.")
    if report.get("schema_version") != 1 or report.get("bundle_id") != manifest["bundle_id"]:
        raise ValueError("Report belongs to a different bundle/schema.")
    if report.get("bundle_manifest_sha256") != sha256(Path(bundle)/"bundle-manifest.json"):
        raise ValueError("Report manifest digest does not match this bundle.")
    provenance = report.get("provenance")
    if provenance not in ("desktop_diagnostic", "hardware_reported"):
        raise ValueError("Report must declare desktop_diagnostic or hardware_reported provenance.")
    if provenance == "hardware_reported":
        details = report.get("hardware", {})
        if not isinstance(details,dict) or any(not isinstance(details.get(k), str) or not details[k].strip() for k in ("board", "firmware_version", "inference_runtime")):
            raise ValueError("Hardware report needs board, firmware_version and inference_runtime.")
    fixtures = {f["id"]: f for f in manifest["fixtures"]}
    results = report.get("results")
    if not isinstance(results, list):
        raise ValueError("Report results must be a list.")
    seen, checked = set(), []
    for row in results:
        if not isinstance(row,dict) or not isinstance(row.get("artifacts"),dict):
            raise ValueError("Each fixture result needs an artifacts object.")
        fixture_id = row.get("fixture_id")
        if fixture_id not in fixtures or fixture_id in seen:
            raise ValueError(f"Unknown/duplicate fixture: {fixture_id}")
        seen.add(fixture_id)
        fixture = fixtures[fixture_id]
        model = manifest["models"][fixture["model"]]
        if row.get("model_sha256") != model["sha256"] or row.get("preprocessing_version") != model["preprocessing_version"]:
            raise ValueError(f"Wrong model/preprocessing identity: {fixture_id}")
        item = {"fixture_id": fixture_id, "diagnostic_only": fixture["diagnostic_only"], "artifacts": {}}
        for name, spec in fixture["compare_artifacts"].items():
            if name not in row.get("artifacts", {}):
                raise ValueError(f"Missing {name} dump for {fixture_id}")
            item["artifacts"][name] = compare_artifact(
                inside(bundle, spec["path"]), inside(Path(report_path).parent, row["artifacts"][name]),
                spec["encoding"], input_lsb, feature_atol, feature_rtol)
        if not fixture["diagnostic_only"]:
            expected = int8_vector(fixture["output_int8"])
            actual = int8_vector(row.get("output_int8"))
            contract = read_json(inside(bundle, model["contract"]))
            delta = max(abs(x-y) for x, y in zip(expected, actual))
            policy_match = observation(expected, contract) == observation(actual, contract)
            item["output"] = {"pass": delta <= output_lsb and policy_match, "expected_int8": expected,
                              "actual_int8": actual, "max_absolute_lsb": delta, "allowed_lsb": output_lsb,
                              "expected_observation": observation(expected, contract),
                              "actual_observation": observation(actual, contract), "policy_match": policy_match}
        elif row.get("output_int8") is not None:
            raise ValueError("Silence fixture is DSP-only; do not attach classifier/quality claims.")
        item["pass"] = all(x["pass"] for x in item["artifacts"].values()) and item.get("output", {"pass": True})["pass"]
        checked.append(item)
    missing = sorted(set(fixtures)-seen)
    passed = not missing and all(x["pass"] for x in checked)
    return {"schema_version": 1, "bundle_id": manifest["bundle_id"], "pass": passed,
            "complete": not missing, "missing_fixtures": missing, "provenance": provenance,
            "hardware": report.get("hardware"), "hardware_verified_by_this_tool": False,
            "note": "Numerical fixture comparison only. Provenance is declared by the sender; no proof of physical capture, memory fit, timing or clinical performance.",
            "tolerances": {"input_lsb": input_lsb, "output_lsb": output_lsb, "feature_atol": feature_atol, "feature_rtol": feature_rtol},
            "results": checked}


def desktop_reference(bundle, output):
    """Independent NumPy preprocessing plus the frozen TFLite classifiers."""
    manifest = verify_bundle(bundle)
    output = Path(output)
    if output.exists():
        raise ValueError("Desktop output already exists; choose a fresh directory.")
    import numpy as np
    import tensorflow as tf

    output.mkdir(parents=True)
    results, interpreters = [], {}
    for fixture in manifest["fixtures"]:
        model_name = fixture["model"]
        model = manifest["models"][model_name]
        contract = read_json(inside(bundle, model["contract"]))
        work = output / "dumps" / fixture["id"]
        work.mkdir(parents=True)
        source = inside(bundle, fixture["source_input"])
        if model_name == "person":
            rgb = np.frombuffer(source.read_bytes(), dtype=np.uint8).reshape(1,96,96,3)
            features = rgb.astype(np.float32)/np.float32(127.5)-np.float32(1)
        else:
            pcm = np.frombuffer(source.read_bytes(), dtype="<i2").astype(np.float32)/np.float32(32768)
            dsp = contract["dsp"]
            hann = np.fromfile(inside(bundle, model["hann"]), dtype="<f4")
            mel = np.fromfile(inside(bundle, model["mel"]), dtype="<f4").reshape(257,40)
            frames = np.stack([pcm[i*320:i*320+480] for i in range(49)])
            fft = np.fft.rfft(frames * hann, n=512, axis=1)
            power = (fft.real**2 + fft.imag**2).astype(np.float32)
            logmel = np.log(np.maximum(power @ mel, np.float32(1e-6)))
            norm = dsp["normalization"]
            features = ((logmel-np.float32(norm["mean"]))/np.float32(norm["std"])).astype(np.float32)[None,...,None]
            features.astype("<f4").tofile(work/"normalized-logmel-f32le.bin")
        inp = contract["input"]
        encoded = np.clip(np.rint(features/np.float32(inp["scale"])+np.float32(inp["zero_point"])), -128,127).astype(np.int8)
        encoded.tofile(work/"input-int8.bin")
        row = {"fixture_id": fixture["id"], "model_sha256": model["sha256"],
               "preprocessing_version": model["preprocessing_version"],
               "artifacts": {name: (work/name).relative_to(output).as_posix() for name in fixture["compare_artifacts"]}}
        if not fixture["diagnostic_only"]:
            if model_name not in interpreters:
                interpreter = tf.lite.Interpreter(model_path=str(inside(bundle,model["path"])),num_threads=1)
                interpreter.allocate_tensors()
                if interpreter.get_input_details()[0]["shape"].tolist() != inp["shape"]:
                    raise ValueError("TFLite input shape differs from contract.")
                interpreters[model_name] = interpreter
            interpreter = interpreters[model_name]
            interpreter.set_tensor(interpreter.get_input_details()[0]["index"], encoded)
            interpreter.invoke()
            row["output_int8"] = interpreter.get_tensor(interpreter.get_output_details()[0]["index"])[0].tolist()
        results.append(row)
    result = {"schema_version": 1, "bundle_id": manifest["bundle_id"],
              "bundle_manifest_sha256": sha256(Path(bundle)/"bundle-manifest.json"),
              "provenance": "desktop_diagnostic", "environment": {"tensorflow": tf.__version__, "numpy": np.__version__, "python": sys.version},
              "results": results}
    write_json(output/"desktop-report.json", result)
    return output/"desktop-report.json"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="command",required=True)
    for name in ("integrity", "reference", "compare", "template"):
        sub = subs.add_parser(name)
        sub.add_argument("--bundle",type=Path,required=True,help="Extracted bundle directory")
        if name in ("reference", "template"):
            sub.add_argument("--output",type=Path,required=True)
        if name == "compare":
            sub.add_argument("--report",type=Path,required=True)
            sub.add_argument("--output",type=Path,required=True)
            sub.add_argument("--input-lsb",type=int,default=0)
            sub.add_argument("--output-lsb",type=int,default=1)
            sub.add_argument("--feature-atol",type=float,default=1e-4)
            sub.add_argument("--feature-rtol",type=float,default=1e-5)
    args = parser.parse_args(argv)
    try:
        manifest = verify_bundle(args.bundle)
        if args.command == "integrity":
            print(f"Integrity passed: {manifest['bundle_id']}, {len(manifest['files'])} files, {len(manifest['fixtures'])} fixtures.")
        elif args.command == "reference":
            print(desktop_reference(args.bundle,args.output))
        elif args.command == "compare":
            if args.output.exists():
                raise ValueError("Comparison output already exists; choose a fresh report path.")
            result = compare_report(args.bundle,args.report,input_lsb=args.input_lsb,output_lsb=args.output_lsb,
                                    feature_atol=args.feature_atol,feature_rtol=args.feature_rtol)
            write_json(args.output,result)
            print(json.dumps({k:v for k,v in result.items() if k != "results"},indent=2))
            return 0 if result["pass"] else 1
        else:
            if args.output.exists():
                raise ValueError("Template output already exists; refusing overwrite.")
            rows = [{"fixture_id": f["id"], "model_sha256": manifest["models"][f["model"]]["sha256"],
                     "preprocessing_version": manifest["models"][f["model"]]["preprocessing_version"],
                     "artifacts": {n:f"dumps/{f['id']}/{n}" for n in f["compare_artifacts"]}, "output_int8": None}
                    for f in manifest["fixtures"]]
            write_json(args.output,{"schema_version":1,"bundle_id":manifest["bundle_id"],
                "bundle_manifest_sha256":sha256(args.bundle/"bundle-manifest.json"),"provenance":"hardware_reported",
                "hardware":{"board":"","firmware_version":"","inference_runtime":""},"results":rows})
            print(args.output)
    except (ValueError, KeyError, TypeError, OSError, ImportError) as error:
        print(f"Verification failed: {error}",file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
