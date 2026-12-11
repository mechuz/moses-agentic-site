#!/usr/bin/env node
/* Applies Family Concierge's settings to the native projects created by `npx cap add android|ios` (Capacitor 9 templates).
 * Idempotent: run it as often as you like (npm run sync runs it every time). Skips a platform whose folder
 * does not exist yet. Everything here is a plain text edit, so the result is reviewable in git.
 *
 * Switches (package.json > "evenline"):
 *   liveSignIn  false = this build is the demo console: nothing leaves the device, so the iOS privacy manifest
 *               declares no collected data. true = the console signs in to a live account and sends data to the
 *               Family Concierge backend; the manifest then declares what the store privacy answers declare
 *               (store/app-store.md, store/google-play.md). prepare-www.cjs refuses a mismatch.
 *   appLinks    false = only evenline:// links open the app. true = https://mosesagentic.com/concierge/app/...
 *               links open it too (Android App Link with autoVerify, iOS Associated Domains). Turn on only once
 *               /.well-known/assetlinks.json and /.well-known/apple-app-site-association are live (README).
 *
 * Android
 *   - android:allowBackup="false" + data extraction rules: no cloud backup or device transfer of WebView
 *     storage (it can hold session tokens and resident details)
 *   - deep links: evenline://<route>; App Link only with appLinks
 *   - FCM defaults (status bar icon, accent colour, default channel), FCM auto-init off (no token until the user
 *     turns notifications on), POST_NOTIFICATIONS permission
 *   - edge to edge (MainActivity, from the template) with a night window background behind the system bars
 *   - Android 12+ splash background = night; adaptive icon background colour = night
 *   - versionName from package.json, versionCode from EVENLINE_BUILD_NUMBER, release signing from
 *     android/keystore.properties when present
 * iOS
 *   - AppDelegate forwards the APNs token to Capacitor (required by @capacitor/push-notifications)
 *   - App.entitlements with aps-environment (+ associated domains with appLinks), wired into the App target
 *   - PrivacyInfo.xcprivacy (required-reason APIs, collected data, no tracking) in Copy Bundle Resources
 *   - Info.plist: evenline:// URL scheme, ITSAppUsesNonExemptEncryption=false, arm64
 *   - MARKETING_VERSION from package.json; unreferenced template images removed from the splash image set
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));
const FLAGS = Object.assign({ liveSignIn: false, appLinks: false }, pkg.evenline || {});
const HOST = 'mosesagentic.com';
const APP_ID = 'com.mosesagentic.familyconcierge';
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
  if (!fs.existsSync(p)) throw new Error(`patch-native: ${path.relative(ROOT, p)} is missing; the template changed, update this script`);
  const before = read(p);
  const after = fn(before);
  if (after !== before) write(p, after, what);
}
function mustContain(s, needle, file) {
  if (!s.includes(needle)) throw new Error(`patch-native: expected "${needle}" in ${file}; the template changed, update this script`);
}
function insertAfter(s, anchor, text, file) {
  mustContain(s, anchor, file);
  const i = s.indexOf(anchor) + anchor.length;
  return s.slice(0, i) + text + s.slice(i);
}

/* ----------------------------- Android ----------------------------- */
function android() {
  const A = path.join(ROOT, 'android', 'app');
  if (!fs.existsSync(A)) { console.log('  android/ not found, skipping (npx cap add android)'); return; }
  const RES = path.join(A, 'src', 'main', 'res');
  const MANIFEST = path.join(A, 'src', 'main', 'AndroidManifest.xml');
  const LAUNCHER = '<category android:name="android.intent.category.LAUNCHER" />\n            </intent-filter>';
  const APP_LINK_START = '            <!-- evenline:app-links';
  const APP_LINK_RE = /\n\n?[ \t]*<!-- (?:evenline:app-links|App Link\.)[^\n]*\n[ \t]*<intent-filter android:autoVerify="true">[\s\S]*?<\/intent-filter>/;

  edit(MANIFEST, (s) => {
    mustContain(s, '<application', 'AndroidManifest.xml');
    s = s.replace('android:allowBackup="true"', 'android:allowBackup="false"');
    if (!s.includes('android:dataExtractionRules')) {
      s = s.replace('android:allowBackup="false"', 'android:allowBackup="false"\n        android:fullBackupContent="false"\n        android:dataExtractionRules="@xml/data_extraction_rules"');
    }
    if (!s.includes('android:scheme="evenline"')) {
      s = insertAfter(s, LAUNCHER, `

            <!-- evenline://line/<id>, evenline://cases/<id> ... handled by native-bridge.js (appUrlOpen) -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="evenline" />
            </intent-filter>`, 'AndroidManifest.xml');
    }
    // App Link: only when package.json evenline.appLinks is on (assetlinks.json must be live, or verification fails
    // and the links open in the browser anyway).
    const hasLink = APP_LINK_RE.test(s);
    if (FLAGS.appLinks && !hasLink) {
      s = insertAfter(s, '<data android:scheme="evenline" />\n            </intent-filter>', `

${APP_LINK_START}: https://${HOST}/concierge/app/... (package.json evenline.appLinks; needs /.well-known/assetlinks.json) -->
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="${HOST}" android:pathPrefix="/concierge/app" />
            </intent-filter>`, 'AndroidManifest.xml');
    } else if (!FLAGS.appLinks && hasLink) {
      s = s.replace(APP_LINK_RE, '');
    }
    const PROVIDER = /\n([ \t]*<provider)/;
    if (!PROVIDER.test(s)) throw new Error('patch-native: <provider> not found in AndroidManifest.xml; update this script');
    if (!s.includes('default_notification_icon')) {
      s = s.replace(PROVIDER, `
        <!-- Firebase Cloud Messaging: defaults for pushes that do not name their own icon, colour or channel -->
        <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_evenline" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_color" android:resource="@color/evenline_ember" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="line" />
\n$1`);
    }
    if (!s.includes('firebase_messaging_auto_init_enabled')) {
      // No FCM token (and no call to Firebase) at launch: PushNotifications.register() turns auto-init on when the
      // user switches notifications on.
      s = s.replace(/(\n[ \t]*<meta-data android:name="com\.google\.firebase\.messaging\.default_notification_channel_id"[^\n]*)/,
        '$1\n        <meta-data android:name="firebase_messaging_auto_init_enabled" android:value="false" />');
    }
    if (!s.includes('android.permission.POST_NOTIFICATIONS')) {
      s = insertAfter(s, '<uses-permission android:name="android.permission.INTERNET" />', '\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />', 'AndroidManifest.xml');
    }
    return s;
  }, 'manifest: no backup, deep links, FCM defaults, notification permission');

  write(path.join(RES, 'xml', 'data_extraction_rules.xml'), `<?xml version="1.0" encoding="utf-8"?>
<!-- Family Concierge keeps nothing in Android backups or device-to-device transfer: staff sign in again on a new phone. -->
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
    if (!s.includes('windowSplashScreenBackground')) {
      s = insertAfter(s, '<item name="android:background">@drawable/splash</item>',
        '\n        <item name="windowSplashScreenBackground">@color/evenline_night</item>', 'styles.xml');
    }
    // Edge to edge: the console draws under the system bars. Where Capacitor pads the WebView instead (Android
    // WebView < 140), the bars show the window background, so keep it night rather than white.
    if (!s.includes('<item name="android:windowBackground">@color/evenline_night</item>')) {
      s = insertAfter(s, '<item name="android:background">@null</item>',
        '\n        <item name="android:windowBackground">@color/evenline_night</item>', 'styles.xml');
    }
    return s;
  }, 'styles: splash and window background night');

  edit(path.join(A, 'src', 'main', 'java', ...APP_ID.split('.'), 'MainActivity.java'), (s) => {
    // Capacitor 9's template enables edge to edge; System Bars needs it to hand the WebView its insets.
    mustContain(s, 'EdgeToEdge.enable(this);', 'MainActivity.java');
    return s;
  }, 'MainActivity');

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
    mustContain(s, 'versionCode 1\n', 'app/build.gradle');
    s = insertAfter(s, "apply plugin: 'com.android.application'\n", `
// Family Concierge: version from package.json, build number from CI, release signing from keystore.properties.
def evenlinePkg = new groovy.json.JsonSlurper().parse(file('../../package.json'))
def evenlineBuild = (System.getenv('EVENLINE_BUILD_NUMBER') ?: '1').toInteger()
def keystorePropsFile = rootProject.file('keystore.properties')
def keystoreProps = new Properties()
if (keystorePropsFile.exists()) { keystorePropsFile.withInputStream { keystoreProps.load(it) } }
`, 'app/build.gradle');
    s = s.replace('versionCode 1\n', 'versionCode = evenlineBuild\n').replace(/versionName "[^"]*"/, 'versionName = evenlinePkg.version');
    s = insertAfter(s, '    }\n    buildTypes {\n        release {\n', '            if (keystorePropsFile.exists()) { signingConfig = signingConfigs.release }\n', 'app/build.gradle');
    s = s.replace('    }\n    buildTypes {\n', `    }
    signingConfigs {
        release {
            if (keystorePropsFile.exists()) {
                storeFile = rootProject.file(keystoreProps['storeFile'])
                storePassword = keystoreProps['storePassword']
                keyAlias = keystoreProps['keyAlias']
                keyPassword = keystoreProps['keyPassword']
            }
        }
    }
    buildTypes {
`);
    return s;
  }, 'gradle: version, build number, release signing');

  edit(path.join(ROOT, 'android', '.gitignore'), (s) => s.includes('keystore.properties') ? s : s.replace(/\s*$/, '\n\n# Family Concierge: signing secrets and Firebase config never go in git\nkeystore.properties\n*.jks\n*.keystore\napp/google-services.json\n'), 'gitignore: keystore + google-services.json');
}

/* ------------------------------- iOS ------------------------------- */
// Fixed object ids for what this script adds to project.pbxproj (24 hex digits, unique within the project).
const PBX = { privacyRef: 'E7E1A1E0000000000000A001', privacyBuild: 'E7E1A1E0000000000000A002', entitlementsRef: 'E7E1A1E0000000000000A003' };

/* Required-reason APIs: @capacitor/preferences stores values in UserDefaults (CA92.1: read and written by this app
 * only). Capacitor core and the other plugins use none (core's own manifest declares none). WKWebView storage is
 * the system's and needs no entry. */
const COLLECTED_WHEN_LIVE = [
  ['NSPrivacyCollectedDataTypeName', 'staff and family names on the account, cases and messages'],
  ['NSPrivacyCollectedDataTypeEmailAddress', 'account email (sign-in, deletion confirmation)'],
  ['NSPrivacyCollectedDataTypePhoneNumber', 'staff and family phone numbers'],
  ['NSPrivacyCollectedDataTypeHealth', 'care requests that mention a resident\'s health'],
  ['NSPrivacyCollectedDataTypeEmailsOrTextMessages', 'messages between families and the community'],
  ['NSPrivacyCollectedDataTypeOtherUserContent', 'case notes and requests'],
  ['NSPrivacyCollectedDataTypeUserID', 'account id'],
  ['NSPrivacyCollectedDataTypeDeviceID', 'push token, once notifications are on'],
  ['NSPrivacyCollectedDataTypeProductInteraction', 'audit log of who did what']
];
function privacyManifest(live) {
  const types = live ? COLLECTED_WHEN_LIVE.map(([t, why]) => `		<!-- ${why} -->
		<dict>
			<key>NSPrivacyCollectedDataType</key>
			<string>${t}</string>
			<key>NSPrivacyCollectedDataTypeLinked</key>
			<true/>
			<key>NSPrivacyCollectedDataTypeTracking</key>
			<false/>
			<key>NSPrivacyCollectedDataTypePurposes</key>
			<array>
				<string>NSPrivacyCollectedDataTypePurposeAppFunctionality</string>
			</array>
		</dict>
`).join('') : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- Generated by scripts/patch-native.cjs (package.json evenline.liveSignIn = ${live}). Keep it in step with the
     App Privacy answers in store/app-store.md for the build you upload. -->
<plist version="1.0">
<dict>
	<key>NSPrivacyTracking</key>
	<false/>
	<key>NSPrivacyTrackingDomains</key>
	<array/>
	<key>NSPrivacyAccessedAPITypes</key>
	<array>
		<!-- @capacitor/preferences: UserDefaults, read and written only by this app -->
		<dict>
			<key>NSPrivacyAccessedAPIType</key>
			<string>NSPrivacyAccessedAPICategoryUserDefaults</string>
			<key>NSPrivacyAccessedAPITypeReasons</key>
			<array>
				<string>CA92.1</string>
			</array>
		</dict>
	</array>
	<key>NSPrivacyCollectedDataTypes</key>
	${live ? '<array>\n' + types + '\t</array>' : '<array/>'}
</dict>
</plist>
`;
}

function ios() {
  const I = path.join(ROOT, 'ios', 'App');
  if (!fs.existsSync(I)) { console.log('  ios/ not found, skipping (npx cap add ios)'); return; }
  const PBXPROJ = path.join(I, 'App.xcodeproj', 'project.pbxproj');

  edit(path.join(I, 'App', 'AppDelegate.swift'), (s) => {
    if (s.includes('capacitorDidRegisterForRemoteNotifications')) return s;
    mustContain(s, 'class AppDelegate', 'AppDelegate.swift');
    const i = s.lastIndexOf('}');
    return s.slice(0, i).replace(/\s*$/, '\n') + `
    // Family Concierge: hand the APNs token (or the failure) to @capacitor/push-notifications.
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
	<string>development</string>${FLAGS.appLinks ? `
	<!-- package.json evenline.appLinks: needs https://${HOST}/.well-known/apple-app-site-association -->
	<key>com.apple.developer.associated-domains</key>
	<array>
		<string>applinks:${HOST}</string>
	</array>` : ''}
</dict>
</plist>
`, 'entitlements: push' + (FLAGS.appLinks ? ' + associated domains' : ''));

  write(path.join(I, 'App', 'PrivacyInfo.xcprivacy'), privacyManifest(!!FLAGS.liveSignIn), 'privacy manifest (liveSignIn=' + !!FLAGS.liveSignIn + ')');

  edit(PBXPROJ, (s) => {
    if (!s.includes('CODE_SIGN_ENTITLEMENTS')) {
      mustContain(s, 'CODE_SIGN_STYLE = Automatic;', 'project.pbxproj');
      s = s.split('CODE_SIGN_STYLE = Automatic;').join('CODE_SIGN_ENTITLEMENTS = App/App.entitlements;\n\t\t\t\tCODE_SIGN_STYLE = Automatic;');
    }
    if (!s.includes(PBX.privacyRef)) {
      const GROUP = /\/\* App \*\/ = \{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = \(\n/;
      const RESOURCES = /isa = PBXResourcesBuildPhase;\n\t\t\tbuildActionMask = \d+;\n\t\t\tfiles = \(\n/;
      if (!GROUP.test(s) || !RESOURCES.test(s)) throw new Error('patch-native: App group or Resources phase not found in project.pbxproj; update this script');
      s = insertAfter(s, '/* Begin PBXBuildFile section */\n',
        `\t\t${PBX.privacyBuild} /* PrivacyInfo.xcprivacy in Resources */ = {isa = PBXBuildFile; fileRef = ${PBX.privacyRef} /* PrivacyInfo.xcprivacy */; };\n`, 'project.pbxproj');
      s = insertAfter(s, '/* Begin PBXFileReference section */\n',
        `\t\t${PBX.privacyRef} /* PrivacyInfo.xcprivacy */ = {isa = PBXFileReference; lastKnownFileType = text.xml; path = PrivacyInfo.xcprivacy; sourceTree = "<group>"; };\n` +
        `\t\t${PBX.entitlementsRef} /* App.entitlements */ = {isa = PBXFileReference; lastKnownFileType = text.plist.entitlements; path = App.entitlements; sourceTree = "<group>"; };\n`, 'project.pbxproj');
      s = s.replace(GROUP, (m) => m + `\t\t\t\t${PBX.entitlementsRef} /* App.entitlements */,\n\t\t\t\t${PBX.privacyRef} /* PrivacyInfo.xcprivacy */,\n`);
      s = s.replace(RESOURCES, (m) => m + `\t\t\t\t${PBX.privacyBuild} /* PrivacyInfo.xcprivacy in Resources */,\n`);
    }
    return s.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${pkg.version};`);
  }, 'Xcode project: entitlements, privacy manifest, marketing version');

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
\t\t\t<string>${APP_ID}</string>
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

  // @capacitor/assets writes new splash images but leaves the template's behind; Xcode warns about unassigned children.
  const SPLASH = path.join(I, 'App', 'Assets.xcassets', 'Splash.imageset');
  if (fs.existsSync(path.join(SPLASH, 'Contents.json'))) {
    const used = new Set(JSON.parse(read(path.join(SPLASH, 'Contents.json'))).images.map((x) => x.filename).filter(Boolean));
    for (const f of fs.readdirSync(SPLASH)) {
      if (f.endsWith('.png') && !used.has(f)) { fs.unlinkSync(path.join(SPLASH, f)); changed++; console.log('  removed unused splash image ' + f); }
    }
  }
}

console.log(`patch-native (liveSignIn=${!!FLAGS.liveSignIn}, appLinks=${!!FLAGS.appLinks}):`);
android();
ios();
console.log(changed ? `patch-native: ${changed} change(s)` : 'patch-native: already up to date');
