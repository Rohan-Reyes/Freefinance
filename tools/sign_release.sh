#!/usr/bin/env bash
# Signs a release APK with the rotated key, so phones with the old signature update in place.
# Android 9+ verifies the new key through the lineage; older phones keep verifying the old key.
# Usage: tools/sign_release.sh <input.apk> <output.apk>
# Keys live outside the repo in FF_KEY_DIR (default ~/.freefinance-signing). Never commit them.
set -euo pipefail
IN=$1; OUT=$2
ROOT=$(cd "$(dirname "$0")/.." && pwd)
KEYS=${FF_KEY_DIR:-$HOME/.freefinance-signing}; command -v cygpath >/dev/null && { KEYS=$(cygpath -m "$KEYS"); ROOT=$(cygpath -m "$ROOT"); }
SDK=${ANDROID_HOME:-$HOME/AppData/Local/Android/Sdk}
TOOLS=$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)
APKSIGNER="$TOOLS/apksigner"; [ -f "$APKSIGNER.bat" ] && APKSIGNER="$APKSIGNER.bat"
ZIPALIGN="$TOOLS/zipalign"; [ -f "$ZIPALIGN.exe" ] && ZIPALIGN="$ZIPALIGN.exe"
OLD="$ROOT/debug.keystore"; NEW="$KEYS/release.keystore"; LINEAGE="$KEYS/release.lineage"
for f in "$OLD" "$NEW" "$LINEAGE" "$KEYS/release.pass"; do [ -f "$f" ] || { echo "Missing $f" >&2; exit 1; }; done

"$ZIPALIGN" -f -P 16 4 "$IN" "$OUT.aligned"
"$APKSIGNER" sign --out "$OUT" --rotation-min-sdk-version 28 --lineage "$LINEAGE" \
  --ks "$OLD" --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android \
  --next-signer --ks "$NEW" --ks-key-alias release --ks-pass "file:$KEYS/release.pass" \
  "$OUT.aligned"
rm -f "$OUT.aligned" "$OUT.idsig"
"$APKSIGNER" verify --min-sdk-version 24 --verbose "$OUT" | grep -E 'Verified using|Number of signers'
