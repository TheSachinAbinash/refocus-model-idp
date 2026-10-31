# Local Android build and handset testing

The project owner selected local JDK/SDK setup and accepted Google's Android SDK terms. Portable tools and build caches live under ignored `.local`; no global PATH or registry changes are required.

## Toolchain

`scripts/setup_android.py --accept-sdk-license` downloads Microsoft OpenJDK 17 and Android command-line tools from their official sources, verifies SHA-256 checksums, and records tool paths in `.local/android-toolchain.json`. Review the [Android SDK terms](https://developer.android.com/studio#terms-and-conditions) before accepting them on another machine. Sources: [Microsoft OpenJDK downloads](https://learn.microsoft.com/en-us/java/openjdk/download), [Android command-line tools](https://developer.android.com/studio#command-tools).

Use SDK platform 36, build tools 36.0.0, platform tools, and NDK 27.1.12297006 for the pinned React Native version. `scripts/build_android.ps1` sets the local environment, regenerates the Expo native project, runs `assembleRelease`, and copies the result to `.local/artifacts/refocus-demo.apk`. It requests arm64-v8a and armeabi-v7a by default. The release variant contains the JS bundle and does not require Metro.

The demo uses the template's local debug signing identity for an installable research APK. It is not a Play Store release or a production signing setup. The local HTTP flag is enabled for LAN testing; the app lets the user choose the server address before sign-in.

After building, run `.\.venv\Scripts\python.exe scripts/inspect_android.py`. It verifies the APK archive, expected package/SDK levels, both ARM libraries, bundled JavaScript, release debug flag, local HTTP flag and Android signature. It writes ignored `.local/artifacts/refocus-demo.verification.json` with the APK size and SHA-256. Handset runtime acceptance is recorded separately.

The build script scopes Java temporary/socket files to `.local/java-tmp` to avoid the Gradle loopback initialization failure seen with this computer's redirected default temp directory. It creates an unused temporary drive mapping (starting at `R:`), runs the build through that shorter checkout path, and removes its own mapping in a `finally` block. This also shortens dependency/header paths that exceed Ninja's Windows path limit. It uses `.local/cxx` for the app's generated native build files and a CMake object-path limit of 240 characters. These settings apply to the local build; no global PATH, registry or firewall setting is changed. See the [Android CMake staging API](https://developer.android.com/reference/tools/gradle-api/8.13/com/android/build/api/dsl/Cmake) and [CMake path hashing](https://cmake.org/cmake/help/latest/variable/CMAKE_OBJECT_PATH_MAX.html).

Kotlin incremental caching is disabled for this build because its source paths can mix the physical and mapped drives. `REFOCUS_ANDROID_BUILD_ROOT` enables a narrow Metro workspace override for `@refocus/shared`, whose pnpm junction otherwise points back to the physical drive. Without that build variable, Metro keeps Expo's automatic monorepo setup.

## Manual installation for the current demonstration

### Patient appointments — version code 4

Version 4 adds Profile → Care team & care records → Appointments, with upcoming/recent lists and English/Tamil session information. It preserves the accepted version 3 icon, keyboard fix, cream dock and monthly heatmap. Native assembly and APK inspection passed. On Galaxy S23 Ultra / Android 16 the owner confirmed installation, navigation, upcoming/recent records, initial local time/status/clinician/details, then refresh to a revised 11:00–11:30 time and changed details with no old-slot duplicate. The owner subsequently confirmed cancellation at the revised time, Tamil readability, both Back actions, stale-data/connection messaging with the list retained offline, recovery after Wi-Fi restoration and patient B’s independent empty lists, then signed back into QA patient A. These are appointment-workflow passes; full TalkBack/large-text and expired-session acceptance remain separate. The accepted version 3 APK is preserved at ignored `.local/artifacts/refocus-demo-v3.apk`.

The new APK is **38,845,510 bytes**, SHA-256 `65d2518481ac50bfc815c5e5e126df5155a18b4b2ee784770b23f1855847a98f`. Version code 4, package/label, SDK 24/36, ARM64/ARMv7 libraries, bundled JavaScript, six fonts/three licenses, approved artwork, local HTTP flag, release debug flag and signature v2 passed inspection. Its signing certificate matches version 3, allowing an in-place update. `.local/artifacts/refocus-v4.apk` is copied to ignored `apps/web/dist/refocus-v4.apk`; the phone-facing [QA download](http://192.168.1.15:8001/refocus-v4.apk) returned HTTP 200 with the exact matching length and hash. No Metro server or new SDK installation is needed.

Use the isolated QA server on `http://192.168.1.15:8001` with the current QA credentials, not the demo accounts. Check scheduled and recent appointments, refresh after clinician rescheduling/cancellation, local-time display, Tamil wrapping, Back navigation, offline/reconnect behavior and patient isolation. See [patient-appointments.md](patient-appointments.md).

### Accepted mobile refinements — version code 3

Mobile feedback refinements are included in **version code 3**: login inputs now use Android keyboard avoidance and focused-field scrolling; the floating dock has a consistent opaque cream surface; History shows a complete selected calendar month with blank zero-count tiles and previous/next month controls. The owner explicitly approved the softer green/sage/cream launcher-icon preview before inclusion. The export bug responsible for black-filled interiors is corrected.

Version 3 assembly and inspection passed. The current APK is **38,838,862 bytes**; SHA-256 `9a4d1c761d27907dd74d5a99802ace598ed53549a0077f1ccc316e6b122f9ef3`. The package, version code, signature v2, archive, SDK 24/36, ARM64/ARMv7 libraries, bundled code, six fonts, three licenses, artwork, release debug flag and local HTTP flag were verified. The ignored web download copy was replaced with this build. The owner's subsequent targeted handset acceptance is recorded below; comprehensive acceptance remains separate.

After receiving version 3, the owner confirmed **“Perfect. Everything works as expected.”** This accepts the reported keyboard visibility, opaque dock, monthly heatmap and softer launcher-icon fixes. Source-level geometry tests and mobile type checks also pass. Keep this targeted owner acceptance separate from comprehensive small-screen/large-font, accessibility and cross-role workflow coverage; actual firmware/model validation remains separate.

### First redesigned build — version code 2 (superseded)

The first redesigned **re:Focus** APK (version code **2**) was **38,845,926 bytes**; SHA-256 `5a088422d6ebd12eda2554a4215bb11a738ff03ae21a0f15cac879b6d19ffc9a`. Local assembly succeeded for ARM64 and ARMv7. Signature v2, archive, package, SDK 24/36, bundled Hermes code, release debug flag and local HTTP flag passed inspection. Six bundled fonts and all three OFL licenses were inspected. This build contained Form Sheet login, Guided Home ring/history, grouped Profile/Logs, two equal-width request pills, frosted/solid floating navigation and the initial Reframe app icons.

The owner subsequently used this redesigned build and reported a keyboard-obscured connection field, inconsistent grey blur, dense zero-filled activity tiles and black-filled launcher-icon interiors. Those reports prompted version 3 refinements; they do not establish exhaustive native acceptance. No ADB handset was connected during assembly. The 14 October results below apply to the older UI. Repeat the workflow checks plus English/Tamil typography and large text, password/autofill and keyboard avoidance, ring states during service/device disconnection, native Back navigation, dock safe area, month browsing, profile save/conflict recovery and logs with an actual firmware upload.

The local build script now also normalizes both React Native code-generation tasks to the physical checkout paths before Gradle finalizes inputs. This prevents mixed `R:`/`C:` failures from pnpm's dependency junctions while retaining the short native build path. The script copies font licenses into packaged assets after prebuild; generated Android files remain ignored.

The owner will install the APK manually. On the same Wi-Fi, download the current build at [http://192.168.1.15:8000/refocus-demo.apk](http://192.168.1.15:8000/refocus-demo.apk), open it from Downloads/Files, and allow installation from that browser/file app if Android requests it. Alternatively transfer `.local/artifacts/refocus-demo.apk` to the phone. Use a phone running Android 7/API 24 or newer with ARM64/ARMv7 support. No Metro server or USB connection is required.

The download is a copy in ignored `apps/web/dist/refocus-demo.apk`, served when the API is configured with that web directory. A fresh web build removes this copy; repeat `Copy-Item .local/artifacts/refocus-demo.apk apps/web/dist/refocus-demo.apk` to restore it. Use the current build's hash above. For historical comparison, the accepted 14 October build was 33,942,736 bytes with SHA-256 `14aaf5faec74a4cc6561e414bf6cb4cde4291f50e6a3908eb54fd74232105802`.

Connect the phone to the same Wi-Fi as this computer. The current computer address is `192.168.1.15` (it can change after reconnecting). For the phone to reach the backend, start the unified application with:

```powershell
$env:PYTHONPATH = 'services/api'
$env:REFOCUS_WEB_DIRECTORY = 'apps/web/dist'
.\.venv\Scripts\python.exe -m uvicorn refocus_api.main:create_app --factory --host 0.0.0.0 --port 8000 --workers 1
```

Open `http://192.168.1.15:8000/health` in the phone browser first, then enter `http://192.168.1.15:8000` in the app's server field. If the phone browser cannot connect, check the Wi-Fi address, guest-network isolation and private-network firewall permission for port 8000. Use the patient account from the ignored `.local/demo-credentials.json`; do not use staff/device credentials in the patient app.

On 14 October 2026 the owner tested a **Samsung Galaxy S23 Ultra running Android 16**. The owner confirmed phone-browser health connectivity, manual installation, launch, patient A sign-in/history, switching to Tamil, saving a note, sending support, and a remote fixture check reaching completed. Read-only backend inspection confirmed one matching "Phone test" note (#3), one matching support request (#2), and a completed command whose correlated check (#3) retains fixture provenance.

The caregiver web dashboard displayed the phone's note/support and completed fixture check. The agent acknowledged support request #2 through that dashboard, and the owner confirmed the acknowledgement appeared on the phone. The owner also disabled connectivity, observed a connection problem, restored Wi-Fi/refreshed, and confirmed recovery without losing saved entries. Backend inspection confirms the acknowledgement is persisted.

Relaunch/re-authentication, incorrect credentials, staff-account rejection and patient B isolation still need native verification. Tamil switching passed; detailed typography, keyboard and accessibility checks remain part of the checklist below. The results above establish the main fixture-based demo workflow on this handset, rather than exhaustive Android acceptance or physical-board inference performance.

## Version 3 isolated cross-role pass — 15 October 2026

The owner tested the accepted version 3 on the same Galaxy S23 Ultra / Android 16 using a separate QA server at `http://192.168.1.15:8001`. Its database and credentials are under ignored `.local/qa/workflow-ef0f687dc331`; existing demo records were preserved and their table digests matched the pre-test snapshot.

Owner-confirmed passes: QA patient A sign-in; clinician-created v1 plan, placeholder medication and emergency contact visibility; phone note and Special request submission; caregiver acknowledgement returning to the phone; refreshed v2 plan; connection-error reporting and recovery with saved entries intact; close/reopen with records retained. A remote fixture check completed with the Fixture label, person not detected and speech detected. Backend and caregiver web evidence correlated that command with fixture check #1. The simulator was then stopped.

The owner also confirmed native incorrect-password rejection, staff-account rejection and patient B isolation, then signed back into QA patient A. These results extend the earlier version 3 visual acceptance. Native session expiry still needs a dedicated test. See [cross-role-acceptance.md](cross-role-acceptance.md) for the complete matrix, API evidence and limits.

Version 3 has **no appointment list or clinician-observation screen**. Patient appointment delivery is therefore incomplete even though staff calendar and authorized API reads work. No APK or accepted visual design was changed in this validation pass. Actual board inference and real firmware logs remain unverified.

## Handset workflow checks

1. Confirm Android 7/API 24 or newer and an ARM handset architecture.
2. Copy/install the APK, or use `.local/android-sdk/platform-tools/adb.exe install -r .local/artifacts/refocus-demo.apk` with USB debugging authorized by the device owner.
3. Set the app's server address to the host's reachable LAN address. `10.0.2.2` is for an emulator; `127.0.0.1` on a phone refers to the phone itself.
4. For a USB-only session, `adb reverse tcp:8000 tcp:8000` allows the app to use `http://127.0.0.1:8000` while the API stays loopback-only. LAN access requires the API's private-network binding/firewall setup.
5. Sign in with patient A and verify independent observations, provenance, history and details.
6. Write an English/Tamil note and request support. Confirm server persistence and caregiver acknowledgement returning to the phone.
7. Request a fixture remote check while its heartbeat is fresh, then verify command completion and the matching history record. Replace this fixture gate with actual hardware later.
8. Test wrong credentials, server disconnection/recovery, app relaunch, language changes, keyboard behavior, scrolling, accessible labels and readable text.
9. Verify that a staff account is rejected by the patient app and patient B never sees patient A's records.

An APK build and manifest/signature inspection do not replace this handset runtime test. Record the exact handset/Android version and test results before claiming Android acceptance.
