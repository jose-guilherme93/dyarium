/**
 * Sessao de login do Google pelo Worker do site.
 *
 * O fluxo e authorization code + PKCE: o Google devolve um codigo de uso unico,
 * o Worker troca com o client secret e guarda o refresh token cifrado. Daqui
 * saem apenas tokens de acesso de uma hora e um id de sessao opaco, guardado em
 * `localStorage` para o login sobreviver ao fechar da aba.
 *
 * O `state` e o `code_verifier` ficam em `localStorage`, nao em `sessionStorage`:
 * o celular descarta a aba durante o Google com frequencia, e a sessao da aba
 * morre junto. O `state` tem prazo curto e uso unico; o verificador some assim
 * que o codigo e trocado.
 *
 * O id de sessao nao e o token do Google: ele so serve para o Worker emitir um
 * access token curto, e o Worker apaga/revoga a permissao no sair. O refresh
 * token nunca chega ao navegador.
 */

import { adminApiUrl } from "../lib/apiBase";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { DRIVE_SCOPE } from "./drive";
import { googleClientId, type DriveToken } from "./google";

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";export const AUTH_SESSION_KEY = "dyarium.auth.session";
export const AUTH_VERIFIER_KEY = "dyarium.auth.verifier";
export const AUTH_STATE_KEY = "dyarium.auth.state";
export const AUTH_STATE_AT_KEY = "dyarium.auth.state.at";
/** O Google nao entregou refresh token; o proximo login forca o consentimento. */
export const AUTH_CONSENT_KEY = "dyarium.auth.consent";
const STATE_TTL_MS = 15 * 60 * 1000;
const SCOPES = `openid email profile ${DRIVE_SCOPE}`;

function guardar(chave: string, valor: string): void {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    // Sem storage o login ainda funciona; so nao sobrevive ao fechar.
  }
}

function ler(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}

function apagar(chave: string): void {
  try {
    localStorage.removeItem(chave);
  } catch {
    // nada a apagar
  }
}

/** Id de sessao opaco do Worker; nao e token do Google. */
export function authSessionId(): string {
  return ler(AUTH_SESSION_KEY) ?? "";
}

export function clearAuthSession(): void {
  apagar(AUTH_SESSION_KEY);
}

function base64url(bytes: Uint8Array): string {
  let binario = "";
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return btoa(binario).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function aleatorio(bytes = 32): string {
  const valor = new Uint8Array(bytes);
  crypto.getRandomValues(valor);
  return base64url(valor);
}

async function desafio(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

function redirectUri(): string {
  // No APK o bundle roda na origem local, mas o Google devolve para a origem
  // publicada do site (App Link confere e entrega de volta ao app). O build do
  // shell injeta VITE_APP_ORIGIN com o endereco do site; no navegador comum e
  // a propria origem da pagina.
  const configurada = (import.meta.env.VITE_APP_ORIGIN as string | undefined)?.trim();
  const origem = (configurada || window.location.origin).replace(/\/+$/, "");
  return `${origem}/`;
}

/** Ha um retorno do Google nesta URL? Usado para nao sincronizar antes da troca. */
export function hasAuthReturn(): boolean {
  if (typeof window === "undefined") return false;
  const busca = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  return Boolean(
    busca.get("code") ||
      busca.get("error") ||
      hash.get("code") ||
      hash.get("error"),
  );
}

/**
 * Manda a aba para o Google. Precisa acontecer no clique: o Google exige gesto.
 * `prompt=consent` e o que garante o refresh token na primeira vez; depois o
 * Worker renova sozinho.
 */
/**
 * Abre o URL de login. No app (Capacitor) abre no navegador do sistema (Custom
 * Tab), porque o Google recusa OAuth dentro de WebView; o retorno
 * (https://<host>/?code=...) volta ao WebView por App Link (MainActivity). No
 * navegador e a navegacao normal da aba.
 */
function abrirLogin(url: string): void {
  if (Capacitor.isNativePlatform()) {
    void Browser.open({ url });
    return;
  }
  window.location.assign(url);
}

export async function startAuthLogin(nav: (url: string) => void = abrirLogin): Promise<void> {
  const clientId = googleClientId();
  if (!clientId) throw new Error("falta configurar VITE_GOOGLE_CLIENT_ID");
  const verifier = aleatorio(64);
  const state = aleatorio(24);
  const codeChallenge = await desafio(verifier);
  guardar(AUTH_VERIFIER_KEY, verifier);
  guardar(AUTH_STATE_KEY, state);
  guardar(AUTH_STATE_AT_KEY, String(Date.now()));
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES,
    access_type: "offline",
    include_granted_scopes: "true",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    // O consentimento e o que garante o refresh token; com sessao de 90 dias,
    // ele aparece raramente. `include_granted_scopes` evita pedir de novo o que
    // ja foi concedido.
    prompt: "consent",
  });
  nav(`${AUTH_ENDPOINT}?${params.toString()}`);
}

interface TrocaResposta {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  email?: string;
  name?: string;
  session?: string;
  error?: string;
}

async function postAuth(path: string, corpo: unknown, session?: string): Promise<TrocaResposta> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (session) headers.Authorization = `Bearer ${session}`;
  const resposta = await fetch(adminApiUrl(path), {
    method: "POST",
    headers,
    credentials: "omit",
    body: JSON.stringify(corpo),
  });
  const tipo = resposta.headers?.get?.("content-type") ?? "";
  if (tipo && !tipo.includes("application/json")) {
    // O site estatico sem o Worker responde HTML: melhor dizer que o login nao
    // esta configurado do que fingir que o Google falhou.
    throw new Error("login_servidor_ausente");
  }
  return (await resposta.json().catch(() => ({}))) as TrocaResposta;
}

/** Le o codigo que o Google devolveu, troca no Worker e guarda a sessao. */
export async function consumeAuthReturn(): Promise<DriveToken | null> {
  if (typeof window === "undefined") return null;
  const busca = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const code = busca.get("code") ?? hash.get("code");
  const erroGoogle = busca.get("error") ?? hash.get("error");
  if (!code && !erroGoogle) return null;

  // O codigo sai da URL antes de qualquer rede: nao fica no historico.
  window.history.replaceState(null, "", `${window.location.pathname}`);
  if (erroGoogle) {
    throw new Error(busca.get("error_description") ?? hash.get("error_description") ?? erroGoogle);
  }

  const guardado = ler(AUTH_STATE_KEY);
  const quando = Number(ler(AUTH_STATE_AT_KEY));
  const state = busca.get("state") ?? hash.get("state") ?? "";
  const verifier = ler(AUTH_VERIFIER_KEY) ?? "";
  apagar(AUTH_STATE_KEY);
  apagar(AUTH_STATE_AT_KEY);
  apagar(AUTH_VERIFIER_KEY);
  if (!guardado || state !== guardado) {
    throw new Error("o retorno do login nao confere; tente de novo");
  }
  if (!Number.isFinite(quando) || Date.now() - quando > STATE_TTL_MS) {
    throw new Error("o login expirou; tente de novo");
  }
  if (!verifier) {
    throw new Error("o login expirou; tente de novo");
  }

  let dados: TrocaResposta;
  try {
    dados = await postAuth("/auth/exchange", {
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri(),
    });
  } catch (erro) {
    if (erro instanceof Error && erro.message === "login_servidor_ausente") throw erro;
    throw new Error("o Google nao respondeu; tente de novo", { cause: erro });
  }
  if (!dados.access_token || !dados.session) {
    if (dados.error === "consent_necessario") {
      guardar(AUTH_CONSENT_KEY, "1");
      throw new Error("o Google precisa da permissao de manter a sessao; entre de novo");
    }
    if (dados.error === "drive_nao_autorizado") throw new Error("drive_nao_autorizado");
    if (dados.error === "codigo_invalido" || dados.error === "pedido_incompleto") {
      throw new Error("o login expirou; tente de novo");
    }
    throw new Error("nao foi possivel concluir o login; tente de novo");
  }
  guardar(AUTH_SESSION_KEY, dados.session);
  return montarToken(dados);
}

function montarToken(dados: TrocaResposta): DriveToken {
  return {
    accessToken: String(dados.access_token),
    expiresAt: Date.now() + (Number(dados.expires_in) || 3600) * 1000,
    scope: typeof dados.scope === "string" ? dados.scope : undefined,
  };
}

/** Token novo a partir do refresh guardado no Worker; null sem sessao. */
export async function renewAuthToken(): Promise<DriveToken | null> {
  const sessao = authSessionId();
  if (!sessao) return null;
  let dados: TrocaResposta;
  try {
    dados = await postAuth("/auth/token", {}, sessao);
  } catch {
    return null;
  }
  if (!dados.access_token) {
    if (dados.error === "sessao_vencida") clearAuthSession();
    return null;
  }
  return montarToken(dados);
}

/** Revoga no Worker e esquece a sessao deste navegador. Nunca falha. */
export async function logoutAuth(): Promise<void> {
  const sessao = authSessionId();
  clearAuthSession();
  if (!sessao) return;
  try {
    await fetch(adminApiUrl("/auth/logout"), {
      method: "POST",
      headers: { Authorization: `Bearer ${sessao}` },
      credentials: "omit",
    });
  } catch {
    // A sessao local ja saiu; o Worker apaga no prazo se a rede falhar.
  }
}
