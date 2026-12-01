#!/bin/sh
# Smoke de producao do dyarium.
#
# Roda contra uma instancia ja no ar e falha com status != 0 quando algo que o
# deploy nao pode quebrar esta errado:
#   - /healthz responde 200 e status ok;
#   - a raiz serve o index (HTML, no-cache), nao um bundle congelado;
#   - rota de SPA (/notas) cai no index;
#   - asset ausente devolve 404 com no-store (nunca HTML 200 imutavel);
#   - /api/v1/version sem token devolve 401 (fronteira de autenticacao).
#
# Uso:
#   scripts/smoke.sh
#   BASE_URL=https://dyarium.exemplo scripts/smoke.sh
#   BASE_URL=... DIARY_TOKEN=... EXPECT_VERSION=v0.6.0 scripts/smoke.sh
#
# Nenhum segredo e necessario, mas DIARY_TOKEN adiciona a checagem autenticada
# e EXPECT_VERSION confere a versao publicada.
set -eu

BASE_URL="${BASE_URL:-http://127.0.0.1:8080}"
BASE_URL="${BASE_URL%/}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAIL=0

say() { printf '%s\n' "$*"; }
fail() { say "FAIL: $*"; FAIL=1; }

# status METHOD PATH [curl args...]
status() {
  method="$1"
  path="$2"
  shift 2
  curl -sS -o /dev/null -w '%{http_code}' -X "$method" "$@" "$BASE_URL$path" 2>/dev/null || printf '000'
}

expect_status() {
  want="$1"
  method="$2"
  path="$3"
  shift 3
  got="$(status "$method" "$path" "$@")"
  if [ "$got" = "$want" ]; then
    say "ok   $method $path -> $got"
  else
    fail "$method $path -> $got (esperado $want)"
  fi
}

# fetch PATH [curl args...]: corpo em $TMP/body, cabecalhos em $TMP/headers.
fetch() {
  path="$1"
  shift
  curl -sS -D "$TMP/headers" -o "$TMP/body" "$@" "$BASE_URL$path" 2>/dev/null || true
}

header_value() {
  want="$(printf '%s' "$1" | tr 'A-Z' 'a-z')"
  awk -v want="$want" '
    tolower($0) ~ "^" want ":" { sub(/^[^:]+:[ ]*/, ""); sub(/\r$/, ""); print; exit }
  ' "$TMP/headers"
}

body_has() {
  if grep -q -- "$1" "$TMP/body"; then
    say "ok   corpo contem $1"
  else
    fail "corpo nao contem $1"
  fi
}

header_is() {
  name="$1"
  want="$2"
  got="$(header_value "$name")"
  if [ "$got" = "$want" ]; then
    say "ok   $name: $want"
  else
    fail "$name = '$got' (esperado '$want')"
  fi
}

# health
expect_status 200 GET /healthz
fetch /healthz
body_has '"status":"ok"'

# index da raiz: HTML e sempre revalidado
expect_status 200 GET /
fetch /
body_has 'id="root"'
header_is Cache-Control no-cache

# rota de SPA cai no index
expect_status 200 GET /notas
fetch /notas
body_has 'id="root"'

# asset ausente: 404 sem cache, nunca index com immutable
expect_status 404 GET /assets/__smoke_missing__.js
fetch /assets/__smoke_missing__.js
header_is Cache-Control no-store

# fronteira de autenticacao
expect_status 401 GET /api/v1/version

if [ -n "${DIARY_TOKEN:-}" ]; then
  AUTH="Authorization: Bearer $DIARY_TOKEN"
  expect_status 200 GET /api/v1/version -H "$AUTH"
  if [ -n "${EXPECT_VERSION:-}" ]; then
    fetch /api/v1/version -H "$AUTH"
    if grep -q "\"version\":\"$EXPECT_VERSION\"" "$TMP/body"; then
      say "ok   versao publicada: $EXPECT_VERSION"
    else
      fail "versao != $EXPECT_VERSION"
    fi
  fi
else
  say "skip /api/v1/version autenticado (DIARY_TOKEN ausente)"
fi

if [ "$FAIL" -ne 0 ]; then
  say "smoke: FALHOU"
  exit 1
fi
say "smoke: ok"
