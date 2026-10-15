# Web and Android development

The clients share the existing FastAPI service. All device observations come from that service; neither client performs model inference. The web workspace accepts clinician/caregiver accounts only; the patient interface is native Android only. Current implementation and acceptance status are in [SESSION_CHECKPOINT.md](SESSION_CHECKPOINT.md).

## Install and run the web client

Use Node 24 and pnpm 11.25.0 (pinned in `package.json`). From the repository root:

```powershell
pnpm install --frozen-lockfile
pnpm dev:web
```

Start the API using [the backend guide](development.md). The web preview is `http://127.0.0.1:5173`. The default API address is `http://127.0.0.1:8000`; to change it, copy `apps/web/.env.example` to `apps/web/.env.local` and edit `VITE_API_BASE_URL`. Restart Vite after changing environment variables. Add the actual web origin to `REFOCUS_CORS_ORIGINS` when deploying.

Use the accounts in the ignored `.local/demo-credentials.json`. Roles and patient assignments come from the backend. Staff see patient A; patient B has an empty history and no assigned device. Send the fixture with `refocus_api.emit_fixture` to populate patient A. The development fixtures remain labelled throughout the interface.

The workspace includes assigned patients, independent person/speech observations, current heartbeat status, paginated history, server-side web history/report filters and full check metadata. Native full history is paginated; its monthly heatmap aggregates every page in the selected UTC receipt-date month. Web Overview retains its 12-week heatmap. Status/history refresh every ten seconds; manual refresh is also available. A failed refresh keeps labelled stale records; an overdue heartbeat is never presented as a live connection.

## Shared package

`packages/shared` contains the typed API client, runtime response schemas, translations, design tokens, formatting, session state and patient-data hooks. Both clients use the same package directly. Schema tests read the firmware/backend JSON fixtures. The backend remains the authoritative validator of device submissions; the client schemas validate application responses and must be updated alongside future contract changes.

Application bearer tokens stay in memory, with no browser localStorage or Android token persistence. Refresh/relaunch requires sign-in. Logout immediately clears local access and asks the server to revoke the session. If that network request fails, a connection message is shown; the backend session expires on its normal eight-hour schedule. Device credentials never belong in either client.

## Android preview

The native patient app uses Expo SDK 55, React Native and the same shared package. Its SDK-compatible Expo Go build can run on an Android phone or emulator. See [Expo's environment guide](https://docs.expo.dev/get-started/set-up-your-environment/) and [monorepo guidance](https://docs.expo.dev/guides/monorepos/).

For a phone, start Metro from the repository root:

```powershell
pnpm --filter @refocus/mobile start
```

Open the QR code with the matching Android Expo Go app. For an existing Android emulator, `pnpm dev:android` starts Metro and opens it. The app's sign-in screen allows changing the server address before authentication.

The Android emulator reaches the Windows host at `http://10.0.2.2:8000`. A physical phone needs the server's LAN IP, for example `http://192.168.1.20:8000`, and both devices must be on the same network. The phone's `127.0.0.1` refers to the phone itself. For a private LAN demonstration, run the API with `--host 0.0.0.0` and permit its port on the private network. Keep the current loopback-only server for browser-only development. An Azure deployment should use its HTTPS URL.

To configure a default address, copy `apps/mobile/.env.example` to `apps/mobile/.env.local` and edit `EXPO_PUBLIC_API_BASE_URL`, then restart Metro. That address is bundled publicly; put no credentials in it. The runtime override is kept only in memory.

## APK build path

`pnpm bundle:android` verifies Metro resolution and exports an Android Hermes bundle to `apps/mobile/dist`. This is **not an APK** and does not establish that the app runs on a handset.

This machine has a portable JDK 17 and Android SDK installed under ignored `.local`. Build the standalone demo APK with `scripts/build_android.ps1`; see [the local build and handset guide](android-testing.md). An emulator is not configured. On a machine with an Android SDK and connected phone/emulator, an alternative native development build is:

```powershell
$env:REFOCUS_ALLOW_CLEARTEXT = '1'
pnpm --filter @refocus/mobile exec expo run:android
```

The environment flag applies the `withDemoNetwork` config plugin so Android can reach the local HTTP server. Without the flag, the plugin does not grant cleartext access. Native configuration changes require a rebuilt APK. Native Android sources are generated from the tracked Expo configuration and ignored; add native changes through config plugins.

`apps/mobile/eas.json` also defines an internal-distribution `demo` profile with `buildType=apk` and the local HTTP flag. With an Expo account and EAS CLI, run `eas build --platform android --profile demo` from `apps/mobile` to request an installable demo APK. This repository has not submitted a cloud build. See [Expo's APK instructions](https://docs.expo.dev/build-reference/apk/) for installation and build details. A handset test and an installable APK remain required delivery gates.

## Checks

```powershell
pnpm test
pnpm typecheck
pnpm build:web
pnpm bundle:android
```

The optional live client test requires the running API and seed-demo accounts plus at least one emitted fixture:

```powershell
$env:REFOCUS_LIVE_API_URL = 'http://127.0.0.1:8000'
pnpm test
Remove-Item Env:REFOCUS_LIVE_API_URL
```

It checks all four accounts, expected patient assignments, record/device response compatibility, unauthorized-patient rejection and logout. It does not print credentials. Normal tests skip that one live test and run the independent shared-client suite. `pnpm format` formats the client sources and Markdown.

## Care, reports and remote checks

The web now connects persisted patient registration, contact/details editing, caregiver access assignment, treatment/medications, clinician observations, version history, profile/preferences, Month/Week/Agenda appointments and notification inbox state. Staff edits require explicit review/reason; version conflicts retain drafts for review and uncertain delivery retries retain the same request identity. Clinical writes remain clinician-only; caregivers can update phone/contacts and acknowledge support.

Android uses native Form Sheet/Guided Home, local fonts/artwork, an SVG status ring with reduced-motion support, an opaque cream floating dock, monthly history heatmap, notes/support and grouped Profile/Logs. Login inputs use keyboard avoidance and measured focus scrolling. The owner accepted version 3's UI refinements and softer launcher icon; complete workflow/accessibility acceptance remains separate. Dependencies match SDK 55 bundled versions and font OFL licenses ship in the APK. Optional firmware logs are documented in [device-logs.md](device-logs.md).

Version 4 adds read-only patient appointments under Profile → Care team & care records, with upcoming/recent periods, current status/details, local times and English/Tamil labels. Its patient-scoped API is separate from the staff calendar; see [patient-appointments.md](patient-appointments.md) for contracts and verification.

Run `scripts/run-care-ui-qa.ps1` for isolated browser mutation acceptance. It starts its own API on 8001 and creates a new ignored QA database; keep the Vite frontend on 5173 available. Do not point this script at the live demo database.

Patients create notes/support from Android with optional check links. Submissions keep the same request ID on an unconfirmed-delivery retry; the backend rejects conflicting reuse. Only assigned caregivers acknowledge requests, and Android displays the saved acknowledgement. Clinicians have a patient-local report view with server-side date/person/speech/source filters, actual counts and CSV export (maximum 5,000 filtered checks).

Patient clients can request a remote check when a device has a recent heartbeat and no active work. The shared UI displays queued, accepted, completed, rejected, expired and failed states, including late receipt after a server timeout. Physical-button checks remain independent. Use [the fixture/evaluation guide](evaluation.md) while waiting for real hardware and [the hardware API update](hardware-api-update.md) for firmware integration.

Portable local Android build scripts and a handset checklist are in [android-testing.md](android-testing.md). Installed-handset acceptance remains separate from type checks, Metro export and APK assembly.
