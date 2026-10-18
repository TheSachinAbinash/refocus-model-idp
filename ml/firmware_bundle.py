"""Build a portable handoff exclusively from verified frozen export artifacts."""
import argparse
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

from ml.firmware_verify import inside, read_json, sha256, verify_bundle, write_json

ROOT = Path(__file__).resolve().parents[1]


def validate_source(root, expected, kind):
    root = Path(root)
    model = root/"export"/expected["filename"]
    if model.stat().st_size != expected["bytes"] or sha256(model) != expected["sha256"]:
        raise ValueError(f"{kind}: classifier differs from frozen candidate.")
    if sha256(root/"manifest.json") != expected["manifest_sha256"]:
        raise ValueError(f"{kind}: source manifest differs from frozen candidate.")
    contract = read_json(root/"export/model-contract.json")
    if "contract_sha256" in expected and sha256(root/"export/model-contract.json") != expected["contract_sha256"]:
        raise ValueError(f"{kind}: model contract checksum differs from frozen evidence.")
    metrics = read_json(root/"export/metrics.json")
    lock = read_json(root/"locked-test-lock.json")
    identity = {"model_sha256":expected["sha256"], "manifest_sha256":expected["manifest_sha256"]}
    if kind == "speech":
        for name,digest in expected.get("dsp_files_sha256",{}).items():
            if sha256(inside(root/"export",name)) != digest:
                raise ValueError(f"Frozen speech DSP file changed: {name}")
        norm = root/"normalization.json"
        if sha256(norm) != expected["normalization_sha256"]:
            raise ValueError("Speech normalization differs from frozen candidate.")
        identity["normalization_sha256"] = expected["normalization_sha256"]
        if contract["dsp"]["normalization"] != read_json(norm):
            raise ValueError("Speech contract normalization differs from saved normalization.")
        for name, digest in contract["dsp_sha256"].items():
            if sha256(inside(root/"export",name)) != digest:
                raise ValueError(f"Speech DSP coefficient checksum mismatch: {name}")
        if metrics["languages_evaluated"] != ["English"] or contract["training_languages"] != ["English"]:
            raise ValueError("Frozen speech candidate must remain English only.")
    if lock != identity or metrics["model_sha256"] != expected["sha256"] or not metrics["locked_test_evaluated"]:
        raise ValueError(f"{kind}: test lock/report identity mismatch.")
    version = contract.get("preprocessing_version",contract.get("preprocessing",{}).get("version"))
    if (contract["model_version"] != expected["version"] or contract["model_sha256"] != expected["sha256"] or
            version != expected["preprocessing_version"] or contract["input"]["shape"] != expected["input_shape"] or
            contract["label_order"] != expected["labels"] or contract["input"]["dtype"] != "int8" or
            contract["output"]["dtype"] != "int8" or contract["output"]["shape"] != [1,2]):
        raise ValueError(f"{kind}: model contract differs from frozen specification.")
    for key, pinned in (("int8","binary_threshold"),("uncertain_low","uncertain_low"),("uncertain_high","uncertain_high")):
        if not math.isclose(contract["thresholds"][key],expected[pinned],rel_tol=0,abs_tol=1e-12):
            raise ValueError(f"{kind}: threshold changed: {key}")
        if contract["thresholds"][key] != metrics["thresholds"][key]:
            raise ValueError(f"{kind}: threshold/report mismatch.")
    header = (root/"export"/expected["header"]).read_text(encoding="utf-8")
    if bytes(int(v,16) for v in re.findall(r"0x([0-9a-fA-F]{2})\b",header)) != model.read_bytes():
        raise ValueError(f"{kind}: C header bytes do not match the classifier.")
    return contract


def build_bundle(repo, evidence, output, bundle_id="refocus-firmware-v1"):
    repo, evidence, output = Path(repo), Path(evidence), Path(output)
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,90}",bundle_id):
        raise ValueError("Use a safe lowercase bundle identity.")
    destination = output.with_suffix("")
    if output.suffix != ".zip" or output.exists() or destination.exists():
        raise ValueError("Choose a fresh .zip output and matching extracted-directory name.")
    pins = read_json(repo/"ml/frozen-models.json")
    contracts = {kind:validate_source(evidence/pin["evidence_folder"],pin,kind) for kind,pin in pins["models"].items()}
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="firmware-stage-",dir=output.parent) as directory:
        stage = Path(directory)/bundle_id
        stage.mkdir()
        def copy(source, name):
            source = Path(source)
            if source.is_symlink() or not source.is_file():
                raise ValueError(f"Expected a regular source artifact: {source}")
            target = inside(stage,name)
            target.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(source,target)
            return target
        manifest = {"schema_version":1,"bundle_id":bundle_id,"created_at_utc":datetime.now(timezone.utc).isoformat(),
                    "models":{},"fixtures":[],"evidence_kind":"frozen_dataset_candidates_and_train_only_numerical_fixtures",
                    "hardware_verified":False}
        manifest["source_commit"] = subprocess.check_output(["git","rev-parse","HEAD"],cwd=repo,text=True).strip()
        manifest["source_tree_dirty"] = bool(subprocess.check_output(["git","status","--porcelain"],cwd=repo,text=True).strip())
        credits = []
        for kind,pin in pins["models"].items():
            root = evidence/pin["evidence_folder"]
            prefix = f"models/{kind}"
            for name in (pin["filename"],pin["header"],"model-contract.json","operator-inventory.json"):
                copy(root/"export"/name,f"{prefix}/{name}")
            model = {"version":pin["version"],"sha256":pin["sha256"],"bytes":pin["bytes"],
                     "path":f"{prefix}/{pin['filename']}","contract":f"{prefix}/model-contract.json",
                     "preprocessing_version":pin["preprocessing_version"],"manifest_sha256":pin["manifest_sha256"]}
            for name in ("config.json","data-audit.json","locked-test-lock.json"):
                copy(root/name,f"evidence/{kind}/{name}")
            copy(root/"export/metrics.json",f"evidence/{kind}/metrics.json")
            if kind == "person":
                copy(root/"initialization.json",f"evidence/{kind}/initialization.json")
                copy(root/"selection.json",f"evidence/{kind}/selection.json")
            else:
                for name in ("hann480-f32le.bin","mel-weights-f32le.bin","speech_dsp_data.h"):
                    copy(root/"export"/name,f"{prefix}/{name}")
                copy(root/"normalization.json",f"{prefix}/normalization.json")
                copy(root/"batchnorm-recovery.json",f"evidence/{kind}/batchnorm-recovery.json")
                model.update(hann=f"{prefix}/hann480-f32le.bin",mel=f"{prefix}/mel-weights-f32le.bin",
                             normalization_sha256=pin["normalization_sha256"])
                attribution = root/"source-attribution"
                if not attribution.is_dir():
                    raise ValueError("Speech source attribution is missing.")
                for path in sorted(attribution.rglob("*")):
                    if path.is_file():
                        relative = path.relative_to(attribution).as_posix()
                        if path.suffix.lower() not in (".txt",".md",".csv",".tsv",".html") and not path.name.startswith("LICENSE"):
                            raise ValueError(f"Unexpected file in source attribution: {relative}")
                        copy(path,f"attribution/speech/{relative}")
            manifest["models"][kind] = model
            classifier_count,diagnostic_count = 0,0
            train_sources = read_json(root/"manifest.json")["train"]
            for fixture_dir in sorted((root/"export/fixtures").iterdir()):
                if not fixture_dir.is_dir() or fixture_dir.is_symlink():
                    raise ValueError("Unexpected fixture directory entry.")
                reference = read_json(fixture_dir/"reference.json")
                diagnostic = reference.get("diagnostic_only",False)
                if diagnostic:
                    if kind != "speech" or fixture_dir.name != "digital-silence-dsp-only":
                        raise ValueError("Unexpected diagnostic fixture.")
                    diagnostic_count += 1
                else:
                    if reference["source"]["split"] != "train":
                        raise ValueError("Only training fixtures may enter the firmware bundle.")
                    if reference["source"] not in train_sources:
                        raise ValueError("Fixture source is not a member of the frozen training manifest.")
                    classifier_count += 1
                fixture_prefix = f"{prefix}/fixtures/{fixture_dir.name}"
                required = ["reference.json","input-int8.bin"] + (["input-rgb96.bin"] if kind == "person" else ["input-pcm16le.bin","normalized-logmel-f32le.bin"])
                for name in required:
                    copy(fixture_dir/name,f"{fixture_prefix}/{name}")
                expected_input_bytes = math.prod(pin["input_shape"])
                if (fixture_dir/"input-int8.bin").stat().st_size != expected_input_bytes:
                    raise ValueError("Invalid quantized fixture length.")
                raw_name,raw_bytes = ("input-rgb96.bin",27648) if kind == "person" else ("input-pcm16le.bin",32000)
                if (fixture_dir/raw_name).stat().st_size != raw_bytes:
                    raise ValueError("Invalid native fixture input length.")
                compare = {"input-int8.bin":{"path":f"{fixture_prefix}/input-int8.bin","encoding":"int8"}}
                if kind == "speech":
                    if (fixture_dir/"normalized-logmel-f32le.bin").stat().st_size != 7840:
                        raise ValueError("Invalid feature fixture length.")
                    compare["normalized-logmel-f32le.bin"] = {"path":f"{fixture_prefix}/normalized-logmel-f32le.bin","encoding":"float32le"}
                if not diagnostic:
                    checks = {"rgb_sha256":"input-rgb96.bin","int8_sha256":"input-int8.bin"} if kind == "person" else {"input_sha256":"input-int8.bin","features_sha256":"normalized-logmel-f32le.bin"}
                    for key,name in checks.items():
                        if sha256(fixture_dir/name) != reference[key]:
                            raise ValueError(f"Reference checksum mismatch: {kind}/{fixture_dir.name}/{name}")
                    if kind == "person" and sha256(fixture_dir/raw_name) != reference["source"]["rgb_sha256"]:
                        raise ValueError("Person RGB fixture hash differs from frozen manifest source.")
                    if kind == "speech" and sha256(fixture_dir/raw_name) != reference["source"]["pcm_sha256"]:
                        raise ValueError("Speech PCM fixture source hash mismatch.")
                fixture = {"id":f"{kind}/{fixture_dir.name}","model":kind,"diagnostic_only":diagnostic,
                           "source_input":f"{fixture_prefix}/{raw_name}","compare_artifacts":compare}
                if not diagnostic:
                    fixture["output_int8"] = reference["int8_output"][0]
                manifest["fixtures"].append(fixture)
                if kind == "person":
                    source = reference["source"]
                    credits.append(f"- Image {source['image_id']}: {source['source_url']}; original {source['flickr_url']}; {source['license']['name']}: {source['license']['url']}")
            if classifier_count != pin["classifier_fixtures"] or diagnostic_count != int(kind == "speech"):
                raise ValueError(f"Unexpected frozen fixture coverage for {kind}.")
        for name in ("device-contract.md","hardware-api-update.md","device-logs.md"):
            copy(repo/"docs"/name,f"docs/{name}")
        copy(repo/"ml/FROZEN_MODELS.md","ml/FROZEN_MODELS.md")
        copy(repo/"ml/frozen-models.json","ml/frozen-models.json")
        copy(repo/"ml/firmware_verify.py","tools/verify_firmware.py")
        for name in ("device-check.v1.schema.json","heartbeat.v1.schema.json","remote-command.v1.schema.json","command-ack.v1.schema.json","device-logs.v1.schema.json","openapi.json"):
            copy(repo/"packages/contracts"/name,f"packages/contracts/{name}")
        for name in ("check.v1.json","heartbeat.v1.json"):
            copy(repo/"packages/contracts/fixtures"/name,f"packages/contracts/fixtures/{name}")
        copy(repo/"ml/FIRMWARE_HANDOFF.md","README.md")
        (stage/"ATTRIBUTION.md").write_text("# Source attribution\n\nTraining-only person image fixtures retain their individual licenses and source metadata below. Speech fixtures derive from Speech Commands v0.02 (CC BY4.0) and ESC-50 (CC BY-NC3.0); original licenses/metadata are in attribution/speech. This bundle is for the academic demonstrator. TensorFlow/Keras runtimes are not redistributed. Full source attribution/license conditions remain applicable.\n\n"+"\n".join(credits)+"\n",encoding="utf-8")
        manifest["files"] = {p.relative_to(stage).as_posix():{"sha256":sha256(p),"bytes":p.stat().st_size}
                             for p in sorted(stage.rglob("*")) if p.is_file()}
        write_json(stage/"bundle-manifest.json",manifest)
        verify_bundle(stage)
        with zipfile.ZipFile(output,"x",compression=zipfile.ZIP_DEFLATED,compresslevel=9) as archive:
            for path in sorted(stage.rglob("*")):
                if path.is_file():
                    archive.write(path,f"{bundle_id}/{path.relative_to(stage).as_posix()}")
        stage.rename(destination)
    return {"zip":str(output),"directory":str(destination),"zip_sha256":sha256(output),
            "bundle_id":bundle_id,"files":len(manifest["files"]),"fixtures":len(manifest["fixtures"])}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence",type=Path,default=ROOT/".local/ml-evidence")
    parser.add_argument("--output",type=Path,default=ROOT/".local/hardware-handoff/refocus-firmware-v1.zip")
    parser.add_argument("--bundle-id",default="refocus-firmware-v1")
    args = parser.parse_args(argv)
    try:
        print(json.dumps(build_bundle(ROOT,args.evidence,args.output,args.bundle_id),indent=2))
    except (ValueError,KeyError,OSError,subprocess.SubprocessError) as error:
        parser.exit(2,f"Bundle build failed: {error}\n")


if __name__ == "__main__":
    main()
