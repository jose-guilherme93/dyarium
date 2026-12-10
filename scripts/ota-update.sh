#!/usr/bin/env bash
#
# Publica um EAS Update com source maps no Sentry.
#
# Uso:
#   scripts/ota-update.sh <canal> <ambiente>
#   DYARIUM_DEV=1 scripts/ota-update.sh device preview
#
# O bundle e exportado aqui, com as variaveis do ambiente do EAS injetadas, e
# publicado com `--skip-bundler`: assim o source map enviado ao Sentry e o do
# mesmo arquivo que o aparelho baixa (mesma Debug ID).

set -euo pipefail
cd "$(dirname "$0")/../mobile"

channel="${1:?canal (device, production, emulator-ota)}"
environment="${2:?ambiente (preview, production)}"

rm -rf dist
npx eas-cli env:exec "$environment" \
  "npx expo export -p android -s external --output-dir dist"
npx eas-cli update \
  --channel "$channel" \
  --platform android \
  --environment "$environment" \
  --input-dir dist \
  --skip-bundler \
  --non-interactive \
  -m "update $channel"
bash ../scripts/sentry-maps.sh dist
