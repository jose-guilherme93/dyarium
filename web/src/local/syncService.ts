/**
 * Sincronizacao em segundo plano do cofre.
 *
 * Roda no navegador e no WebView do APK: empurra o que mudou e puxa o que
 * mudou no Drive quando ha internet, em uma fila unica, sem competir com a
 * interface. Sem rede, espera o evento `online` em vez de insistir; em erro
 * reagenda com backoff. A assinatura do Drive (modifiedTime + tamanho dos
 * retratos) evita baixar e reaplicar o cofre inteiro quando nada mudou.
 */

import { authSessionId } from "./authSession";
import { driveMarked, rememberDriveVault } from "./driveMark";
import { driveSessionState, driveVaultRoot, renewDriveSession } from "./driveSession";
import {
  isVaultDirty,
  runVaultSync,
  subscribeVaultDirty,
} from "./folderSync";
import { openDriveVault, syncVaultToDrive } from "./vaultCloud";
import type { VaultFolderLike } from "./vaultLayout";

export interface BackgroundSyncOptions {
  /** Chamado quando um retrato remoto foi aplicado no banco local. */
  onApplied?: () => void;
}

export interface BackgroundSyncState {
  running: boolean;
  pending: boolean;
  lastAt: number | null;
  lastError: string;
  lastKind: "push" | "pull" | null;
}

const SIGNATURE_KEY = "dyarium.drive.signature";
const PERIODIC_MS = 5 * 60 * 1000;
const LOCAL_DEBOUNCE_MS = 2000;
const QUICK_DEBOUNCE_MS = 500;
const RETRY_BASE_MS = 15 * 1000;
const RETRY_MAX_MS = 5 * 60 * 1000;

let started = false;
let generation = 0;
let currentOptions: BackgroundSyncOptions = {};
let running: Promise<void> | null = null;
let pending = false;
let lastAt: number | null = null;
let lastError = "";
let lastKind: "push" | "pull" | null = null;
let retryIndex = 0;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let idleHandle: number | null = null;
let periodicTimer: ReturnType<typeof setInterval> | null = null;
let cleanups: Array<() => void> = [];

function estado(): BackgroundSyncState {
  return { running: running !== null, pending, lastAt, lastError, lastKind };
}

export function backgroundSyncState(): BackgroundSyncState {
  return estado();
}

function online(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

function modoOffline(): boolean {
  try {
    return localStorage.getItem("dyarium.mode") === "offline";
  } catch {
    return false;
  }
}

function limparTimerDebounce(): void {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (idleHandle !== null && typeof window !== "undefined") {
    const host = window as unknown as { cancelIdleCallback?: (id: number) => void };
    host.cancelIdleCallback?.(idleHandle);
    idleHandle = null;
  }
}

function limparRetry(): void {
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function agendar(delay: number): void {
  limparTimerDebounce();
  const myGeneration = generation;
  const disparar = () => {
    debounceTimer = null;
    idleHandle = null;
    if (!started || myGeneration !== generation) return;
    void rodarLoop();
  };
  if (
    typeof window !== "undefined" &&
    delay <= QUICK_DEBOUNCE_MS &&
    typeof (window as unknown as { requestIdleCallback?: unknown }).requestIdleCallback ===
      "function"
  ) {
    const host = window as unknown as {
      requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number;
    };
    idleHandle = host.requestIdleCallback(disparar, { timeout: 1500 });
    return;
  }
  debounceTimer = setTimeout(disparar, delay);
}

function agendarRetry(): void {
  if (!started) return;
  limparRetry();
  const delay = Math.min(RETRY_BASE_MS * 2 ** retryIndex, RETRY_MAX_MS);
  retryIndex = Math.min(retryIndex + 1, 5);
  const myGeneration = generation;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (!started || myGeneration !== generation) return;
    if (!online()) return;
    void rodarLoop();
  }, delay);
}

function lerAssinatura(): string | null {
  try {
    return localStorage.getItem(SIGNATURE_KEY);
  } catch {
    return null;
  }
}

function gravarAssinatura(assinatura: string): void {
  try {
    localStorage.setItem(SIGNATURE_KEY, assinatura);
  } catch {
    // sem storage, o proximo ciclo so compara de novo
  }
}

async function assinaturaDoDrive(root: VaultFolderLike): Promise<string | null> {
  if (typeof root.stat !== "function") return null;
  const partes: Array<[string, string, number]> = [];
  for (const nome of ["key.txt", "state.enc", "backup.enc", "manifest.json"]) {
    const meta = await root.stat(nome).catch(() => null);
    partes.push([nome, meta?.modifiedTime ?? "", meta?.size ?? 0]);
  }
  return JSON.stringify({ pasta: root.name, arquivos: partes });
}

let renovando: Promise<boolean> | null = null;

async function garantirSessao(): Promise<boolean> {
  if (driveSessionState() === "connected") return true;
  renovando ??= renewDriveSession()
    .catch(() => false)
    .finally(() => {
      renovando = null;
    });
  return renovando;
}

async function sincronizarDrive(): Promise<{ tipo: "push" | "pull" | null; aplicou: boolean }> {
  const root = await driveVaultRoot({ fresh: true });
  const assinatura = await assinaturaDoDrive(root);
  const guardada = lerAssinatura();
  const sujo = isVaultDirty();

  if (assinatura !== null && guardada !== null && guardada === assinatura) {
    if (!sujo) {
      return { tipo: null, aplicou: false };
    }
    await syncVaultToDrive(root);
    const depois = await assinaturaDoDrive(root);
    if (depois !== null) gravarAssinatura(depois);
    return { tipo: "push", aplicou: false };
  }

  const aberto = await openDriveVault(root, { attachments: "skip", sync: "background" });
  if (aberto.background) {
    await aberto.background.catch(() => undefined);
  }
  rememberDriveVault(aberto.summary);
  const depois = await assinaturaDoDrive(root);
  if (depois !== null) gravarAssinatura(depois);
  const aplicou = aberto.restored !== null;
  return { tipo: aplicou ? "pull" : sujo ? "push" : null, aplicou };
}

async function sincronizarUmaVez(): Promise<{ tipo: "push" | "pull" | null; aplicou: boolean }> {
  if (modoOffline()) {
    // Modo local do site: sem Drive, mas ainda pode haver pasta local.
    if (isVaultDirty()) {
      await runVaultSync();
      return { tipo: "push", aplicou: false };
    }
    return { tipo: null, aplicou: false };
  }

  if (driveMarked() && authSessionId()) {
    const conectado = await garantirSessao();
    if (conectado) return sincronizarDrive();
    throw new Error("sessao do Drive indisponivel");
  }

  if (isVaultDirty()) {
    await runVaultSync();
    return { tipo: "push", aplicou: false };
  }
  return { tipo: null, aplicou: false };
}

async function rodarLoop(): Promise<void> {
  if (!started || running) {
    if (started) pending = true;
    return;
  }
  if (!online()) {
    pending = true;
    return;
  }
  const myGeneration = generation;
  pending = false;
  const executar = (async () => {
    try {
      const resultado = await sincronizarUmaVez();
      if (myGeneration !== generation) return;
      lastKind = resultado.tipo;
      lastError = "";
      retryIndex = 0;
      lastAt = Date.now();
      if (resultado.aplicou) {
        try {
          currentOptions.onApplied?.();
        } catch {
          // um ouvinte quebrado nao derruba o servico
        }
      }
    } catch (erro) {
      if (myGeneration !== generation) return;
      lastError = erro instanceof Error ? erro.message : "falha ao sincronizar";
      lastAt = Date.now();
      console.warn("[sync] sincronizacao em segundo plano falhou:", lastError);
      if (online()) agendarRetry();
    }
  })();
  running = executar;
  await executar;
  if (running === executar) running = null;
  if (myGeneration !== generation || !started) return;
  if (pending) {
    pending = false;
    agendar(QUICK_DEBOUNCE_MS);
  }
}

export function requestBackgroundSync(
  reason: "local" | "resume" | "online" | "manual" = "local",
): void {
  if (!started) return;
  pending = true;
  limparRetry();
  if (!online()) return;
  const delay = reason === "local" ? LOCAL_DEBOUNCE_MS : QUICK_DEBOUNCE_MS;
  agendar(delay);
}

export function startBackgroundSync(options: BackgroundSyncOptions = {}): () => void {
  currentOptions = options;
  if (started) return () => undefined;
  started = true;
  generation += 1;
  const myGeneration = generation;
  pending = false;
  retryIndex = 0;
  lastError = "";

  const onOnline = () => requestBackgroundSync("online");
  const onVisible = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      requestBackgroundSync("resume");
    }
  };
  const onResume = () => requestBackgroundSync("resume");
  const onFocus = () => requestBackgroundSync("resume");

  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("dyarium:resume", onResume);
  window.addEventListener("dyarium:focus", onFocus);
  const pararSujeira = subscribeVaultDirty(() => requestBackgroundSync("local"));
  cleanups = [
    () => window.removeEventListener("online", onOnline),
    () => document.removeEventListener("visibilitychange", onVisible),
    () => window.removeEventListener("dyarium:resume", onResume),
    () => window.removeEventListener("dyarium:focus", onFocus),
    pararSujeira,
  ];

  periodicTimer = setInterval(() => {
    if (started && myGeneration === generation) requestBackgroundSync("online");
  }, PERIODIC_MS);

  return () => {
    if (started && generation === myGeneration) parar();
  };
}

function parar(): void {
  started = false;
  generation += 1;
  limparTimerDebounce();
  limparRetry();
  if (periodicTimer !== null) {
    clearInterval(periodicTimer);
    periodicTimer = null;
  }
  for (const limpar of cleanups) {
    try {
      limpar();
    } catch {
      // limpeza best-effort
    }
  }
  cleanups = [];
  pending = false;
  running = null;
}

export function resetBackgroundSyncForTests(): void {
  parar();
  currentOptions = {};
  lastAt = null;
  lastError = "";
  lastKind = null;
  retryIndex = 0;
  renovando = null;
}
