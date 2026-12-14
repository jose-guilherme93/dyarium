#!/usr/bin/env bash
#
# Build do APK do shell Capacitor, com os mesmos tetos de RAM do
# scripts/android-build.sh (VPS pequena; ver AGENTS.md).
#
# Uso:
#   DYARIUM_URL=https://<host> scripts/build.sh            # debug (smoke)
#   DYARIUM_URL=https://<host> PROFILE=release scripts/build.sh
#
# DYARIUM_URL e obrigatoria: sem ela o app carrega o placeholder local e nao
# tem para onde apontar. O valor real nunca vai para o repositorio.
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
JDK="${JAVA_HOME:-$HOME/jdk-21}"
GRADLE_HOME="${ANDROID_BUILD_GRADLE_HOME:-$HOME/.gradle-dyarium}"
PROFILE="${PROFILE:-debug}"
MEM_MAX="${ANDROID_BUILD_MEMORY_MAX:-3G}"
MEM_SWAP="${ANDROID_BUILD_SWAP_MAX:-2G}"
CPU_QUOTA="${ANDROID_BUILD_CPU_QUOTA:-300%}"

say() { printf '%s\n' "$*"; }
die() { printf '%s\n' "$*" >&2; exit 1; }

[ -x "$JDK/bin/java" ] || die "JDK ausente em $JDK"
[ -d "$SDK" ] || die "Android SDK ausente em $SDK"
: "${DYARIUM_URL:?defina DYARIUM_URL (o endereco https do servidor)}"

# Host do servidor para o App Link de retorno do login (derivado da URL; nunca
# fica um dominio real no repositorio, so no build).
DYARIUM_AUTH_HOST="${DYARIUM_URL#*://}"
DYARIUM_AUTH_HOST="${DYARIUM_AUTH_HOST%%/*}"
export DYARIUM_AUTH_HOST

# Release: traz a keystore de producao (fica fora do repositorio). Nao imprime
# os valores; so exporta o ambiente que o gradle le.
if [ "$PROFILE" = "release" ] && [ -f "$HOME/.config/dyarium/android-signing.env" ]; then
  set -a
  . "$HOME/.config/dyarium/android-signing.env"
  set +a
fi

export JAVA_HOME="$JDK"
export PATH="$JDK/bin:$SDK/platform-tools:$SDK/cmdline-tools/latest/bin:$PATH"
export ANDROID_HOME="$SDK"
export ANDROID_SDK_ROOT="$SDK"
export GRADLE_USER_HOME="$GRADLE_HOME"
export JAVA_TOOL_OPTIONS="-XX:ActiveProcessorCount=2"
export NODE_OPTIONS="--max-old-space-size=512"

mkdir -p "$GRADLE_HOME"
cat > "$GRADLE_HOME/gradle.properties" <<'EOF'
org.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=512m
org.gradle.workers.max=1
org.gradle.parallel=false
org.gradle.daemon=false
org.gradle.caching=true
EOF

case "$PROFILE" in
  debug) TASK=":app:assembleDebug" ;;
  release) TASK=":app:assembleRelease" ;;
  *) die "PROFILE deve ser debug ou release" ;;
esac

DYARIUM_APP_ORIGIN="$(printf '%s' "$DYARIUM_URL" | sed -E 's#(https?://[^/]+).*#\1#')"
export VITE_APP_ORIGIN="$DYARIUM_APP_ORIGIN"

say "perfil $PROFILE, origem $DYARIUM_APP_ORIGIN"
export ROOT TASK

# O bundle web inteiro entra nos assets do APK: o app funciona offline sem
# carregar o site remoto. O web build le web/.env.production (client id do
# Google/Worker) e recebe a origem publicada para o redirect do OAuth.
( cd "$ROOT/../web" && NODE_OPTIONS="--max-old-space-size=1024" pnpm build )

# Copia web/dist para android/app/src/main/assets/public e atualiza o
# capacitor.config.json sem server.url remoto.
( cd "$ROOT" && pnpm exec cap sync android )

build() {
  cd "$ROOT/android"
  ./gradlew "$TASK" --no-daemon --max-workers=1 --build-cache
}

say "build ($TASK, 1 worker, teto $MEM_MAX + $MEM_SWAP de swap, $CPU_QUOTA)"
if systemd-run --user --scope --quiet -p MemoryMax=64M true >/dev/null 2>&1; then
  systemd-run --user --scope --quiet \
    -p MemoryMax="$MEM_MAX" \
    -p MemorySwapMax="$MEM_SWAP" \
    -p CPUQuota="$CPU_QUOTA" \
    --nice=10 \
    -- bash -c "$(declare -f build); build"
else
  say "aviso: systemd-run --user indisponivel; rodando sem cgroup." >&2
  build
fi

if [ "$PROFILE" = "debug" ]; then
  APK="$ROOT/android/app/build/outputs/apk/debug/app-debug.apk"
else
  APK="$ROOT/android/app/build/outputs/apk/release/app-release.apk"
fi
[ -f "$APK" ] || die "APK nao encontrado em $APK"
say ""
say "APK: $APK"
