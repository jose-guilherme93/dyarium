#!/usr/bin/env bash
#
# Build Android local e incremental, com teto de RAM.
#
# Nao usa EAS Build na nuvem: a compilacao roda na maquina (VPS ou hp240). O
# `android/` gerado e os caches ficam entre builds; nao rode `prebuild --clean`
# sem mudanca nativa. O APK assinado vai para o release e o app instala pelo
# banner (scripts/android-publish.sh).
#
# Uso:
#   scripts/android-build.sh --prebuild              # producao (mobile-latest)
#   PROFILE=device scripts/android-build.sh           # app de dev
#   ANDROID_VERSION_CODE=34 scripts/android-build.sh  # versionCode explicito
#
# Keystore: exporte DYARIUM_ANDROID_KEYSTORE, DYARIUM_ANDROID_KEYSTORE_PASSWORD,
# DYARIUM_ANDROID_KEY_ALIAS e DYARIUM_ANDROID_KEY_PASSWORD uma vez. Sem isso o
# release sai com a debug keystore e o updater recusa a instalacao.
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOBILE="$ROOT/mobile"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
JDK="${JAVA_HOME:-$HOME/jdk-17}"
MEM_MAX="${ANDROID_BUILD_MEMORY_MAX:-3G}"
MEM_SWAP="${ANDROID_BUILD_SWAP_MAX:-2G}"
CPU_QUOTA="${ANDROID_BUILD_CPU_QUOTA:-300%}"
GRADLE_HOME="${ANDROID_BUILD_GRADLE_HOME:-$HOME/.gradle-dyarium}"
PROFILE="${PROFILE:-production}"
PREBUILD=0
while [ $# -gt 0 ]; do
  case "$1" in
    --prebuild) PREBUILD=1 ;;
    --profile) PROFILE="${2:?--profile precisa de valor}"; shift ;;
    *) echo "argumento desconhecido: $1" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '%s\n' "$*"; }
die() { printf '%s\n' "$*" >&2; exit 1; }

[ -x "$JDK/bin/java" ] || die "JDK ausente em $JDK: rode scripts/android-setup.sh"
[ -d "$SDK" ] || die "Android SDK ausente em $SDK: rode scripts/android-setup.sh"

# Env vem do perfil do eas.json para nao divergir do build de nuvem. Valores sao
# publicos; o que e segredo (keystore) fica fora do repositorio.
CHANNEL="$(node -e '
  const e = require(process.argv[1]);
  const p = e.build?.[process.argv[2]];
  if (!p) { console.error("perfil inexistente: " + process.argv[2]); process.exit(2); }
  console.log(p.channel ?? process.argv[2]);
' "$MOBILE/eas.json" "$PROFILE")" || die "perfil $PROFILE invalido no eas.json"

while IFS= read -r line; do export "$line"; done < <(
  node -e '
    const e = require(process.argv[1]);
    for (const [key, value] of Object.entries(e.build?.[process.argv[2]]?.env ?? {})) {
      if (/^[A-Za-z0-9_]+$/.test(key)) console.log(`${key}=${String(value)}`);
    }
  ' "$MOBILE/eas.json" "$PROFILE"
)

if [ "$CHANNEL" = "production" ]; then
  : "${ANDROID_VERSION_CODE:?defina ANDROID_VERSION_CODE (o instalado e 30; o proximo precisa ser maior)}"
  export EXPO_PUBLIC_NATIVE_UPDATE_URL="${EXPO_PUBLIC_NATIVE_UPDATE_URL:-https://github.com/jose-guilherme93/dyarium/releases/download/mobile-latest/update.json}"
else
  export DYARIUM_DEV="${DYARIUM_DEV:-1}"
  export EXPO_PUBLIC_NATIVE_UPDATE_URL="${EXPO_PUBLIC_NATIVE_UPDATE_URL:-https://github.com/jose-guilherme93/dyarium/releases/download/mobile-latest-dev/update.json}"
fi
# O app.config.js le o perfil/canal para gravar `expo-channel-name` no binario.
# Sem isto, um build local de producao sobe sem canal e o checkForUpdate do EAS
# falha com "expo-channel-name required".
export EAS_BUILD_PROFILE="$PROFILE"
export DYARIUM_UPDATE_CHANNEL="$CHANNEL"
export ORG_GRADLE_PROJECT_rnllamaVariants="${RNLLAMA_VARIANTS:-${ORG_GRADLE_PROJECT_rnllamaVariants:-rnllama_v8_2_dotprod_i8mm}}"
if [ -n "${ANDROID_VERSION_CODE:-}" ]; then
  export DYARIUM_ANDROID_VERSION_CODE="$ANDROID_VERSION_CODE"
fi
export REACT_NATIVE_ARCHITECTURES="${REACT_NATIVE_ARCHITECTURES:-arm64-v8a}"

export JAVA_HOME="$JDK"
export PATH="$JDK/bin:$SDK/platform-tools:$SDK/cmdline-tools/latest/bin:$PATH"
export ANDROID_HOME="$SDK"
export ANDROID_SDK_ROOT="$SDK"
export ANDROID_NDK_HOME="${ANDROID_NDK_HOME:-$SDK/ndk/27.1.12297006}"
export GRADLE_USER_HOME="$GRADLE_HOME"
export CCACHE_DIR="${CCACHE_DIR:-$HOME/.ccache-dyarium}"
export USE_CCACHE="${USE_CCACHE:-1}"
export CMAKE_BUILD_PARALLEL_LEVEL=1
# O ninja do AGP dimensiona os jobs por availableProcessors(); limitar o JVM
# e o que impede 4 compilacoes do llama.cpp ao mesmo tempo (pico de RAM).
export JAVA_TOOL_OPTIONS="${JAVA_TOOL_OPTIONS:--XX:ActiveProcessorCount=2}"
export NODE_OPTIONS="--max-old-space-size=512"
export UV_THREADPOOL_SIZE=2
export MALLOC_ARENA_MAX=2
export MOBILE ROOT

mkdir -p "$GRADLE_USER_HOME" "$CCACHE_DIR"
cat > "$GRADLE_USER_HOME/gradle.properties" <<'EOF'
org.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=512m
org.gradle.workers.max=1
org.gradle.parallel=false
org.gradle.daemon=false
org.gradle.caching=true
kotlin.daemon.jvmargs=-Xmx512m
EOF

say "perfil $PROFILE (canal $CHANNEL), versionCode ${ANDROID_VERSION_CODE:-auto}, variantes $ORG_GRADLE_PROJECT_rnllamaVariants"
if [ ! -d "$MOBILE/android" ] || [ "$PREBUILD" = "1" ]; then
  say "prebuild do android/ (o diretorio fica entre builds)"
  ( cd "$MOBILE" && npx expo prebuild --platform android --no-install )
fi

build() {
  cd "$MOBILE/android"
  ./gradlew :app:assembleRelease \
    --no-daemon \
    --max-workers=1 \
    --build-cache \
    "-PreactNativeArchitectures=${REACT_NATIVE_ARCHITECTURES}"
}

say "build local (1 worker, teto $MEM_MAX + $MEM_SWAP de swap, $CPU_QUOTA)"
if systemd-run --user --scope --quiet -p MemoryMax=64M true >/dev/null 2>&1; then
  systemd-run --user --scope --quiet \
    -p MemoryMax="$MEM_MAX" \
    -p MemorySwapMax="$MEM_SWAP" \
    -p CPUQuota="$CPU_QUOTA" \
    --nice=10 \
    -- bash -c "$(declare -f build); build"
else
  say "aviso: systemd-run --user indisponivel; rodando sem cgroup. Nao rode junto com outro trabalho pesado." >&2
  build
fi

APK="$MOBILE/android/app/build/outputs/apk/release/app-release.apk"
[ -f "$APK" ] || die "APK nao encontrado em $APK"
say ""
say "APK: $APK"
say "publique com: scripts/android-publish.sh \"$APK\""
