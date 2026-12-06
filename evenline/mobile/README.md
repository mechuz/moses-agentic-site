# Evenline for iOS and Android

Capacitor 6 shell around the Evenline console PWA (`public/evenline/app/`). One app for staff and families (the
family view is the PWA's `#/family` route). The web app ships inside the binary, so it starts instantly and works
offline. Native extras: push notifications, haptics, a status bar that follows the theme, the Android back button,
deep links, and a splash screen.

```
evenline/mobile/
  capacitor.config.ts       appId com.mosesagentic.evenline, appName Evenline, webDir www (hosted mode commented out)
  package.json              Capacitor 6 + app, haptics, preferences, push-notifications, splash-screen, status-bar
  src/native-bridge.js      the only app code: talks to the plugins, no-ops in a browser
  scripts/sync-web.sh       public/evenline/{app,assets} -> www/evenline/{app,assets} (+ prepare-www.cjs)
  scripts/patch-native.cjs  Evenline settings for android/ and ios/ (idempotent, runs on every sync)
  scripts/render-resources.cjs   icon/splash/notification icon/Play graphics, rendered with Playwright
  scripts/store-screenshots.cjs  store screenshots at the required sizes
  resources/                icon.png 1024, splash.png 2732 (+ dark, adaptive layers, notification icon)
  android/  ios/            native projects (committed; build output, Pods and synced web files are ignored)
  tests/www.test.cjs        bundled app + bridge checks (Playwright)
  store/                    app-store.md, google-play.md, graphics/
```

## Requirements

- Node 18+ and npm.
- Android: Android Studio (Hedgehog or newer) with SDK 34 and **JDK 17** (Gradle 8.2.1 does not run on JDK 21;
  Android Studio's bundled JDK is fine).
- iOS: macOS with Xcode 15+ (Xcode 16 / 26 for App Store uploads, see "Store deadlines"), CocoaPods
  (`brew install cocoapods`), an Apple Developer Program membership.

## Quick start

```bash
cd evenline/mobile
npm ci
npm run sync          # build www/ from public/evenline, copy into both native projects, apply patches
npm run android       # opens Android Studio  (or: npm run run:android to install on a device/emulator)
npm run ios           # opens Xcode           (first time on a Mac: runs pod install via cap sync)
```

Every time the PWA changes, `npm run sync` again. That is the whole loop.

| Script | What it does |
|---|---|
| `npm run sync:web` | Builds `www/` only (see below). |
| `npm run sync` | `sync:web`, then `cap sync` (copies www into the native projects, updates plugins, pod install on macOS), then `patch-native`. |
| `npm run android` / `npm run ios` | `sync`, then open the IDE. |
| `npm run run:android` / `npm run run:ios` | `sync`, then build and run on a connected device or emulator/simulator. |
| `npm run build:android` | `sync`, then `./gradlew assembleDebug` (APK in `android/app/build/outputs/apk/debug/`). |
| `npm run bundle:android` | `sync`, then `./gradlew bundleRelease` (signed AAB if `android/keystore.properties` exists). |
| `npm run resources` | Re-render `resources/` and `store/graphics/` (needs Playwright, not a project dependency). |
| `npm run assets` | Stage `resources/` into `assets/` and run `npx @capacitor/assets generate --ios --android`. |
| `npm run native:patch` | Re-apply Evenline's native settings. |
| `npm run add:android` / `npm run add:ios` | Recreate a native project from scratch (only if you deleted it). |
| `npm test` | `tests/www.test.cjs` (needs Playwright). |

## How the web app gets in

`scripts/sync-web.sh` copies `public/evenline/app/` and `public/evenline/assets/` to `www/evenline/app/` and
`www/evenline/assets/`. The PWA uses root-relative URLs (`/evenline/app/app.js`, `/evenline/assets/tokens.css`) and
Capacitor serves `www/` at the origin root (`https://localhost` on Android, `capacitor://localhost` on iOS), so
mirroring the folder layout keeps every URL working with no path rewriting. `scripts/prepare-www.cjs` then changes
only what must change inside the app (never `public/`):

- **Marketing links** (`/evenline/`, `/evenline/security.html`, ...) become `https://mosesagentic.com/evenline/...`.
  They would 404 inside the bundle; now the bridge sends them to the system browser.
- **Bridge scripts**: `native-config.js` and `native-bridge.js` are added to `app/index.html` before `</head>`
  (skipped if the PWA already includes `native-bridge.js`). Both are `'self'` scripts, so the PWA's strict CSP stays
  as is.
- **Service worker**: `sw.js` is replaced by a stub that clears caches and unregisters itself. The real worker is
  cache-first with fixed `?v=1` URLs, which inside a binary would keep serving the previous release's files after an
  app update. (Android's `https://localhost` would otherwise register it; iOS's `capacitor:` scheme never does.)
- **Root page**: `www/index.html` forwards to `/evenline/app/#/today`, keeping any `#/route`.
- **Web manifest link** removed (only useful for browser installs).
- Sanity check: the build fails if any `/evenline/...` file referenced by the app's HTML is missing.

Options (environment variables): `EVENLINE_WEB_SRC` (PWA folder), `EVENLINE_SITE_ORIGIN`, `EVENLINE_PUSH_ANDROID`,
`EVENLINE_PUSH_IOS`, `EVENLINE_CSP_INLINE` (see "Old Android WebViews").

### Hosted mode (optional)

Uncomment `server.url` in `capacitor.config.ts` to load `https://mosesagentic.com/evenline/app/` instead of the
bundled copy: web changes ship without a store release, but the app needs the network to start, App Review is
stricter about apps that are only a website (guideline 4.2), and the PWA itself must then serve the bridge (copy
`src/native-bridge.js` to `public/evenline/app/native-bridge.js` and include it; it is inert in browsers). Keep
`allowNavigation` to the hosts you trust.

## native-bridge.js (for whoever works on the PWA)

The bridge is self-contained: it uses the plugin proxies that Capacitor injects at document start
(`window.Capacitor.Plugins`), so no bundler and no copy of `@capacitor/core` are needed. In a browser it defines an
inert `window.EvenlineNative` and does nothing else, so the PWA can call it unconditionally.

What happens automatically on device:

| Feature | Behaviour |
|---|---|
| Status bar | Samples the colour under the status bar after every route change, theme change and resume; light or dark text accordingly, and the same background colour on Android. |
| Splash | Hidden two frames after the console first paints (4 s safety net). |
| Android back | Closes an open `.menu` / the Talk-to-Evenline panel / any visible `[data-native-back]` element, else detail route -> section (history back), section -> `#/today`, Today -> minimize. The page can claim it: `addEventListener('evenline-native:back', e => { e.preventDefault(); ... })`. |
| Links | `/evenline/...` marketing links and other-host `http(s)` links open in the system browser. |
| Deep links | `evenline://line/<id>` and `https://mosesagentic.com/evenline/app/#/...` route to that screen. |
| Push | Never prompts on its own. If permission was already granted, re-registers at launch to refresh the token. Android channels `p1` (urgent), `line`, `updates`. Notification tap routes by `data.route`, `data.case_id`, `data.conversation_id` or `data.lead_id`. Foreground pushes on Android show a toast in `#toasts`; P1 pushes buzz. |
| Haptics | Selection tick on tab bar / nav taps; warning buzz when the console shows a P1 toast. |
| Preferences | `evenline-theme` is mirrored to native Preferences and restored if WebView storage is wiped. |

API for the PWA:

```js
EvenlineNative.isNative            // false in a browser
EvenlineNative.platform            // 'ios' | 'android' | 'web'
EvenlineNative.haptic('success')   // light | medium | heavy | selection | success | warning | error
// or declaratively: <button data-haptic="success">
await EvenlineNative.push.status() // 'granted' | 'denied' | 'prompt' | 'unavailable'
await EvenlineNative.push.enable() // asks permission, registers, resolves the token (or null)
EvenlineNative.go('#/cases/42')
await EvenlineNative.prefs.get(key) / set(key, value) / remove(key)
await EvenlineNative.ready         // App info (version, build) once the bridge is up

window.addEventListener('evenline-native:push-token', (e) => saveToken(e.detail.token, e.detail.platform));
// also: evenline-native:push, push-open, push-error, push-denied, url-open, resume, pause, ready, back
```

Suggested PWA work: a "Notifications" switch in Settings that calls `EvenlineNative.push.enable()` and upserts the
token (below); hide "Install app" prompts when `document.documentElement.classList.contains('ev-native')`.

## Icons and splash

`resources/icon.png` (1024, full-bleed, opaque: iOS rounds the corners) and `resources/splash.png` (2732, night
background, mark centred) are the masters, rendered from the brand geometry in `public/evenline/assets/icon.svg`
and `mark.svg` by `npm run resources`. The adaptive icon layers, the dark splash and the white status-bar
notification icon are rendered alongside. Then:

```bash
npm run assets   # = npx @capacitor/assets generate --ios --android --assetPath assets (plus the night colours)
```

`assets/` is a staging copy with the file names the tool expects (`icon-only.png` etc.); it is git-ignored. Do not
put a file named `icon.png` in the asset path: the tool would treat it as a logo and composite it onto a background.
Android 12+ draws its own splash (the adaptive icon on `windowSplashScreenBackground`, patched to night).

## Push notifications

Nothing is sent until the backend has device tokens and credentials. Setup, once per environment:

**iOS (APNs)**
1. Apple Developer > Identifiers: App ID `com.mosesagentic.evenline` with **Push Notifications** enabled
   (automatic signing does this when it sees the entitlement).
2. Keys > **+** > Apple Push Notifications service (APNs) > download the `.p8` (once). Note the **Key ID** and your
   **Team ID**. Store the key as a secret (e.g. Supabase secret `APNS_KEY_P8`), never in git.
3. The project is already wired: `App.entitlements` (`aps-environment`, Xcode switches to production for
   TestFlight/App Store), and `AppDelegate.swift` forwards the token to the plugin. In Xcode > Signing &
   Capabilities you should see Push Notifications.
4. The token the app reports on iOS is an **APNs device token**. Send to `api.push.apple.com` (TestFlight/App
   Store builds) or `api.sandbox.push.apple.com` (Xcode debug builds) with a JWT signed by the `.p8`, topic
   `com.mosesagentic.evenline`. (To use FCM for iOS too you would add the Firebase iOS SDK to exchange the APNs
   token for an FCM token; not needed if the server speaks APNs.)

**Android (FCM)**
1. Firebase console > add project > add Android app `com.mosesagentic.evenline` > download `google-services.json`
   to `android/app/google-services.json` (git-ignored; keep it in CI secrets).
2. `npm run sync`. `sync-web.sh` sees the file and turns Android push on in `native-config.js`; the Gradle build
   applies the google-services plugin automatically. Without the file Android push stays off on purpose:
   `register()` crashes the app when Firebase is not configured.
3. Server side: a Firebase service account (Project settings > Service accounts > Generate key), stored as a
   secret, to call FCM HTTP v1 `projects/<id>/messages:send`.

**Backend contract** (proposed; `evenline/backend` owns it). The PWA saves the token on
`evenline-native:push-token`:

```sql
create table public.device_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users on delete cascade,
  org_id      uuid not null references public.orgs on delete cascade,
  platform    text not null check (platform in ('ios', 'android')),
  token       text not null unique,
  app_version text,
  created_at  timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
alter table public.device_tokens enable row level security;
create policy "own tokens" on public.device_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());
```

Payload the app understands (keep lock-screen text PHI-free: no resident names, "Room 214" at most):

```jsonc
// FCM v1 message
{ "token": "<fcm token>",
  "notification": { "title": "P1 · The Laurel at Brookhaven", "body": "Emergency case routed to Nursing. Open Evenline." },
  "data": { "case_id": "8f2c…", "priority": "1" },             // or route: "#/line/<id>", conversation_id, lead_id
  "android": { "priority": "HIGH", "notification": { "channel_id": "p1" } } }   // p1 | line | updates
// APNs
{ "aps": { "alert": { "title": "…", "body": "…" }, "sound": "default", "interruption-level": "time-sensitive" },
  "case_id": "8f2c…", "priority": "1" }
```

`time-sensitive` needs the Time Sensitive Notifications capability in Xcode; without it use `active`. Remove
tokens the services report as unregistered (FCM `UNREGISTERED`, APNs 410).

## Signing and release

### Android (Google Play)

1. Create an upload key once (keep it and its passwords in a password manager):
   ```bash
   keytool -genkeypair -v -keystore evenline-upload.jks -alias evenline -keyalg RSA -keysize 2048 -validity 10000
   ```
2. `android/keystore.properties` (git-ignored):
   ```properties
   storeFile=../evenline-upload.jks
   storePassword=…
   keyAlias=evenline
   keyPassword=…
   ```
   (`storeFile` is relative to `android/`.)
3. Build: `EVENLINE_BUILD_NUMBER=<n> npm run bundle:android` -> `android/app/build/outputs/bundle/release/app-release.aab`.
   `versionName` comes from `package.json`; `versionCode` from `EVENLINE_BUILD_NUMBER` (must increase every upload).
4. Play Console: create the app, enrol in **Play App Signing** (Google holds the app signing key; your key is the
   upload key), upload to **Internal testing** first, then Closed > Production. Listing, data safety and content
   rating answers: `store/google-play.md`.
5. App Links: once Play App Signing is on, copy the app signing certificate's SHA-256 from Play Console > Setup >
   App signing into `https://mosesagentic.com/.well-known/assetlinks.json` (lives in `public/`, not added here):
   ```json
   [{ "relation": ["delegate_permission/common.handle_all_urls"],
      "target": { "namespace": "android_app", "package_name": "com.mosesagentic.evenline",
                  "sha256_cert_fingerprints": ["<SHA-256 from Play Console>"] } }]
   ```

### iOS (App Store)

1. Xcode > App target > Signing & Capabilities: Team = Moses Agentic, "Automatically manage signing", bundle ID
   `com.mosesagentic.evenline`. Push Notifications should be listed (entitlement already present).
2. App Store Connect > My Apps > **+** New App: platform iOS, name Evenline, bundle ID above, SKU `evenline-ios`.
3. Version = `package.json` version (patched into `MARKETING_VERSION`); bump **Build** (`CURRENT_PROJECT_VERSION`)
   for every upload (Xcode > General, or `cd ios/App && agvtool new-version -all <n>`).
4. `npm run sync`, then in Xcode: Any iOS Device (arm64) > Product > **Archive** > Distribute App > App Store Connect
   > Upload. `ITSAppUsesNonExemptEncryption=false` is set (HTTPS only), so export compliance is answered.
5. TestFlight (internal testers first), then submit with the answers in `store/app-store.md`.
6. Universal Links (optional): add the Associated Domains capability with `applinks:mosesagentic.com` and serve
   `https://mosesagentic.com/.well-known/apple-app-site-association` (from `public/`):
   ```json
   { "applinks": { "details": [ { "appIDs": ["<TEAMID>.com.mosesagentic.evenline"],
       "components": [ { "/": "/evenline/app/*" } ] } ] } }
   ```
   The `evenline://` scheme works without any of this.

### Store deadlines to check before the first submission

- **Google Play target API level.** Capacitor 6 targets API 34. Play requires new apps and updates to target a
  recent level (API 35 since 31 Aug 2025; the yearly bump to API 36 follows each August). Check Play Console's
  notice. Raising `targetSdkVersion`/`compileSdkVersion` in `android/variables.gradle` also needs a newer Android
  Gradle Plugin, and from API 35 Android forces edge-to-edge drawing (the WebView goes under the status and
  navigation bars). Capacitor 7+ handles both, so the cleaner path is upgrading Capacitor before the first Play
  release (`npx cap migrate`), then re-running `npm test` and a device check.
- **Apple SDK minimum.** App Store Connect only accepts builds made with a recent Xcode/iOS SDK. Use the current
  Xcode; Capacitor 6 builds with Xcode 15 and 16. If a newer Xcode refuses to build it, upgrade Capacitor.

## Old Android WebViews

Capacitor injects its bridge with `WebViewCompat.addDocumentStartJavaScript`, which CSP does not affect. On
WebViews too old to support that (unupdated Android System WebView; very rare on Android 7+ with Play services),
Capacitor falls back to inlining the bridge into the HTML, which the PWA's `script-src 'self'` would block (no
plugins). If you must support those devices: `EVENLINE_CSP_INLINE=1 npm run sync` adds `'unsafe-inline'` to
`script-src` in the bundled copy only.

## Native settings applied by patch-native.cjs

Android: `allowBackup=false` plus data-extraction rules (no cloud backup or device transfer of WebView storage);
`evenline://` and App Link intent filters; FCM default icon (`ic_stat_evenline`), colour (ember) and channel
(`line`); `POST_NOTIFICATIONS`; Android 12+ splash background night; adaptive icon background night; versionName
from `package.json`, versionCode from `EVENLINE_BUILD_NUMBER`; release signing from `keystore.properties`;
`.gitignore` entries for keystores and `google-services.json`.

iOS: APNs token forwarding in `AppDelegate.swift`; `App.entitlements` with `aps-environment` wired into the target;
`evenline` URL scheme; `ITSAppUsesNonExemptEncryption=false`; `UIRequiredDeviceCapabilities` arm64;
`MARKETING_VERSION` from `package.json`.

## What has been verified

On Linux (Node 22, Playwright Chromium, JDK 17, Android SDK 34), 6 Dec 2026:

- `npm install`, `npx cap add android`, `npx cap add ios` (project files only; `pod install` and `xcodebuild` skipped
  on Linux), `npx @capacitor/assets generate --ios --android`, `npm run sync`, `patch-native` idempotent.
- `./gradlew assembleDebug` **BUILD SUCCESSFUL**: `app-debug.apk` (5.4 MB) contains the bundled console, bridge and
  config; `aapt2` shows versionName 1.0.0, minSdk 22 / target 34, allowBackup=false, both deep-link filters, the FCM
  meta-data and `POST_NOTIFICATIONS`.
- `tests/www.test.cjs`: 40 checks pass. Browser mode (redirect, render, no console errors / CSP violations / 404s,
  links rewritten, bridge inert) and native mode against a fake Capacitor on Android and iOS (splash, status bar
  light/dark, back button ladder, deep links, push enable -> token, P1 buzz + toast, notification routing,
  external links, theme restore, Android push off without `google-services.json`). Screenshots in `tests/screens/`.

Not verified here: running on a real device or emulator (no KVM in this sandbox), the iOS build (needs macOS),
real APNs/FCM delivery, and store submission.
