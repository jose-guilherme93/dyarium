#!/usr/bin/env bash
#
# Build do dev client (arm64) e publicacao no canal de dev.
#
# O dev client e instalado uma unica vez; a partir dai ele se atualiza pelo
# proprio app, igual a producao: le o update.json de mobile-latest-dev, compara
# o versionCode, baixa e instala. Ninguem baixa APK nem desinstala o app.
#
# Uso: scripts/android-dev-client.sh [--prebuild]
#   --prebuild  regenera android/ (so quando a config nativa mudar)
#
# Requer o keystore do dev? Nao: o dev client usa a debug keystore da maquina,
# que e a mesma assinatura do app de dev ja instalado. O android-publish.sh
# aceita isso apenas no canal mobile-latest-dev e confere o certificado.
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOBILE="$ROOT/mobile"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
JDK="${JAVA_HOME:-$HOME/jdk-17}"
AAPT="${ANDROID_BUILD_TOOLS:-$SDK/build-tools/36.0.0}/aapt"
PREBUILD=0
while [ $# -gt 0 ]; do
  case "$1" in
    --prebuild) PREBUILD=1 ;;
    *) echo "argumento desconhecido: $1" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '%s\n' "$*"; }
die() { printf '%s\n' "$*" >&2; exit 1; }

[ -x "$JDK/bin/java" ] || die "JDK ausente em $JDK"
[ -d "$SDK" ] || die "Android SDK ausente em $SDK"
[ -x "$AAPT" ] || die "aapt ausente em $AAPT"
command -v gh >/dev/null 2>&1 || die "gh ausente: instale e autentique o GitHub CLI"

# Proximo versionCode: o publicado no canal + 1. Sem rede cai para o valor do
# android/ gerado, que o prebuild regrava do app.json.
NEXT_CODE=""
TMP_DIR="$(mktemp -d)"
if gh release download mobile-latest-dev --repo jose-guilherme93/dyarium \
  --pattern update.json --dir "$TMP_DIR" --clobber >/dev/null 2>&1; then
  NEXT_CODE="$(node -e '
    const fs = require("fs");
    try {
      const code = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).versionCode;
      if (Number.isInteger(code) && code > 0) console.log(code + 1);
    } catch {}
  ' "$TMP_DIR/update.json")"
fi
rm -rf "$TMP_DIR"
if [ -z "$NEXT_CODE" ] && [ -f "$MOBILE/android/app/build.gradle" ]; then
  CURRENT="$(sed -n 's/.*versionCode \([0-9][0-9]*\).*/\1/p' "$MOBILE/android/app/build.gradle" | head -1)"
  [ -n "$CURRENT" ] && NEXT_CODE=$((CURRENT + 1))
fi
[ -n "$NEXT_CODE" ] || NEXT_CODE=1

export JAVA_HOME="$JDK"
export PATH="$JDK/bin:$SDK/platform-tools:$PATH"
export ANDROID_HOME="$SDK"
export ANDROID_SDK_ROOT="$SDK"
export ANDROID_NDK_HOME="${ANDROID_NDK_HOME:-$SDK/ndk/27.1.12297006}"
export GRADLE_USER_HOME="${ANDROID_BUILD_GRADLE_HOME:-$HOME/.gradle-dyarium}"
export JAVA_TOOL_OPTIONS="${JAVA_TOOL_OPTIONS:--XX:ActiveProcessorCount=2}"
export NODE_OPTIONS="--max-old-space-size=512"
export UV_THREADPOOL_SIZE=2
export MALLOC_ARENA_MAX=2
export CMAKE_BUILD_PARALLEL_LEVEL=1
export ORG_GRADLE_PROJECT_rnllamaVariants="${RNLLAMA_VARIANTS:-rnllama_v8_2_dotprod_i8mm}"
export MOBILE ROOT

if [ ! -d "$MOBILE/android" ] || [ "$PREBUILD" = "1" ]; then
  say "prebuild do dev client (development, arm64)"
  ( cd "$MOBILE" && EAS_BUILD_PROFILE=development DYARIUM_DEV=1 \
      EXPO_PUBLIC_LOCAL_ANALYSIS=1 \
      EXPO_PUBLIC_NATIVE_UPDATE_URL="https://github.com/jose-guilherme93/dyarium/releases/download/mobile-latest-dev/update.json" \
      EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID="629798939070-ed93ipv9b6ds6s151q3ld9rkbkqvtuo3.apps.googleusercontent.com" \
      EXPO_PUBLIC_SENTRY_DSN="https://0fa6470a75920feb6c2f26ff18ec8275@o4512492746833920.ingest.de.sentry.io/4512492755943504" \
      SENTRY_DISABLE_AUTO_UPLOAD=true \
      npx expo prebuild --platform android --no-install )
fi

# O versionCode do build local e patch no projeto gerado: o prebuild nao roda a
# cada build, entao o cache nativo (CMake, Gradle) continua valendo.
GRADLE_FILE="$MOBILE/android/app/build.gradle"
[ -f "$GRADLE_FILE" ] || die "android/app/build.gradle nao existe"
sed -i -E "s/^([[:space:]]*)versionCode [0-9]+/\1versionCode $NEXT_CODE/" "$GRADLE_FILE"
say "dev client arm64, versionCode $NEXT_CODE"

build() {
  cd "$MOBILE/android"
  ./gradlew :app:assembleDebug --no-daemon --max-workers=1 --build-cache \
    -PreactNativeArchitectures=arm64-v8a
}
if systemd-run --user --scope --quiet -p MemoryMax=64M true >/dev/null 2>&1; then
  systemd-run --user --scope --quiet \
    -p MemoryMax=3500M -p MemorySwapMax=4500M -p CPUQuota=300% --nice=10 \
    -- bash -c "$(declare -f build); build"
else
  build
fi

APK="$MOBILE/android/app/build/outputs/apk/debug/app-debug.apk"
[ -f "$APK" ] || die "APK nao encontrado em $APK"
"$ROOT/scripts/android-publish.sh" "$APK" mobile-latest-dev
say "dev client $NEXT_CODE publicado; o app instalado mostra o banner e atualiza."
