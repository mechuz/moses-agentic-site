#!/usr/bin/env node
/* Applies Evenline's settings to the native projects created by `npx cap add android|ios`.
 * Idempotent: run it as often as you like (npm run sync runs it every time). Skips a platform whose folder
 * does not exist yet. Everything here is a plain text edit, so the result is reviewable in git.
 *
 * Android
 *   - android:allowBackup="false" + data extraction rules: no cloud backup or device transfer of WebView
 *     storage (it can hold session tokens and resident details)
 *   - deep links: evenline://<route> and https://mosesagentic.com/evenline/app/... (App Link, autoVerify)
 *   - FCM defaults: status bar icon, accent colour, default channel; POST_NOTIFICATIONS permission
 *   - Android 12+ splash background = night; adaptive icon background colour = night
 *   - versionName from package.json, versionCode from EVENLINE_BUILD_NUMBER, release signing from
 *     android/keystore.properties when present
 * iOS
 *   - AppDelegate forwards the APNs token to Capacitor (required by @capacitor/push-notifications)
 *   - App.entitlements with aps-environment, wired into the App target
 *   - Info.plist: evenline:// URL scheme, ITSAppUsesNonExemptEncryption=false, arm64
 *   - MARKETING_VERSION from package.json
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));
const HOST = 'mosesagentic.com';
const NIGHT = '#0A0E1A';
const EMBER = '#F59E2B';
let changed = 0;

const read = (p) => fs.readFileSync(p, 'utf8');
function write(p, s, what) {
  if (fs.existsSync(p) && read(p) === s) return;
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, s);
  changed++;
  console.log('  ' + what + '  (' + path.relative(ROOT, p) + ')');
}
function edit(p, fn, what) {
  const before = read(p);
  const after = fn(before);
  if (after !== before) write(p, after, what);
}
function mustContain(s, needle, file) {
  if (!s.includes(needle)) throw new Error(`patch-native: expected "${needle}" in ${file}; the template changed, update this script`);
}

/* ----------------------------- Android ----------------------------- */
function android() {
  const A = path.join(ROOT, 'android', 'app');
  if (!fs.existsSync(A)) { console.log('  android/ not found, skipping (npx cap add android)'); return; }
  const RES = path.join(A, 'src', 'main', 'res');
  const MANIFEST = path.join(A, 'src', 'main', 'AndroidManifest.xml');

  edit(MANIFEST, (s) => {
    mustContain(s, '<application', 'AndroidManifest.xml');
    s = s.replace('android:allowBackup="true"', 'android:allowBackup="false"');
    if (!s.includes('android:dataExtractionRules')) {
      s = s.replace('android:allowBackup="false"', 'android:allowBackup="false"\n        android:fullBackupContent="false"\n        android:dataExtractionRules="@xml/data_extraction_rules"');
    }
    if (!s.includes('android:scheme="evenline"')) {
      mustContain(s, '<category android:name="android.intent.category.LAUNCHER" />\n            </intent-filter>', 'AndroidManifest.xml');
      s = s.replace('<category android:name="android.intent.category.LAUNCHER" />\n            </intent-filter>',
        `<category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>

            <!-- evenline://line/<id>, evenline://cases/<id> ... handled by native-bridge.js (appUrlOpen) -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="evenline" />
            </intent-filter>

            <!-- App Link. Verifies once https://${HOST}/.well-known/assetlinks.json lists this app (see README). -->
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="${HOST}" android:pathPrefix="/evenline/app" />
            </intent-filter>`);
    }
    if (!s.includes('default_notification_icon')) {
      s = s.replace(/(\n\s*<provider)/, `
        <!-- Firebase Cloud Messaging defaults for pushes that do not name their own icon, colour or channel -->
        <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_evenline" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_color" android:resource="@color/evenline_ember" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="line" />
$1`);
    }
    if (!s.includes('android.permission.POST_NOTIFICATIONS')) {
      s = s.replace('<uses-permission android:name="android.permission.INTERNET" />',
        '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />');
    }
    return s;
  }, 'manifest: no backup, deep links, FCM defaults, notification permission');

  write(path.join(RES, 'xml', 'data_extraction_rules.xml'), `<?xml version="1.0" encoding="utf-8"?>
<!-- Evenline keeps nothing in Android backups or device-to-device transfer: staff sign in again on a new phone. -->
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="root" />
        <exclude domain="file" />
        <exclude domain="database" />
        <exclude domain="sharedpref" />
        <exclude domain="external" />
    </cloud-backup>
    <device-transfer>
        <exclude domain="root" />
        <exclude domain="file" />
        <exclude domain="database" />
        <exclude domain="sharedpref" />
        <exclude domain="external" />
    </device-transfer>
</data-extraction-rules>
`, 'data extraction rules');

  write(path.join(RES, 'values', 'evenline_colors.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="evenline_night">${NIGHT}</color>
    <color name="evenline_ember">${EMBER}</color>
</resources>
`, 'brand colours');

  edit(path.join(RES, 'values', 'ic_launcher_background.xml'), (s) => s.replace(/#FFFFFF/i, NIGHT), 'adaptive icon background colour');

  edit(path.join(RES, 'values', 'styles.xml'), (s) => {
    if (s.includes('windowSplashScreenBackground')) return s;
    mustContain(s, '<item name="android:background">@drawable/splash</item>', 'styles.xml');
    return s.replace('<item name="android:background">@drawable/splash</item>',
      '<item name="android:background">@drawable/splash</item>\n        <item name="windowSplashScreenBackground">@color/evenline_night</item>');
  }, 'Android 12+ splash background');

  for (const dpi of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    const src = path.join(ROOT, 'resources', 'android', 'notification', `ic_stat_evenline-${dpi}.png`);
    const dst = path.join(RES, `drawable-${dpi}`, 'ic_stat_evenline.png');
    if (!fs.existsSync(src)) throw new Error('missing ' + src + ' (run npm run resources)');
    if (!fs.existsSync(dst) || !fs.readFileSync(src).equals(fs.readFileSync(dst))) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      changed++;
    }
  }

  edit(path.join(A, 'build.gradle'), (s) => {
    if (s.includes('EVENLINE_BUILD_NUMBER')) return s;
    mustContain(s, 'versionCode 1', 'app/build.gradle');
    s = s.replace("apply plugin: 'com.android.application'\n", `apply plugin: 'com.android.application'

// Evenline: version from package.json, build number from CI, release signing from keystore.properties.
def evenlinePkg = new groovy.json.JsonSlurper().parse(file('../../package.json'))
def evenlineBuild = (System.getenv('EVENLINE_BUILD_NUMBER') ?: '1').toInteger()
def keystorePropsFile = rootProject.file('keystore.properties')
def keystoreProps = new Properties()
if (keystorePropsFile.exists()) { keystorePropsFile.withInputStream { keystoreProps.load(it) } }
`);
    s = s.replace('versionCode 1', 'versionCode evenlineBuild').replace(/versionName "[^"]*"/, 'versionName evenlinePkg.version');
    s = s.replace('    buildTypes {\n        release {\n', `    signingConfigs {
        release {
            if (keystorePropsFile.exists()) {
                storeFile rootProject.file(keystoreProps['storeFile'])
                storePassword keystoreProps['storePassword']
                keyAlias keystoreProps['keyAlias']
                keyPassword keystoreProps['keyPassword']
            }
        }
    }
    buildTypes {
        release {
            if (keystorePropsFile.exists()) { signingConfig signingConfigs.release }
`);
    return s;
  }, 'gradle: version, build number, release signing');

  edit(path.join(ROOT, 'android', '.gitignore'), (s) => s.includes('keystore.properties') ? s : s.replace(/\s*$/, '\n\n# Evenline: signing secrets and Firebase config never go in git\nkeystore.properties\n*.jks\n*.keystore\napp/google-services.json\n'), 'gitignore: keystore + google-services.json');
}

/* ------------------------------- iOS ------------------------------- */
function ios() {
  const I = path.join(ROOT, 'ios', 'App');
  if (!fs.existsSync(I)) { console.log('  ios/ not found, skipping (npx cap add ios, on macOS)'); return; }

  edit(path.join(I, 'App', 'AppDelegate.swift'), (s) => {
    if (s.includes('capacitorDidRegisterForRemoteNotifications')) return s;
    const i = s.lastIndexOf('}');
    return s.slice(0, i) + `    // Evenline: hand the APNs token (or the failure) to @capacitor/push-notifications.
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

` + s.slice(i);
  }, 'AppDelegate: APNs token forwarding');

  write(path.join(I, 'App', 'App.entitlements'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<!-- Xcode signs App Store / TestFlight builds with "production" automatically. -->
	<key>aps-environment</key>
	<string>development</string>
</dict>
</plist>
`, 'entitlements: push');

  edit(path.join(I, 'App.xcodeproj', 'project.pbxproj'), (s) => {
    if (!s.includes('CODE_SIGN_ENTITLEMENTS')) {
      mustContain(s, 'CODE_SIGN_STYLE = Automatic;', 'project.pbxproj');
      s = s.split('CODE_SIGN_STYLE = Automatic;').join('CODE_SIGN_ENTITLEMENTS = App/App.entitlements;\n\t\t\t\tCODE_SIGN_STYLE = Automatic;');
    }
    return s.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${pkg.version};`);
  }, 'Xcode project: entitlements, marketing version');

  edit(path.join(I, 'App', 'Info.plist'), (s) => {
    s = s.replace('<string>armv7</string>', '<string>arm64</string>');
    let add = '';
    if (!s.includes('ITSAppUsesNonExemptEncryption')) {
      add += '\t<key>ITSAppUsesNonExemptEncryption</key>\n\t<false/>\n';
    }
    if (!s.includes('CFBundleURLTypes')) {
      add += `\t<key>CFBundleURLTypes</key>
\t<array>
\t\t<dict>
\t\t\t<key>CFBundleURLName</key>
\t\t\t<string>com.mosesagentic.evenline</string>
\t\t\t<key>CFBundleURLSchemes</key>
\t\t\t<array>
\t\t\t\t<string>evenline</string>
\t\t\t</array>
\t\t</dict>
\t</array>
`;
    }
    if (!add) return s;
    const i = s.lastIndexOf('</dict>');
    return s.slice(0, i) + add + s.slice(i);
  }, 'Info.plist: URL scheme, export compliance, arm64');
}

console.log('patch-native:');
android();
ios();
console.log(changed ? `patch-native: ${changed} change(s)` : 'patch-native: already up to date');
