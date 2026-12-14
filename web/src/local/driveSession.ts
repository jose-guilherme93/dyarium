/**
 * Sessao do Google Drive no navegador.
 *
 * O access token vive na memoria deste modulo e na sessao desta aba
 * (`sessionStorage`), nunca em localStorage, IndexedDB ou cookie: o F5 nao
 * pede login de novo e a credencial some quando a aba fecha. A permissao de
 * longa duracao fica no Worker do site, cifrada, atras de um id de sessao
 * opaco; o navegador nunca ve o refresh token. Quando o token de uma hora
 * vence, o Worker emite outro sem abrir o Google.
 *
 * O cofre e a propria pasta `Dyarium/` na raiz do Drive: o layout do
 * `vaultLayout` ja separa tudo por subpasta, entao nao existe uma pasta por
 * cofre aqui.
 */

import { DriveClient, DRIVE_SCOPE } from "./drive";
import { DriveFolder, esquecerPastasDoCliente } from "./driveFolder";
import { pulseConnect } from "../lib/pulse";
import {
  DRIVE_SCOPE_DENIED_KEY,
  googleClientId,
  requestDriveToken,
  tokenIsFresh,
  type DriveToken,
  type DriveTokenOptions,
} from "./google";
import {
  consumeAuthReturn,
  logoutAuth,
  renewAuthToken,
  startAuthLogin,
} from "./authSession";
import type { GoogleProfile } from "./account";
import {
  cachedProfile as accountCachedProfile,
  clearAccountCache,
  fetchProfile,
} from "./account";

export type DriveSessionState = "off" | "connected" | "expired";

/** Chave da sessao desta aba; o valor tem token e validade, nunca em claro em log. */
export const DRIVE_SESSION_KEY = "dyarium.drive.session";

let token: DriveToken | null = null;
let client: DriveClient | null = null;
let profile: GoogleProfile | null = null;

/** Retorno do login, resolvido uma vez no carregamento da pagina. */
let retornoDoLogin: Promise<{ erro: string } | { ok: true } | null> | null = null;

const ouvintes = new Set<() => void>();
/** Evita avisar duas vezes pela mesma expiracao (estado e cliente consultados juntos). */
let expiracaoAvisada = false;

/** Guarda a sessao na aba; sem storage, a sessao segue so na memoria. */
function gravarSessao(atual: DriveToken | null): void {
  try {
    if (!atual) {
      sessionStorage.removeItem(DRIVE_SESSION_KEY);
      return;
    }
    sessionStorage.setItem(
      DRIVE_SESSION_KEY,
      JSON.stringify({
        accessToken: atual.accessToken,
        expiresAt: atual.expiresAt,
        scope: atual.scope,
      }),
    );
  } catch {
    // Sem sessionStorage (modo privado antigo, cota): a aba continua logada
    // ate o F5, como antes.
  }
}

/** Le a sessao guardada nesta aba; vencida ou ilegivel sai do armazenamento. */
function lerSessaoGuardada(): DriveToken | null {
  let bruto: string | null;
  try {
    bruto = sessionStorage.getItem(DRIVE_SESSION_KEY);
  } catch {
    return null;
  }
  if (!bruto) return null;
  try {
    const dado = JSON.parse(bruto) as {
      accessToken?: unknown;
      expiresAt?: unknown;
      scope?: unknown;
    };
    if (
      typeof dado?.accessToken !== "string" ||
      dado.accessToken.length === 0 ||
      typeof dado.expiresAt !== "number" ||
      !Number.isFinite(dado.expiresAt)
    ) {
      gravarSessao(null);
      return null;
    }
    const sessao: DriveToken = {
      accessToken: dado.accessToken,
      expiresAt: dado.expiresAt,
      scope: typeof dado.scope === "string" ? dado.scope : undefined,
    };
    if (!tokenIsFresh(sessao)) {
      gravarSessao(null);
      return null;
    }
    return sessao;
  } catch {
    gravarSessao(null);
    return null;
  }
}

/**
 * Retoma a sessao que a aba ja tinha. Idempotente: com token vivo, nada muda.
 * Roda no carregamento do modulo e pode ser chamada de novo sem efeito.
 */
export function restoreDriveSession(): void {
  if (token) return;
  const guardado = lerSessaoGuardada();
  if (!guardado) return;
  token = guardado;
  client = new DriveClient(guardado.accessToken);
  profile = accountCachedProfile();
}

function notificar(): void {
  for (const ouvinte of [...ouvintes]) {
    try {
      ouvinte();
    } catch {
      // Um ouvinte com defeito nao pode impedir os outros de saber da mudanca.
    }
  }
}

/** O aviso sai no fim do turno: quem chamou pode estar no meio do render. */
function agendarAvisoDeExpiracao(): void {
  if (expiracaoAvisada) return;
  expiracaoAvisada = true;
  queueMicrotask(notificar);
}

/** Ha client id configurado? Sem ele a tela nem oferece o botao. */
export function driveConfigured(): boolean {
  return googleClientId().length > 0;
}

function aplicarToken(novo: DriveToken): void {
  token = novo;
  client = new DriveClient(novo.accessToken);
  gravarSessao(novo);
  expiracaoAvisada = false;
}

/**
 * O token veio com os escopos de identidade? O Google pode liberar o Drive com
 * consentimento granular sem email/profile; nesse caso a foto nao vem pelo
 * userinfo e o avatar fica nas iniciais ate um consentimento explicito.
 */
export function tokenTemIdentidade(scope: string | undefined): boolean {
  if (!scope) return false;
  const concedidos = new Set(scope.split(/[\s,]+/).filter(Boolean));
  // O Google devolve `email`/`profile` como URLs de userinfo na resposta real;
  // os nomes curtos continuam aceitos para o token que os trouxer assim.
  const tem = (nome: "email" | "profile"): boolean =>
    concedidos.has(nome) ||
    concedidos.has(`https://www.googleapis.com/auth/userinfo.${nome}`);
  return tem("email") && tem("profile");
}

/**
 * O Google permite conceder so parte dos escopos. Sem `drive.file` o login
 * nao serve para nada aqui: o cofre mora no Drive. `undefined` (resposta sem
 * `scope`) deixa o proprio Drive decidir.
 */
export function tokenTemDrive(scope: string | undefined): boolean {
  if (!scope) return true;
  const concedidos = new Set(scope.split(/[\s,]+/).filter(Boolean));
  return concedidos.has(DRIVE_SCOPE) || concedidos.has("drive.file");
}

/** Marca que o usuario desmarcou o Drive, para o proximo login pedir de novo. */
function lembrarDriveNegado(): void {
  try {
    sessionStorage.setItem(DRIVE_SCOPE_DENIED_KEY, "1");
  } catch {
    // Sem storage, o proximo login so nao forca o consentimento.
  }
}

/** Busca a identidade sem segurar o Drive; so aplica se a sessao ainda for a mesma. */
async function buscarPerfil(novo: DriveToken): Promise<void> {
  const obtido = await fetchProfile(novo.accessToken).catch(() => null);
  if (!obtido || token?.accessToken !== novo.accessToken) return;
  profile = obtido;
  notificar();
  if (obtido.email.trim()) {
    pulseConnect(obtido.email);
  }
}

/**
 * Conecta o Drive. Primeiro tenta a sessao que o Worker ja mantem (sem tela);
 * so cai no Google quando nao ha sessao. Precisa de gesto do usuario no
 * primeiro login: o Google exige.
 */
export async function connectDrive(options?: DriveTokenOptions): Promise<DriveClient> {
  let atual: DriveToken;
  if (options?.redirect) {
    if (token && tokenIsFresh(token)) {
      // Voltamos do redirect: o token ja esta na memoria, so falta abrir.
      atual = token;
    } else if (await renewDriveSession()) {
      if (!token) throw new Error("Drive nao conectado");
      atual = token;
    } else {
      // Login interativo: a aba vai para o Google e volta com o codigo. Este
      // await nao resolve — a pagina e descarregada aqui.
      await startAuthLogin();
      atual = await new Promise<DriveToken>(() => undefined);
    }
  } else {
    atual = await requestDriveToken(options);
  }
  if (!tokenTemDrive(atual.scope)) {
    // O usuario desmarcou a permissao do Drive no consentimento do Google.
    lembrarDriveNegado();
    throw new Error("drive_nao_autorizado");
  }
  aplicarToken(atual);
  profile = accountCachedProfile();
  notificar();

  // A identidade (nome, email, foto) e opcional e vem do userinfo com o mesmo
  // token. Sem ela, o avatar fica nas iniciais.
  void buscarPerfil(atual);

  return client ?? new DriveClient(atual.accessToken);
}

/**
 * Renova em silencio pelo Worker. Sem sessao guardada, devolve false e a tela
 * segue local; nunca abre o Google sozinho.
 */
export async function renewDriveSession(): Promise<boolean> {
  if (token && tokenIsFresh(token)) return true;
  let novo: DriveToken | null;
  try {
    novo = await renewAuthToken();
  } catch {
    novo = null;
  }
  if (!novo) return false;
  if (!tokenTemDrive(novo.scope)) {
    lembrarDriveNegado();
    return false;
  }
  aplicarToken(novo);
  profile = accountCachedProfile();
  notificar();
  void buscarPerfil(novo);
  return true;
}

/** Cliente usavel agora, ou null sem token/token vencido. */
export function driveClient(): DriveClient | null {
  if (!token) return null;
  if (!tokenIsFresh(token)) {
    gravarSessao(null);
    agendarAvisoDeExpiracao();
    return null;
  }
  return client;
}

/** Quando a sessao desta aba vence; null sem sessao viva. */
export function driveSessionExpiresAt(): number | null {
  return token?.expiresAt ?? null;
}

export function disconnectDrive(): void {
  const tinhaSessao = token !== null || profile !== null;
  token = null;
  client = null;
  profile = null;
  expiracaoAvisada = false;
  gravarSessao(null);
  clearAccountCache();
  // Desconectar tambem apaga a sessao do Worker; sem isto o proximo reload
  // reconectaria sozinho e o botao pareceria nao ter feito nada.
  void logoutAuth();
  if (tinhaSessao) notificar();
}

/** Revoga no Worker e esquece a sessao; o access token ja sai da memoria. */
export function revokeDriveToken(): void {
  void logoutAuth();
}

export interface SignOutOptions {
  /** Sair sem tentar gravar o pendente. */
  discard?: boolean;
  /** Grava o cofre; best-effort. */
  save?: () => Promise<boolean | void>;
  /** Ha alteracao local que ainda nao subiu. */
  hasPending?: () => boolean | Promise<boolean>;
  /** Apaga o cache local; injetavel para o teste nao tocar em OPFS/IndexedDB. */
  wipe?: () => Promise<void>;
}

export type SignOutResult = void;

/**
 * Sai da conta Google neste navegador. Nunca falha.
 */
export async function signOutAccount(options?: SignOutOptions): Promise<void> {
  const { leaveAccount } = await import("./signOut");
  await leaveAccount(options);
}

export function driveProfile(): GoogleProfile | null {
  return profile ?? accountCachedProfile();
}

export function driveSessionState(): DriveSessionState {
  if (!token) return "off";
  if (tokenIsFresh(token)) return "connected";
  gravarSessao(null);
  agendarAvisoDeExpiracao();
  return "expired";
}

export function onDriveSessionChange(cb: () => void): () => void {
  ouvintes.add(cb);
  return () => {
    ouvintes.delete(cb);
  };
}

/** Nome da pasta do cofre na raiz do Drive, unica para web e app. */
const VAULT_FOLDER = "Dyarium";
/** Codigo de recuperacao: a pasta que o contem e o cofre de verdade. */
const KEY_FILE = "key.txt";

/**
 * Id da pasta do cofre na raiz. Se mais de uma `Dyarium` existe (sobra de um
 * build antigo com `drive.file`, que nao enxergava a do outro cliente), vale a
 * que tem `key.txt`; sem nenhuma, a mais antiga. O app aplica a mesma regra em
 * `resolveVaultFolder`, entao os dois clientes sempre abrem o mesmo cofre.
 */
async function resolveVaultFolderId(client: DriveClient): Promise<string> {
  const pastas = await client.findFolders("root", VAULT_FOLDER);
  if (pastas.length === 0) return client.ensureFolder(VAULT_FOLDER);
  for (const pasta of pastas) {
    if (await client.findChild(pasta.id, KEY_FILE)) return pasta.id;
  }
  return pastas[0].id;
}

/**
 * Pasta `Dyarium` na raiz do Drive, pronta para o layout do cofre.
 * `fresh: true` descarta o cache de subpastas para o sync enxergar mudancas
 * feitas por outro aparelho.
 */
export async function driveVaultRoot(options: { fresh?: boolean } = {}): Promise<DriveFolder> {
  const atual = driveClient();
  if (!atual) throw new Error("Drive nao conectado");
  if (options.fresh) esquecerPastasDoCliente(atual);
  const id = await resolveVaultFolderId(atual);
  return new DriveFolder(atual, id, VAULT_FOLDER);
}

// F5 nesta aba: o sessionStorage ja tem a sessao, entao o app abre conectado
// sem falar com o Google. Sem sessao guardada, o estado fica "off".
restoreDriveSession();

/**
 * Le o retorno do login uma unica vez, no carregamento da pagina. A troca do
 * codigo no Worker e assincrona; quem consome espera a promessa.
 */
function lerRetornoDoLogin(): Promise<{ erro: string } | { ok: true } | null> {
  return consumeAuthReturn()
    .then((retorno) => {
      if (!retorno) return null;
      if (!tokenTemDrive(retorno.scope)) {
        lembrarDriveNegado();
        throw new Error("drive_nao_autorizado");
      }
      aplicarToken(retorno);
      profile = accountCachedProfile();
      notificar();
      void buscarPerfil(retorno);
      return { ok: true } as const;
    })
    .catch((erro: unknown) => ({
      erro: erro instanceof Error ? erro.message : String(erro),
    }));
}
retornoDoLogin = lerRetornoDoLogin();

/**
 * Uma vez: o retorno do login, ou null quando a carga foi normal. Quem chamar
 * primeiro leva; o segundo recebe null, entao so o App decide o que fazer.
 */
export async function takeDriveLoginReturn(): Promise<
  { erro: string } | { ok: true } | null
> {
  const atual = retornoDoLogin;
  retornoDoLogin = null;
  return atual ? await atual : null;
}
