#!/usr/bin/env bash
#
# Sobe o source map do bundle de EAS Update para o Sentry.
#
# O bundle e exportado localmente (scripts/ota-update.sh) para que o arquivo
# enviado ao Sentry seja exatamente o que o aparelho baixa: o Sentry casa pela
# Debug ID gravada no bundle, e um export diferente teria outra ID.
#
# Sem SENTRY_AUTH_TOKEN o update continua valido, so a pilha chega minificada;
# o script avisa e sai com 0 para nao travar a publicacao.
#
# Uso: scripts/sentry-maps.sh [dir]   (padrao: mobile/dist)

set -euo pipefail
cd "$(dirname "$0")/../mobile"

dir="${1:-dist}"
if [ ! -f "$dir/metadata.json" ]; then
  echo "sentry-maps: $dir/metadata.json ausente; exporte o bundle antes" >&2
  exit 1
fi

token="${SENTRY_AUTH_TOKEN:-}"
if [ -z "$token" ] && [ -f .env.local ]; then
  token="$(grep -E '^SENTRY_AUTH_TOKEN=' .env.local | tail -1 | cut -d= -f2- || true)"
fi
if [ -z "$token" ]; then
  echo "sentry-maps: SENTRY_AUTH_TOKEN ausente; update publicado sem source map" >&2
  exit 0
fi

SENTRY_AUTH_TOKEN="$token" npx --yes --package=@sentry/react-native \
  sentry-expo-upload-sourcemaps "$dir"
