"""Install verified portable Windows tools under .local; no global PATH/registry changes."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
LOCAL = ROOT / '.local'
JDK_NAME = 'microsoft-jdk-17.0.20.1-windows-x64.zip'
JDK_URL = 'https://aka.ms/download-jdk/' + JDK_NAME
SDK_NAME = 'commandlinetools-win-15859902_latest.zip'
SDK_URL = 'https://dl.google.com/android/repository/' + SDK_NAME
SDK_SHA = '90ae805d20434428bffcb699c290860f19bb5f66a67e6b330067e3de801fb04a'


def download(url, destination, expected):
    if not destination.exists() or hashlib.sha256(destination.read_bytes()).hexdigest() != expected:
        temporary = destination.with_suffix('.partial')
        with urllib.request.urlopen(url, timeout=60) as source, temporary.open('wb') as output:
            while block := source.read(1024 * 1024):
                output.write(block)
        if hashlib.sha256(temporary.read_bytes()).hexdigest() != expected:
            raise RuntimeError('Downloaded archive failed SHA-256 verification: ' + destination.name)
        temporary.replace(destination)
    print('Verified ' + destination.name, flush=True)


def extract(archive, target, prefix=None):
    target.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive) as package:
        for member in package.infolist():
            if prefix and not member.filename.startswith(prefix):
                continue
            name = member.filename[len(prefix):] if prefix else member.filename
            path = (target / name).resolve()
            if not path.is_relative_to(target.resolve()):
                raise RuntimeError('Archive member escapes target directory')
            if member.is_dir():
                path.mkdir(parents=True, exist_ok=True)
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(package.read(member))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--accept-sdk-license', action='store_true', help='Confirm acceptance of https://developer.android.com/studio#terms-and-conditions')
    args = parser.parse_args()
    if not args.accept_sdk_license:
        raise SystemExit('Review and accept the Android SDK terms before using --accept-sdk-license.')
    downloads = LOCAL / 'tool-downloads'
    downloads.mkdir(parents=True, exist_ok=True)
    checksum = urllib.request.urlopen(JDK_URL + '.sha256sum.txt', timeout=30).read().decode()
    match = re.search(r'\b[0-9a-fA-F]{64}\b', checksum)
    if not match:
        raise RuntimeError('Vendor checksum response is invalid')
    with ThreadPoolExecutor(max_workers=2) as workers:
        jobs = [workers.submit(download, JDK_URL, downloads / JDK_NAME, match.group(0).lower()),
                workers.submit(download, SDK_URL, downloads / SDK_NAME, SDK_SHA)]
        for job in jobs:
            job.result()
    java_root = LOCAL / 'java'
    extract(downloads / JDK_NAME, java_root)
    java_home = next(path.parent.parent for path in java_root.glob('*/bin/java.exe'))
    sdk_root = LOCAL / 'android-sdk'
    extract(downloads / SDK_NAME, sdk_root / 'cmdline-tools/latest', prefix='cmdline-tools/')
    (LOCAL / 'android-toolchain.json').write_text(json.dumps({'java_home': str(java_home), 'sdk_root': str(sdk_root)}, indent=2), encoding='utf-8')
    print('Portable JDK and SDK command-line tools are ready under .local.', flush=True)


if __name__ == '__main__':
    main()
