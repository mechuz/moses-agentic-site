#!/usr/bin/env bash
# Build www/ (Capacitor's webDir) from the Family Concierge PWA.
#
#   public/concierge/app/     ->  www/concierge/app/
#   public/concierge/assets/  ->  www/concierge/assets/
#   src/native-bridge.js      ->  www/concierge/native/native-bridge.js (+ native-config.js)
#   www/index.html           ->  redirect to /concierge/app/
#
# The PWA uses root-relative URLs (/concierge/app/..., /concierge/assets/...). Capacitor serves www/ at the
# origin root (https://localhost on Android, capacitor://localhost on iOS), so mirroring the folder layout
# keeps every one of those URLs working with no rewriting. scripts/prepare-www.cjs then rewrites only what
# has to change inside the app:
#   - links to the marketing site (/concierge/, /concierge/security.html, ...) become https://mosesagentic.com/...
#     so they open in the system browser instead of 404ing inside the bundle
#   - the bridge scripts are added to app/index.html (skipped if the PWA already includes native-bridge.js)
#   - sw.js is replaced with a stub that unregisters itself (the bundle is already offline, and a cache-first
#     worker would keep serving the previous release's files after an app update)
#
# Environment:
#   EVENLINE_WEB_SRC        PWA source folder (default: <repo>/public/concierge)
#   EVENLINE_SITE_ORIGIN    where marketing links point (default: https://mosesagentic.com)
#   EVENLINE_PUSH_ANDROID   1/0. Default: 1 only if android/app/google-services.json exists
#   EVENLINE_PUSH_IOS       1/0. Default: 1
#   EVENLINE_CSP_INLINE     1 = allow inline scripts in the bundled CSP (only for very old Android WebViews
#                           that lack document-start script injection; see README)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
SRC="${EVENLINE_WEB_SRC:-$REPO/public/concierge}"
OUT="$HERE/www"

if [[ ! -f "$SRC/app/index.html" ]]; then
  echo "sync-web: PWA not found at $SRC/app/index.html (set EVENLINE_WEB_SRC)" >&2
  exit 1
fi
if [[ ! -d "$SRC/assets" ]]; then
  echo "sync-web: shared assets not found at $SRC/assets" >&2
  exit 1
fi

rm -rf "$OUT"
mkdir -p "$OUT/concierge/native"
cp -R "$SRC/app" "$OUT/concierge/app"
cp -R "$SRC/assets" "$OUT/concierge/assets"
cp "$HERE/src/native-bridge.js" "$OUT/concierge/native/native-bridge.js"
cp "$HERE/src/native.css" "$OUT/concierge/native/native.css"

# Housekeeping: nothing from the OS or editors goes into the binary.
find "$OUT" \( -name '.DS_Store' -o -name '*.map' -o -name '*~' -o -name '.*.swp' \) -type f -delete

node "$HERE/scripts/prepare-www.cjs" "$OUT"

files=$(find "$OUT" -type f | wc -l | tr -d ' ')
size=$(du -sk "$OUT" | cut -f1)
echo "sync-web: www/ ready (${files} files, ${size} KB) from ${SRC#$REPO/}"
