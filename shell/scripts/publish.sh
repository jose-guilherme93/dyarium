#!/usr/bin/env bash
#
# Publica o APK do shell no release `shell-latest`, que e o canal que o
# DyariumUpdater le. Analogico ao scripts/android-publish.sh do app Expo, mas
# para o pacote com.dyarium.shell e sem runtimeVersion (nao ha OTA aqui).
#
# Uso: scripts/publish.sh [apk] [release]   (release padrao: shell-latest)
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APK="${1:-$ROOT/android/app/build/outputs/apk/release/app-release.apk}"
RELEASE="${2:-shell-latest}"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
JAVA_HOME="${JAVA_HOME:-$HOME/jdk-21}"
BUILD_TOOLS="${ANDROID_BUILD_TOOLS:-36.0.0}"
export PATH="$JAVA_HOME/bin:$PATH"
AAPT="$SDK/build-tools/$BUILD_TOOLS/aapt"
APKSIGNER="$SDK/build-tools/$BUILD_TOOLS/apksigner"

[ -f "$APK" ] || { echo "APK nao encontrado: $APK" >&2; exit 2; }
command -v gh >/dev/null || { echo "gh ausente: autentique o GitHub CLI" >&2; exit 2; }
[ -x "$AAPT" ] || { echo "aapt ausente em $AAPT" >&2; exit 2; }

VERSION_CODE="$("$AAPT" dump badging "$APK" | sed -n "s/.*versionCode='\([0-9]*\)'.*/\1/p" | head -1)"
VERSION_NAME="$("$AAPT" dump badging "$APK" | sed -n "s/.*versionName='\([^']*\)'.*/\1/p" | head -1)"
PACKAGE="$("$AAPT" dump badging "$APK" | sed -n "s/^package: name='\([^']*\)'.*/\1/p" | head -1)"
[ -n "$VERSION_CODE" ] || { echo "nao li o versionCode" >&2; exit 2; }
[ "$PACKAGE" = "com.dyarium.shell" ] || { echo "pacote inesperado: $PACKAGE" >&2; exit 2; }

CERT="$("$APKSIGNER" verify --print-certs "$APK" 2>&1)" || { echo "nao li a assinatura: $CERT" >&2; exit 2; }
if printf '%s' "$CERT" | grep -qi 'Android Debug'; then
  echo "APK debug-signed; o updater recusa. Rode PROFILE=release com a keystore de producao." >&2
  exit 2
fi
SHA="$(sha256sum "$APK" | awk '{print $1}')"
SIZE="$(stat -c %s "$APK")"
NAME="dyarium-shell.apk"
URL="https://github.com/jose-guilherme93/dyarium/releases/download/$RELEASE/$NAME"
WORK="$(mktemp -d)"
UPDATE="$WORK/update.json"
cat > "$UPDATE" <<EOF
{
  "version": "$VERSION_NAME",
  "versionCode": $VERSION_CODE,
  "apkUrl": "$URL",
  "sha256": "$SHA",
  "size": $SIZE
}
EOF

echo "publicando $NAME (versionCode $VERSION_CODE) em $RELEASE"
gh release view "$RELEASE" >/dev/null 2>&1 || \
  gh release create "$RELEASE" --title "dyarium shell (cliente Android)" \
    --notes "APK do cliente Capacitor. O proprio app se atualiza a partir daqui; instalar so uma vez."
cp "$APK" "$WORK/$NAME"
gh release upload "$RELEASE" "$WORK/$NAME" "$UPDATE" --clobber
rm -rf "$WORK"
echo "publicado. download: $URL"
echo "manifesto: https://github.com/jose-guilherme93/dyarium/releases/download/$RELEASE/update.json"
