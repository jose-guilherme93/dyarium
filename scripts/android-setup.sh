#!/usr/bin/env bash
#
# Instala a toolchain Android para o build local/incremental, sem sudo.
#
# JDK 17 (Temurin) e o Android SDK ficam no $HOME: nada de apt, nada de root.
# Uma vez so. O build em si e scripts/android-build.sh, que roda sob cgroup.
#
# Precisa de ~5 GB de download e ~20 GB livres no disco.
#
set -euo pipefail

SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
JDK="${JAVA_HOME:-$HOME/jdk-17}"
NDK_VERSION="${ANDROID_NDK_VERSION:-27.1.12297006}"
BUILD_TOOLS="${ANDROID_BUILD_TOOLS:-36.0.0}"
PLATFORM="${ANDROID_PLATFORM:-android-36}"
CMDLINE_URL="${ANDROID_CMDLINE_URL:-https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip}"
TMP="${TMPDIR:-/tmp}/android-setup"

say() { printf '%s\n' "$*"; }
die() { printf '%s\n' "$*" >&2; exit 1; }

mkdir -p "$TMP"

if [ ! -x "$JDK/bin/java" ]; then
  say "baixando JDK 17 (Temurin) em $JDK"
  curl -fsSL --retry 3 -o "$TMP/jdk.tar.gz" \
    "https://api.adoptium.net/v3/binary/latest/17/ga/linux/x64/jdk/hotspot/normal/eclipse?project=jdk"
  rm -rf "$JDK"
  mkdir -p "$JDK"
  tar -xzf "$TMP/jdk.tar.gz" -C "$JDK" --strip-components=1
  rm -f "$TMP/jdk.tar.gz"
fi
export JAVA_HOME="$JDK"
export PATH="$JAVA_HOME/bin:$PATH"
java -version 2>&1 | head -1

if [ ! -x "$SDK/cmdline-tools/latest/bin/sdkmanager" ]; then
  say "baixando Android command-line tools em $SDK"
  mkdir -p "$SDK/cmdline-tools"
  curl -fsSL --retry 3 -o "$TMP/cmdline-tools.zip" "$CMDLINE_URL"
  rm -rf "$TMP/cmdline-tools" "$SDK/cmdline-tools/latest"
  unzip -q "$TMP/cmdline-tools.zip" -d "$TMP/cmdline-tools"
  mv "$TMP/cmdline-tools/cmdline-tools" "$SDK/cmdline-tools/latest"
  rm -rf "$TMP/cmdline-tools" "$TMP/cmdline-tools.zip"
fi

SM="$SDK/cmdline-tools/latest/bin/sdkmanager"
say "instalando platform-tools, $PLATFORM, build-tools $BUILD_TOOLS, ndk $NDK_VERSION e cmake"
yes | "$SM" --sdk_root="$SDK" --licenses >/dev/null 2>&1 || true
"$SM" --sdk_root="$SDK" \
  "platform-tools" \
  "platforms;$PLATFORM" \
  "build-tools;$BUILD_TOOLS" \
  "ndk;$NDK_VERSION" \
  "cmake;3.22.1"

say ""
say "toolchain pronta em $JDK e $SDK"
df -h "$HOME" | tail -1
say "proximo: scripts/android-build.sh --prebuild"
