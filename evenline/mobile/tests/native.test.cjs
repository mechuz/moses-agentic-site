#!/usr/bin/env node
/* Static checks on the committed native projects and store notes, against the switches in package.json
 * ("evenline": { "liveSignIn", "appLinks" }). No browser, no SDK: run after `npm run sync`.
 *
 *   node tests/native.test.cjs
 *
 * Android: Play's target API floor, edge to edge, no App Link unless appLinks is on, no backups, FCM quiet at launch.
 * iOS: PrivacyInfo.xcprivacy present, valid, wired into Copy Bundle Resources and matching liveSignIn; no Associated
 * Domains unless appLinks is on. Web: the console's CSP agrees with liveSignIn. Store notes: no reviewer account or
 * push claims while the build has no sign-in.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const FLAGS = Object.assign({ liveSignIn: false, appLinks: false }, pkg.evenline || {});
const PLAY_MIN_TARGET = 36;   // new apps and updates from 31 Aug 2026 (extension to 1 Nov 2026)
let failures = 0;
let passes = 0;
function check(name, ok, info) {
  if (ok) { passes++; console.log('  PASS ' + name); } else { failures++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}
const read = (rel) => { const f = path.join(ROOT, rel); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; };
const num = (src, re) => { const m = src && re.exec(src); return m ? parseInt(m[1], 10) : NaN; };

console.log(`switches: liveSignIn=${FLAGS.liveSignIn} appLinks=${FLAGS.appLinks}`);

/* ---------------- Android ---------------- */
console.log('android');
{
  const vars = read('android/variables.gradle');
  const target = num(vars, /targetSdkVersion\s*=\s*(\d+)/);
  const compile = num(vars, /compileSdkVersion\s*=\s*(\d+)/);
  check(`targetSdkVersion ${target} meets Play's API ${PLAY_MIN_TARGET} rule`, target >= PLAY_MIN_TARGET, target);
  check('compileSdkVersion >= targetSdkVersion', compile >= target, { compile, target });
  const app = read('android/app/build.gradle') || '';
  check('release builds are minified (R8)', /buildTypes\s*\{\s*release\s*\{[\s\S]*?minifyEnabled\s+true/.test(app));
  check('versionName comes from package.json', /versionName\s*=\s*evenlinePkg\.version/.test(app));

  const man = read('android/app/src/main/AndroidManifest.xml') || '';
  check('no app data in cloud or device-to-device backups', /android:allowBackup="false"/.test(man) && /android:dataExtractionRules=/.test(man));
  check('evenline:// scheme handled', /<data android:scheme="evenline"\s*\/>/.test(man));
  const autoVerify = /android:autoVerify="true"/.test(man);
  check(FLAGS.appLinks ? 'https App Link present (appLinks on; serve /.well-known/assetlinks.json)' : 'no https App Link (appLinks off: nothing to verify)', autoVerify === !!FLAGS.appLinks);
  check('FCM does not fetch a token at launch (auto-init off)', /firebase_messaging_auto_init_enabled"\s+android:value="false"/.test(man));
  check('POST_NOTIFICATIONS declared (Android 13+ prompt)', /android\.permission\.POST_NOTIFICATIONS/.test(man));

  const main = read('android/app/src/main/java/com/mosesagentic/familyconcierge/MainActivity.java') || '';
  check('MainActivity draws edge to edge', /EdgeToEdge\.enable\(this\)/.test(main));
  const styles = read('android/app/src/main/res/values/styles.xml') || '';
  check('window background is night (behind padded bars on old WebViews)', /AppTheme\.NoActionBar"[\s\S]*?android:windowBackground">@color\/evenline_night/.test(styles));
  check('no status bar colour attributes (ignored edge to edge)', !/android:statusBarColor|android:navigationBarColor/.test(styles));
}

/* ---------------- iOS ---------------- */
console.log('ios');
{
  const priv = read('ios/App/App/PrivacyInfo.xcprivacy');
  check('PrivacyInfo.xcprivacy exists', !!priv);
  const p = priv || '';
  check('privacy manifest is a well-formed plist', /^<\?xml[\s\S]*<plist version="1\.0">\s*<dict>[\s\S]*<\/dict>\s*<\/plist>\s*$/.test(p) && (p.match(/<dict>/g) || []).length === (p.match(/<\/dict>/g) || []).length && (p.match(/<array>/g) || []).length === (p.match(/<\/array>/g) || []).length);
  check('no tracking, no tracking domains', /<key>NSPrivacyTracking<\/key>\s*<false\/>/.test(p) && /<key>NSPrivacyTrackingDomains<\/key>\s*<array\/>/.test(p));
  check('UserDefaults declared with reason CA92.1 (@capacitor/preferences)', /NSPrivacyAccessedAPICategoryUserDefaults<\/string>\s*<key>NSPrivacyAccessedAPITypeReasons<\/key>\s*<array>\s*<string>CA92\.1<\/string>/.test(p));
  const collected = /<key>NSPrivacyCollectedDataTypes<\/key>\s*<array\/>/.test(p) ? 0 : (p.match(/<key>NSPrivacyCollectedDataType<\/key>/g) || []).length;
  check(FLAGS.liveSignIn ? `collected data declared (${collected} types, liveSignIn on)` : 'no collected data declared (liveSignIn off: the build sends nothing)', FLAGS.liveSignIn ? collected > 0 : collected === 0, collected);

  const pbx = read('ios/App/App.xcodeproj/project.pbxproj') || '';
  const ref = (/(\w{24}) \/\* PrivacyInfo\.xcprivacy \*\/ = \{isa = PBXFileReference;[^}]*path = PrivacyInfo\.xcprivacy;/.exec(pbx) || [])[1];
  const bf = ref && (new RegExp('(\\w{24}) /\\* PrivacyInfo\\.xcprivacy in Resources \\*/ = \\{isa = PBXBuildFile; fileRef = ' + ref).exec(pbx) || [])[1];
  const resources = (/isa = PBXResourcesBuildPhase;[\s\S]*?files = \(([\s\S]*?)\);/.exec(pbx) || [])[1] || '';
  const group = (/\/\* App \*\/ = \{\s*isa = PBXGroup;\s*children = \(([\s\S]*?)\);/.exec(pbx) || [])[1] || '';
  check('PrivacyInfo.xcprivacy is in the App group', !!ref && group.includes(ref));
  check('PrivacyInfo.xcprivacy is in Copy Bundle Resources', !!bf && resources.includes(bf));
  check('entitlements wired (push capability)', /CODE_SIGN_ENTITLEMENTS = App\/App\.entitlements;/.test(pbx));
  const ent = read('ios/App/App/App.entitlements') || '';
  check('aps-environment entitlement present', /<key>aps-environment<\/key>/.test(ent));
  const assoc = /com\.apple\.developer\.associated-domains/.test(ent);
  check(FLAGS.appLinks ? 'Associated Domains present (appLinks on; serve apple-app-site-association)' : 'no Associated Domains (appLinks off)', assoc === !!FLAGS.appLinks);
  const info = read('ios/App/App/Info.plist') || '';
  check('evenline:// URL scheme registered', /<key>CFBundleURLSchemes<\/key>\s*<array>\s*<string>evenline<\/string>/.test(info));
  check('export compliance answered (ITSAppUsesNonExemptEncryption false)', /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/.test(info));
}

/* ---------------- web bundle ---------------- */
console.log('web bundle');
{
  const html = read('www/concierge/app/index.html');
  if (!html) check('www/ built (npm run sync:web)', false);
  else {
    const csp = (/Content-Security-Policy" content="([^"]*)"/.exec(html) || [])[1] || '';
    const connect = ((/connect-src([^;]*)/.exec(csp) || [])[1] || '').trim().split(/\s+/).filter((s) => s && !/^'(self|none)'$/.test(s));
    check(FLAGS.liveSignIn ? 'console can reach its server (connect-src)' : "console cannot send anything off the device (connect-src 'self')", FLAGS.liveSignIn ? connect.length > 0 : connect.length === 0, connect);
    check('native bridge is bundled', /native-bridge\.js/.test(html));
  }
}

/* ---------------- store notes ---------------- */
console.log('store notes');
{
  const as = read('store/app-store.md') || '';
  const gp = read('store/google-play.md') || '';
  if (!FLAGS.liveSignIn) {
    check('App Store: "Data Not Collected" for this build', /Data Not Collected/.test(as));
    check('Play: "No data collected" for this build', /No data collected/i.test(gp));
    // Live-only answers sit under a "When live sign-in ships" heading; everything else describes this build.
    const thisBuild = (md) => md.replace(/^(#{2,4}) [^\n]*When live sign-in ships[^\n]*\n[\s\S]*?(?=^#{2,4} (?![^\n]*When live)|(?![\s\S]))/gm, '');
    check('no reviewer account or sign-in for this build outside the live-only sections', !/appreview@|Sign-in required:?\**\s*\**Yes/i.test(thisBuild(as) + thisBuild(gp)), (thisBuild(as) + thisBuild(gp)).match(/[^\n]*(appreview@|Sign-in required:?\**\s*\**Yes)[^\n]*/gi));
    check('reviewer notes say: no sign-in, fictional sample data', /Sign-in required: No/.test(as) && /No sign-in; opens with fictional sample data/.test(as) && /No sign-in; opens with\s+fictional sample data/.test(gp));
    check('no push notification promises in the listings', !/NOTIFICATIONS THAT MATTER|alert the moment|Urgent alerts for P1/i.test(as + gp));
  }
  check('account deletion path documented (App Store)', /Request account deletion/.test(as) && /Delete my account/.test(as));
  check('account deletion path and web URL documented (Play)', /Request account deletion/.test(gp) && /support\.html#delete-account/.test(gp));
  check('no hand-off timer colours promised (the Line shows Waiting and its age)', !/turns? amber|amber, then red|\b(amber|red)\b[^.\n]*timer|timer[^.\n]*\b(amber|red)\b/i.test(as + gp));
}

/* ---------------- Bridge source (src/; www/ is rebuilt by npm run sync) ---------------- */
console.log('bridge source');
{
  const br = read('src/native-bridge.js') || '';
  const ch = /createChannel', \{ id: 'p1', name: '([^']*)', description: '([^']*)'/.exec(br) || [];
  check('emergency push channel named by severity (spec r7 7.7)', ch[1] === 'Emergencies (severity 5)' && ch[2] === 'Severity 5 emergencies that need someone now', ch.slice(1));
  const visible = br.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  check('no user-visible "P1" wording in the bridge (people see severity)', !/['"][^'"\n]*\bP[1-5]\b[^'"\n]*['"]/.test(visible), (visible.match(/['"][^'"\n]*\bP[1-5]\b[^'"\n]*['"]/g) || []));
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
