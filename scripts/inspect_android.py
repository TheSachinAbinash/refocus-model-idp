"""Verify the local demonstration APK; does not claim handset runtime acceptance."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import zipfile


ROOT = Path(__file__).resolve().parents[1]


def main():
    apk = ROOT / '.local/artifacts/refocus-demo.apk'
    toolchain = json.loads((ROOT / '.local/android-toolchain.json').read_text())
    expected_version = json.loads((ROOT / 'apps/mobile/app.json').read_text())['expo']['android']['versionCode']
    tools = Path(toolchain['sdk_root']) / 'build-tools/36.0.0'
    environment = os.environ.copy()
    temporary = ROOT / '.local/java-tmp'
    temporary.mkdir(parents=True, exist_ok=True)
    environment['JAVA_TOOL_OPTIONS'] = (
        f'-Djava.io.tmpdir="{temporary}" -Djdk.net.unixdomain.tmpdir="{temporary}"'
    )

    def run(arguments):
        return subprocess.run(arguments, check=True, capture_output=True,
                              text=True, env=environment).stdout

    badging = run([str(tools / 'aapt.exe'), 'dump', 'badging', str(apk)])
    manifest = run([str(tools / 'aapt.exe'), 'dump', 'xmltree', str(apk), 'AndroidManifest.xml'])
    signature = run([str(Path(toolchain['java_home']) / 'bin/java.exe'), '-jar',
                     str(tools / 'lib/apksigner.jar'), 'verify', '--verbose', str(apk)])
    if "package: name='org.refocus.research'" not in badging:
        raise RuntimeError('Unexpected APK package')
    if f"versionCode='{expected_version}'" not in badging or "application-label:'re:Focus'" not in badging:
        raise RuntimeError(f'Expected the re:Focus build with version code {expected_version}')
    if "sdkVersion:'24'" not in badging or "targetSdkVersion:'36'" not in badging:
        raise RuntimeError('Unexpected APK Android SDK requirements')
    if not re.search(r'usesCleartextTraffic.*0xffffffff', manifest):
        raise RuntimeError('Demo APK does not allow the intended local HTTP connection')
    if re.search(r'\bdebuggable.*0xffffffff', manifest):
        raise RuntimeError('Release APK unexpectedly permits debugging')
    with zipfile.ZipFile(apk) as package:
        if package.testzip() is not None:
            raise RuntimeError('APK archive integrity failed')
        entries = package.namelist()
        bundle = package.read('assets/index.android.bundle')
        architectures = sorted({name.split('/')[1] for name in entries if name.startswith('lib/')})
        if architectures != ['arm64-v8a', 'armeabi-v7a']:
            raise RuntimeError('Expected ARM64 and ARMv7 native libraries')
        if len(bundle) < 1000:
            raise RuntimeError('Bundled JavaScript is missing or empty')
        font_entries = [name for name in entries if name.endswith('.ttf')]
        font_licenses = [name for name in entries if name.startswith('assets/font-licenses/')]
        if len(font_entries) < 6 or len(font_licenses) != 3:
            raise RuntimeError('Bundled typography or its OFL licenses are missing')
        artwork = (ROOT / 'apps/mobile/assets/mobile-lakeside-v1.webp').read_bytes()
        if not any(package.read(name) == artwork for name in entries if name.endswith('.webp')):
            raise RuntimeError('Approved native login artwork is missing')
    report = {
        'file': apk.name,
        'sha256': hashlib.sha256(apk.read_bytes()).hexdigest(),
        'bytes': apk.stat().st_size,
        'package': 'org.refocus.research',
        'application_label': 're:Focus',
        'version_code': expected_version,
        'min_sdk': 24,
        'target_sdk': 36,
        'architectures': architectures,
        'bundled_javascript_bytes': len(bundle),
        'bundled_font_count': len(font_entries),
        'bundled_font_licenses': font_licenses,
        'approved_login_artwork_verified': True,
        'local_http_enabled': True,
        'signature_verified': True,
        'signature_checks': signature.strip().splitlines(),
        'handset_runtime_verified': False,
    }
    report_path = apk.with_suffix('.verification.json')
    report_path.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
