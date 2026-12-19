#!/usr/bin/env bash
# Aligns and signs the unsigned release APK produced by Gradle.
#
#   bash sign-apk.sh <output.apk>
#
# Signing key: a one-off key is generated for every build, so no secret has to be stored anywhere and
# anybody can build an app. The APK installs fine on any phone. The trade-off: an update built later
# carries a different key, so players must uninstall the old version before installing the new one.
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

export DRACO_KS_PASS="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)"
export DRACO_KEY_PASS="$DRACO_KS_PASS"
ALIAS="draco"
keytool -genkeypair -keystore "$KS" -storetype PKCS12 -alias "$ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass "$DRACO_KS_PASS" -keypass "$DRACO_KEY_PASS" -dname "CN=DracoEngine Game, O=DracoEngine, C=ID" >/dev/null
echo "Signing with a one-off key made for this build"

"$BT/zipalign" -p -f 4 "$UNSIGNED" "$WORK/aligned.apk"
"$BT/apksigner" sign --ks "$KS" --ks-key-alias "$ALIAS" --ks-pass env:DRACO_KS_PASS --key-pass env:DRACO_KEY_PASS --out "$OUT" "$WORK/aligned.apk"
"$BT/apksigner" verify --verbose "$OUT" | head -n 5
echo "Signed APK: $OUT ($(du -h "$OUT" | cut -f1))"
