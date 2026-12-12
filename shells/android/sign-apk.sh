#!/usr/bin/env bash
# Aligns and signs the unsigned release APK produced by Gradle.
#
#   bash sign-apk.sh <output.apk>
#
# Signing key: if ANDROID_KEYSTORE_BASE64 (+ ANDROID_KEYSTORE_PASSWORD and
# ANDROID_KEY_ALIAS, optional ANDROID_KEY_PASSWORD) are set as repository
# secrets, that keystore is used - keep the same one for every release so players
# can update over an older install. Otherwise a one-off key is generated: the APK
# installs fine, but an update signed with a different key must be uninstalled first.
set -euo pipefail

OUT="${1:?usage: sign-apk.sh <output.apk>}"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[ -n "$SDK" ] || { echo "::error::ANDROID_HOME is not set"; exit 1; }

UNSIGNED="$(ls android/app/build/outputs/apk/release/*.apk 2>/dev/null | head -n1 || true)"
[ -n "$UNSIGNED" ] || { echo "::error::No release APK found under android/app/build/outputs/apk/release"; exit 1; }
BT="$(ls -d "$SDK"/build-tools/* | sort -V | tail -n1)"
echo "build-tools: $BT"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
KS="$WORK/release.p12"

if [ -n "${ANDROID_KEYSTORE_BASE64:-}" ]; then
  echo "$ANDROID_KEYSTORE_BASE64" | base64 -d > "$KS"
  : "${ANDROID_KEYSTORE_PASSWORD:?ANDROID_KEYSTORE_PASSWORD secret is missing}"
  : "${ANDROID_KEY_ALIAS:?ANDROID_KEY_ALIAS secret is missing}"
  export DRACO_KS_PASS="$ANDROID_KEYSTORE_PASSWORD"
  export DRACO_KEY_PASS="${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}"
  ALIAS="$ANDROID_KEY_ALIAS"
  echo "Signing with the keystore from repository secrets"
else
  export DRACO_KS_PASS="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)"
  export DRACO_KEY_PASS="$DRACO_KS_PASS"
  ALIAS="draco"
  keytool -genkeypair -keystore "$KS" -storetype PKCS12 -alias "$ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$DRACO_KS_PASS" -keypass "$DRACO_KEY_PASS" -dname "CN=DracoEngine Game, O=DracoEngine, C=ID" >/dev/null
  echo "::warning::No ANDROID_KEYSTORE_BASE64 secret set - signed with a temporary key. Add a keystore secret so future builds can update this install."
fi

"$BT/zipalign" -p -f 4 "$UNSIGNED" "$WORK/aligned.apk"
"$BT/apksigner" sign --ks "$KS" --ks-key-alias "$ALIAS" --ks-pass env:DRACO_KS_PASS --key-pass env:DRACO_KEY_PASS --out "$OUT" "$WORK/aligned.apk"
"$BT/apksigner" verify --verbose "$OUT" | head -n 5
echo "Signed APK: $OUT ($(du -h "$OUT" | cut -f1))"
