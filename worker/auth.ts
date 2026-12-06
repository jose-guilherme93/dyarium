/**
 * Login do Google pelo mini backend do site.
 *
 * O navegador faz o fluxo de codigo com PKCE (Google Identity Services exige
 * gesto e o fluxo implicito esta descontinuado). O codigo e trocado aqui, com o
 * client secret, e o Worker guarda o refresh token cifrado no D1. O navegador
 * recebe so um token de acesso de uma hora e um id de sessao opaco; o id nao e
 * o token do Google e nao abre o Drive sozinho.
 *
 * Por que o id de sessao e opaco em vez de cookie: o Worker da API vive em
 * outro dominio (workers.dev) e Firefox/Safari bloqueiam cookie de terceiro.
 * O id viaja no header Authorization, no mesmo contrato de CORS que o resto da
 * API ja usa. O refresh token nunca sai daqui.
 *
 * O Worker nunca le nota, audio ou transcricao: so troca e guarda credencial.
 */

export interface AuthStatement {
  bind(...values: unknown[]): AuthStatement;
  run(): Promise<unknown>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
}

export interface AuthDatabase {
  prepare(sql: string): AuthStatement;
}

export interface AuthEnv {
  DB: AuthDatabase;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** Base64 de 32 bytes: chave do AES-GCM que cifra o refresh token. */
  TOKEN_KEY: string;
}

const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE = "https://oauth2.googleapis.com/revoke";
const GOOGLE_USERINFO = "https://openidconnect.googleapis.com/v1/userinfo";
/**
 * Escopo completo do Drive: `drive.file` e por client id, e o cofre criado por
 * um cliente fica invisivel para o outro. O produto tem uma unica pasta
 * `Dyarium`, compartilhada por web e app.
 */
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";
const SESSION_TTL_MS = 90 * 86_400_000;
const MAX_CODE = 4096;
const MAX_VERIFIER = 256;
const MAX_REDIRECT = 2048;

/** Mesmo contrato de CORS do resto da API; nao ha cookie nem credencial automatica. */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

function json(dados: unknown, status = 200): Response {
  return new Response(JSON.stringify(dados), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...CORS,
    },
  });
}

function semCorpo(status = 204): Response {
  return new Response(null, {
    status,
    headers: { "Cache-Control": "no-store", ...CORS },
  });
}

/** Erro para o navegador sem ecoar detalhe do Google. */
function erro(codigo: string, status = 400): Response {
  return json({ error: codigo }, status);
}

function texto(valor: unknown, maximo: number): string {
  return typeof valor === "string" ? valor.trim().slice(0, maximo) : "";
}

function base64url(bytes: Uint8Array): string {
  let binario = "";
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return btoa(binario).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deBase64url(valor: string): Uint8Array {
  const base64 = valor.replace(/-/g, "+").replace(/_/g, "/");
  const cheio = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binario = atob(cheio);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

function tokenAleatorio(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

async function sha256Hex(texto: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function chaveAes(segredo: string): Promise<CryptoKey> {
  const bytes = deBase64url(segredo.trim());
  if (bytes.length !== 32) throw new Error("TOKEN_KEY invalida");
  return crypto.subtle.importKey("raw", bytes as unknown as BufferSource, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

/** `iv.ciphertext`, em base64url. */
export async function cifrar(segredo: string, textoClaro: string): Promise<string> {
  const chave = await chaveAes(segredo);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const cifrado = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    chave,
    new TextEncoder().encode(textoClaro) as unknown as BufferSource,
  );
  return `${base64url(iv)}.${base64url(new Uint8Array(cifrado))}`;
}

export async function decifrar(segredo: string, envelope: string): Promise<string> {
  const [ivB64, ctB64] = envelope.split(".");
  if (!ivB64 || !ctB64) throw new Error("envelope invalido");
  const chave = await chaveAes(segredo);
  const claro = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: deBase64url(ivB64) as unknown as BufferSource },
    chave,
    deBase64url(ctB64) as unknown as BufferSource,
  );
  return new TextDecoder().decode(claro);
}

interface TokenGoogle {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
}

interface SessaoRow {
  id: string;
  refresh_enc: string;
  email: string | null;
  name: string | null;
  scope: string | null;
  created_at: number;
  last_used: number;
  expires_at: number;
}

function tokenDoCabecalho(request: Request): string {
  const cabecalho = request.headers.get("Authorization") ?? "";
  if (!cabecalho.startsWith("Bearer ")) return "";
  return cabecalho.slice("Bearer ".length).trim();
}

async function idDaSessao(sessao: string): Promise<string> {
  return sha256Hex(`dyarium-auth:${sessao}`);
}

async function acharSessao(env: AuthEnv, sessao: string): Promise<SessaoRow | null> {
  if (!sessao || sessao.length < 20) return null;
  const id = await idDaSessao(sessao);
  return env.DB.prepare("SELECT * FROM auth_session WHERE id = ?").bind(id).first<SessaoRow>();
}

/** Origem do site que pediu o login; o redirect tem que ser dela. */
function origemPermitida(request: Request, redirectUri: string): boolean {
  const origem = request.headers.get("Origin") ?? "";
  let alvo: URL;
  try {
    alvo = new URL(redirectUri);
  } catch {
    return false;
  }
  if (alvo.protocol !== "https:") return false;
  if (!origem) return false;
  try {
    return alvo.origin === new URL(origem).origin;
  } catch {
    return false;
  }
}

async function trocarCodigo(
  env: AuthEnv,
  code: string,
  verifier: string,
  redirectUri: string,
): Promise<TokenGoogle> {
  const resposta = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }).toString(),
  });
  return (await resposta.json().catch(() => ({}))) as TokenGoogle;
}

async function renovarToken(env: AuthEnv, refreshToken: string): Promise<TokenGoogle> {
  const resposta = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }).toString(),
  });
  return (await resposta.json().catch(() => ({}))) as TokenGoogle;
}

async function identidade(accessToken: string): Promise<{ email: string; name: string }> {
  try {
    const resposta = await fetch(GOOGLE_USERINFO, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resposta.ok) return { email: "", name: "" };
    const dados = (await resposta.json().catch(() => ({}))) as Record<string, unknown>;
    return {
      email: texto(dados.email, 254).toLowerCase(),
      name: texto(dados.name, 120),
    };
  } catch {
    return { email: "", name: "" };
  }
}

async function trocar(request: Request, env: AuthEnv): Promise<Response> {
  if (request.method !== "POST") return erro("metodo_invalido", 405);
  let corpo: Record<string, unknown>;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return erro("json_invalido");
  }
  const code = texto(corpo.code, MAX_CODE);
  const verifier = texto(corpo.code_verifier, MAX_VERIFIER);
  const redirectUri = texto(corpo.redirect_uri, MAX_REDIRECT);
  if (!code || !verifier || !redirectUri) return erro("pedido_incompleto");
  if (!origemPermitida(request, redirectUri)) return erro("origem_invalida", 403);

  let tokens: TokenGoogle;
  try {
    tokens = await trocarCodigo(env, code, verifier, redirectUri);
  } catch {
    return erro("google_indisponivel", 502);
  }
  if (!tokens.access_token) {
    // `invalid_grant` e o caso comum: codigo ja usado ou expirado.
    return erro("codigo_invalido");
  }
  if (!tokens.scope || !tokens.scope.split(/[\s,]+/).includes(DRIVE_SCOPE)) {
    return erro("drive_nao_autorizado", 403);
  }
  if (!tokens.refresh_token) {
    // Sem refresh token nao ha como manter a sessao; o app refaz o login com
    // prompt=consent, que e quando o Google o entrega.
    return erro("consent_necessario", 409);
  }

  const perfil = await identidade(tokens.access_token);
  const sessao = tokenAleatorio();
  const id = await idDaSessao(sessao);
  const agora = Date.now();
  await env.DB.prepare(
    `INSERT INTO auth_session (id, refresh_enc, email, name, scope, created_at, last_used, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      await cifrar(env.TOKEN_KEY, tokens.refresh_token),
      perfil.email || null,
      perfil.name || null,
      tokens.scope,
      agora,
      agora,
      agora + SESSION_TTL_MS,
    )
    .run();

  return json({
    access_token: tokens.access_token,
    expires_in: Number(tokens.expires_in) || 3600,
    scope: tokens.scope,
    email: perfil.email,
    name: perfil.name,
    session: sessao,
  });
}

async function renovar(request: Request, env: AuthEnv): Promise<Response> {
  if (request.method !== "POST") return erro("metodo_invalido", 405);
  const sessao = tokenDoCabecalho(request);
  const linha = await acharSessao(env, sessao);
  if (!linha) return erro("sessao_vencida", 401);
  const agora = Date.now();
  if (linha.expires_at <= agora) {
    await env.DB.prepare("DELETE FROM auth_session WHERE id = ?").bind(linha.id).run();
    return erro("sessao_vencida", 401);
  }

  let refreshToken: string;
  try {
    refreshToken = await decifrar(env.TOKEN_KEY, linha.refresh_enc);
  } catch {
    await env.DB.prepare("DELETE FROM auth_session WHERE id = ?").bind(linha.id).run();
    return erro("sessao_vencida", 401);
  }

  let tokens: TokenGoogle;
  try {
    tokens = await renovarToken(env, refreshToken);
  } catch {
    return erro("google_indisponivel", 502);
  }
  if (!tokens.access_token) {
    // invalid_grant: o usuario revogou o acesso ou o refresh venceu. A sessao
    // nao serve mais; apagar evita tentativa em loop.
    await env.DB.prepare("DELETE FROM auth_session WHERE id = ?").bind(linha.id).run();
    return erro("sessao_vencida", 401);
  }

  const proximoRefresh = tokens.refresh_token
    ? await cifrar(env.TOKEN_KEY, tokens.refresh_token)
    : linha.refresh_enc;
  await env.DB.prepare(
    "UPDATE auth_session SET refresh_enc = ?, last_used = ?, expires_at = ? WHERE id = ?",
  )
    .bind(proximoRefresh, agora, agora + SESSION_TTL_MS, linha.id)
    .run();

  return json({
    access_token: tokens.access_token,
    expires_in: Number(tokens.expires_in) || 3600,
    scope: tokens.scope ?? linha.scope ?? "",
    email: linha.email ?? "",
    name: linha.name ?? "",
    session: sessao,
  });
}

async function sair(request: Request, env: AuthEnv): Promise<Response> {
  if (request.method !== "POST") return erro("metodo_invalido", 405);
  const sessao = tokenDoCabecalho(request);
  const linha = await acharSessao(env, sessao);
  if (linha) {
    try {
      const refreshToken = await decifrar(env.TOKEN_KEY, linha.refresh_enc);
      await fetch(GOOGLE_REVOKE, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: refreshToken }).toString(),
      });
    } catch {
      // Revogar e melhor esforco; a linha sai de qualquer forma.
    }
    await env.DB.prepare("DELETE FROM auth_session WHERE id = ?").bind(linha.id).run();
  }
  return semCorpo();
}

async function perfil(request: Request, env: AuthEnv): Promise<Response> {
  if (request.method !== "GET") return erro("metodo_invalido", 405);
  const linha = await acharSessao(env, tokenDoCabecalho(request));
  if (!linha || linha.expires_at <= Date.now()) return erro("sessao_vencida", 401);
  return json({ email: linha.email ?? "", name: linha.name ?? "", expires_at: linha.expires_at });
}

/** Roteia /auth/*; devolve null quando o caminho nao e de login. */
export function handleAuth(request: Request, env: AuthEnv): Promise<Response> | null {
  const caminho = new URL(request.url).pathname;
  if (!caminho.startsWith("/auth/")) return null;
  if (request.method === "OPTIONS") return Promise.resolve(semCorpo());
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.TOKEN_KEY) {
    return Promise.resolve(erro("login_nao_configurado", 503));
  }
  if (caminho === "/auth/exchange") return trocar(request, env);
  if (caminho === "/auth/token") return renovar(request, env);
  if (caminho === "/auth/logout") return sair(request, env);
  if (caminho === "/auth/me") return perfil(request, env);
  return Promise.resolve(erro("nao_encontrado", 404));
}
