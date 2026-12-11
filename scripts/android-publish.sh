#!/usr/bin/env bash
#
# Publica o APK do build local no release que o updater nativo le.
#
# O app le o update.json do canal e compara o versionCode; se for maior, baixa
# o APK, confere sha256/pacote/assinatura e abre o instalador. Ninguem baixa
# arquivo manualmente.
#
# Uso: scripts/android-publish.sh apk/app-release.apk [release]
#   release padrao: mobile-latest (producao); dev: mobile-latest-dev
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APK="${1:-}"
RELEASE="${2:-mobile-latest}"
[ -n "$APK" ] || { echo "uso: $0 <apk> [release]" >&2; exit 2; }
[ -f "$APK" ] || { echo "APK nao encontrado: $APK" >&2; exit 2; }
case "$RELEASE" in
  mobile-latest|mobile-latest-dev) ;;
  *) echo "release invalido: $RELEASE" >&2; exit 2 ;;
esac

SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
JAVA_HOME="${JAVA_HOME:-$HOME/jdk-17}"
BUILD_TOOLS="${ANDROID_BUILD_TOOLS:-36.0.0}"
export PATH="$JAVA_HOME/bin:$PATH"
AAPT="$SDK/build-tools/$BUILD_TOOLS/aapt"
APKSIGNER="$SDK/build-tools/$BUILD_TOOLS/apksigner"
[ -x "$AAPT" ] || { echo "aapt nao encontrado em $AAPT; rode scripts/android-setup.sh" >&2; exit 2; }
[ -x "$APKSIGNER" ] || { echo "apksigner nao encontrado em $APKSIGNER" >&2; exit 2; }
command -v gh >/dev/null 2>&1 || { echo "gh ausente: instale o GitHub CLI e autentique" >&2; exit 2; }

VERSION_CODE="$("$AAPT" dump badging "$APK" | sed -n "s/.*versionCode='\([0-9]*\)'.*/\1/p" | head -1)"
VERSION_NAME="$("$AAPT" dump badging "$APK" | sed -n "s/.*versionName='\([^']*\)'.*/\1/p" | head -1)"
PACKAGE="$("$AAPT" dump badging "$APK" | sed -n "s/^package: name='\([^']*\)'.*/\1/p" | head -1)"
[ -n "$VERSION_CODE" ] || { echo "nao consegui ler o versionCode do APK" >&2; exit 2; }
EXPECTED_PACKAGE="com.dyarium.app"
[ "$RELEASE" = "mobile-latest-dev" ] && EXPECTED_PACKAGE="com.dyarium.app.dev"
[ "$PACKAGE" = "$EXPECTED_PACKAGE" ] || { echo "pacote inesperado: $PACKAGE (esperado $EXPECTED_PACKAGE)" >&2; exit 2; }

# A assinatura precisa ser a mesma do app instalado; a debug keystore nunca
# serve. Em producao o certificado e o do EAS. Se o apksigner nao conseguir
# ler, o script para: nao publica APK de assinatura desconhecida.
CERT="$("$APKSIGNER" verify --print-certs "$APK" 2>&1)" || {
  echo "nao consegui ler a assinatura do APK: $CERT" >&2; exit 2;
}
# O dev client e debug-signed de proposito: ele conecta no Metro e e instalado
# uma unica vez. A partir dai o dev tambem se atualiza pelo proprio app, desde
# que a assinatura bata com a do app instalado. Producao continua recusando a
# debug keystore.
if printf '%s' "$CERT" | grep -q 'Android Debug'; then
  if [ "$RELEASE" != "mobile-latest-dev" ]; then
    echo "APK assinado com a debug keystore; o updater recusa. Exporte DYARIUM_ANDROID_KEYSTORE*." >&2
    exit 2
  fi
  # Certificado do dev client ja instalado no aparelho (debug keystore da VPS).
  DEV_CERT="${DYARIUM_DEV_CERT_SHA256:-fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c}"
  if ! printf '%s' "$CERT" | grep -qi "$DEV_CERT"; then
    echo "debug cert diferente da instalada no dev ($DEV_CERT)" >&2
    exit 2
  fi
fi
EXPECTED="${DYARIUM_ANDROID_CERT_SHA256:-}"
if [ -n "$EXPECTED" ] && ! printf '%s' "$CERT" | grep -qi "$EXPECTED"; then
  echo "assinatura diferente da esperada ($EXPECTED)" >&2
  exit 2
fi

RUNTIME="$(node -p "require('$ROOT/mobile/app.json').expo.runtimeVersion")"
SHA="$(sha256sum "$APK" | awk '{print $1}')"
SIZE="$(stat -c %s "$APK")"
if [ "$RELEASE" = "mobile-latest-dev" ]; then
  NAME="dyarium-dev.apk"
else
  NAME="$(basename "$APK")"
fi
URL="https://github.com/jose-guilherme93/dyarium/releases/download/$RELEASE/$NAME"
UPDATE="$ROOT/mobile/update.json"

cat > "$UPDATE" <<EOF
{
  "version": "$VERSION_NAME",
  "versionCode": $VERSION_CODE,
  "runtimeVersion": "$RUNTIME",
  "apkUrl": "$URL",
  "sha256": "$SHA",
  "size": $SIZE
}
EOF

echo "publicando $NAME (versionCode $VERSION_CODE, runtime $RUNTIME) em $RELEASE"
gh release view "$RELEASE" >/dev/null 2>&1 || gh release create "$RELEASE" --title "Dyarium ${RELEASE#mobile-}" --notes "APK e manifesto do updater nativo."
if [ "$NAME" = "$(basename "$APK")" ]; then
  gh release upload "$RELEASE" "$APK" "$UPDATE" --clobber
else
  cp "$APK" "/tmp/$NAME"
  gh release upload "$RELEASE" "/tmp/$NAME" "$UPDATE" --clobber
  rm -f "/tmp/$NAME"
fi
rm -f "$UPDATE"
echo "publicado em $RELEASE; o app baixa pelo banner."
