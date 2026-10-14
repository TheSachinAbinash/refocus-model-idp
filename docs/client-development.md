# Web and Android development

The second milestone supplies two new clients over the existing FastAPI service. All observations come from that service; neither client performs model inference. The web workspace supports clinician/caregiver accounts and a patient view. Android accepts patient accounts only.

## Install and run the web client

Use Node 24 and pnpm 11.25.0 (pinned in `package.json`). From the repository root:

```powershell
pnpm install --frozen-lockfile
pnpm dev:web
```

Start the API using [the backend guide](development.md). The web preview is `http://127.0.0.1:5173`. The default API address is `http://127.0.0.1:8000`; to change it, copy `apps/web/.env.example` to `apps/web/.env.local` and edit `VITE_API_BASE_URL`. Restart Vite after changing environment variables. Add the actual web origin to `REFOCUS_CORS_ORIGINS` when deploying.

Use the accounts in the ignored `.local/demo-credentials.json`. Roles and patient assignments come from the backend. Staff see patient A; patient B has an empty history and no assigned device. Send the fixture with `refocus_api.emit_fixture` to populate patient A. The development fixtures remain labelled throughout the interface.

The workspace includes assigned patients, independent person/speech observations, current device heartbeat status, history pagination, person/source filters and full check metadata. Filters apply to loaded records, not the entire database. Status/history refresh every ten seconds; manual refresh is also available. A failed refresh keeps previously loaded records with an error message. An overdue heartbeat is never presented as a live connection.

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

This machine currently has no Android SDK/emulator configured. After installing Android Studio, its Android SDK and JDK 17, a local native smoke build is:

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

## Next application milestone

Add patient notes/support requests and caregiver acknowledgements, clinician export, then the app-origin command lifecycle. Remote checks need expiry, busy/rejection handling, accepted/completed/failed states and correlation with the device's completion. Until that lifecycle exists, these clients direct users to the physical device button.
