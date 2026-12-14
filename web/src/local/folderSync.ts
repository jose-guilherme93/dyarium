/**
 * Backup automatico do cofre na pasta escolhida.
 *
 * O plano do layout so escreve o que mudou, entao sincronizar de novo e barato
 * quando nada mudou. Ainda assim a chamada e adiada alguns segundos: cada
 * refresh da tela marca o cofre como sujo e o trabalho espera o primeiro
 * silencio, alem do fechamento/esconder da aba. O prazo curto existe porque a
 * nota nao pode depender do reload para chegar ao Drive. Sem pasta escolhida
 * (ou sem permissao), nada acontece.
 */

import { rememberFolder } from "./folder";
import { vaultIsOpen } from "./vaultOpened";
import {
  planVaultLayout,
  readVaultManifest,
  writeVaultLayout,
  type VaultFolderLike,
} from "./vaultLayout";

const LAST_KEY = "dyarium.vault.lastSync";
/** Primeiro silencio depois da edicao; a nota chega ao Drive em segundos. */
const SILENCE_MS = 15 * 1000;
const MAX_WAIT_MS = 15 * 60 * 1000;

export interface SyncResult {
  written: number;
  deleted: number;
  unchanged: number;
  at: string;
}

/** Estado observavel do envio do cofre, para a barra da nota falar a verdade. */
export type VaultTargetKind = "drive" | "folder" | "none";

export interface VaultSyncState {
  /** Ha alteracao local que ainda nao foi para o destino. */
  dirty: boolean;
  /** Uma gravacao esta em curso agora. */
  running: boolean;
  /** Ultima falha; vazio quando a ultima tentativa deu certo. */
  error: string;
  /** Ultima gravacao concluida com mudanca, se houver. */
  last: SyncResult | null;
  /** Para onde o cofre esta indo agora. */
  target: VaultTargetKind;
}

let timer: number | null = null;
/** Ha escrita desde o ultimo backup bem-sucedido. */
let dirty = false;
/** Snapshot (key.txt/backup.enc/state.enc) ficou pendente de regravar. */
let snapshotDirty = false;
let primeiraSujeira = 0;
let emAndamento: Promise<SyncResult | null> | null = null;
let ultimo: SyncResult | null = lerUltimoGuardado();
/** Ultima falha do envio; a barra da nota mostra "nao enviado". */
let erro = "";
/**
 * Gancho que re-sela os snapshots apos uma escrita do layout.
 */
let vaultWriteHook: ((folder: VaultFolderLike) => Promise<void>) | null = null;
/**
 * De onde vem a pasta quando ninguem passa uma: o File System Access (pasta
 * lembrada) ou um provedor de nuvem, como a sessao do Drive. O provedor pode
 * devolver null quando nao ha sessao; nesse caso o sync so termina.
 */
let targetProvider: (() => Promise<VaultFolderLike | null>) | null = null;
/** Natureza do alvo padrao; o sync so apaga o Drive depois de restaurar. */
let targetKind: VaultTargetKind = "none";

const syncOuvintes = new Set<() => void>();
const dirtyOuvintes = new Set<() => void>();
let syncEstado: VaultSyncState = instantaneo();

/** Avisa quando ha alteracao local para o servico de sincronizacao. */
export function subscribeVaultDirty(ouvinte: () => void): () => void {
  dirtyOuvintes.add(ouvinte);
  return () => {
    dirtyOuvintes.delete(ouvinte);
  };
}

function notificarSujeira(): void {
  for (const ouvinte of [...dirtyOuvintes]) {
    try {
      ouvinte();
    } catch {
      // Um ouvinte quebrado nao pode impedir os outros.
    }
  }
}

function estaOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

let esperandoOnline = false;
function agendarAoVoltarOnline(): void {
  if (esperandoOnline || typeof window === "undefined") return;
  esperandoOnline = true;
  window.addEventListener(
    "online",
    () => {
      esperandoOnline = false;
      if (dirty) void runVaultSync().catch(() => undefined);
    },
    { once: true },
  );
}

function agendarSync(ms: number): void {
  if (timer !== null) return;
  timer = window.setTimeout(() => {
    timer = null;
    void runVaultSync().catch(() => undefined);
  }, ms);
}

function instantaneo(): VaultSyncState {
  return { dirty, running: emAndamento !== null, error: erro, last: ultimo, target: targetKind };
}

function publicarSync(): void {
  syncEstado = instantaneo();
  for (const ouvinte of [...syncOuvintes]) {
    try {
      ouvinte();
    } catch {
      // Um ouvinte quebrado nao pode impedir os outros de ver o estado.
    }
  }
}

/** Estado atual do envio; estavel entre mudancas, para o `useSyncExternalStore`. */
export function vaultSyncState(): VaultSyncState {
  return syncEstado;
}

export function subscribeVaultSync(ouvinte: () => void): () => void {
  syncOuvintes.add(ouvinte);
  return () => {
    syncOuvintes.delete(ouvinte);
  };
}

/** Troca a origem do alvo padrao; `null` volta para a pasta lembrada. */
export function setVaultTarget(
  provider: (() => Promise<VaultFolderLike | null>) | null,
): void {
  targetProvider = provider;
  // Trocar de alvo nao deve carregar sujeira de uma sessao anterior.
  dirty = false;
  snapshotDirty = false;
  primeiraSujeira = 0;
  erro = "";
  limparTimer();
  publicarSync();
}

/** Diz se o alvo e o Drive, uma pasta ou nenhum; a barra da nota usa isto. */
export function setVaultTargetKind(kind: VaultTargetKind): void {
  if (targetKind === kind) return;
  targetKind = kind;
  publicarSync();
}

export function vaultTargetKind(): VaultTargetKind {
  return targetKind;
}

/** Registra o gancho que re-sela os snapshots apos uma escrita do layout. */
export function setVaultWriteHook(
  hook: ((folder: VaultFolderLike) => Promise<void>) | null,
): void {
  vaultWriteHook = hook;
  dirty = false;
  snapshotDirty = false;
  primeiraSujeira = 0;
  erro = "";
  limparTimer();
  publicarSync();
}

function agora(): string {
  return new Date().toISOString();
}

/** Le o ultimo resumo gravado; usado no modulo e no `lastSyncSummary`. */
function lerUltimoGuardado(): SyncResult | null {
  try {
    const bruto = localStorage.getItem(LAST_KEY);
    if (!bruto) return null;
    const guardado = JSON.parse(bruto) as SyncResult;
    return typeof guardado?.at === "string" ? guardado : null;
  } catch {
    return null;
  }
}

/** Mensagem para a tela; nao inclui segredo nem caminho do sistema. */
export function lastSyncSummary(): SyncResult | null {
  return ultimo ?? lerUltimoGuardado();
}

function limparTimer(): void {
  if (timer !== null) {
    window.clearTimeout(timer);
    timer = null;
  }
}

/**
 * Uma escrita aconteceu. Se ja houver um backup marcado, mantem o prazo que ja
 * existe; senao, agenda para daqui a cinco segundos.
 */
export function markVaultDirty(): void {
  if (typeof window === "undefined") return;
  const jaEstava = dirty;
  dirty = true;
  erro = "";
  if (!jaEstava) primeiraSujeira = Date.now();
  publicarSync();
  notificarSujeira();
  if (estaOffline()) {
    agendarAoVoltarOnline();
    return;
  }
  // Mudanca esperando ha muito tempo nao pode ficar para tras por causa de
  // refresh continuo: nesse caso grava agora.
  if (Date.now() - primeiraSujeira >= MAX_WAIT_MS) {
    limparTimer();
    void runVaultSync().catch(() => undefined);
    return;
  }
  agendarSync(SILENCE_MS);
}

/** Ha escrita local esperando o proximo backup. */
export function isVaultDirty(): boolean {
  return dirty;
}

/**
 * Forca a gravacao agora, sem esperar o prazo curto.
 *
 * Reaproveita a mesma fila do `runVaultSync` (uma escrita por vez) e cancela o
 * timer pendente: quem acabou de importar um cofre nao fica esperando.
 */
export async function flushVaultSync(): Promise<SyncResult | null> {
  limparTimer();
  return runVaultSync();
}

/** Grava o cofre agora, se houver pasta lembrada e algo pendente. */
export function runVaultSync(folder?: VaultFolderLike | null): Promise<SyncResult | null> {
  if (emAndamento) return emAndamento;

  // Sem rede, o Drive nao pode ser tocado: mantem a sujeira e espera o evento
  // online, sem martelar a API nem apagar o pendente.
  if (!folder && targetKind === "drive" && estaOffline()) {
    agendarAoVoltarOnline();
    return Promise.resolve(null);
  }

  // A fila e reservada antes de qualquer `await`: dois chamadores no mesmo
  // tique (um flush e um timer, por exemplo) veem a mesma escrita.
  const execucao = (async (): Promise<SyncResult | null> => {
    let alvo: VaultFolderLike | null;
    if (folder) {
      alvo = folder;
    } else if (targetProvider) {
      try {
        alvo = await targetProvider();
      } catch {
        // Sem sessao (ou sessao vencida) nao ha o que gravar nem por que reagendar.
        return null;
      }
    } else {
      alvo = await rememberFolder();
    }
    if (!alvo) {
      // Sem destino (nem pasta lembrada, nem sessao do Drive) nao ha o que
      // gravar. Limpar a sujeira evita que a proxima abertura do app agende
      // uma escrita que nunca teria para onde ir.
      dirty = false;
      snapshotDirty = false;
      primeiraSujeira = 0;
      limparTimer();
      publicarSync();
      return null;
    }

    // Drive ainda nao restaurado nesta pagina: nao semear o banco local por
    // cima do cofre nem apagar arquivos que so existem na nuvem. O `openDriveVault`
    // liga o sinal; uma pasta lembrada nao depende disto.
    if (!folder && targetKind === "drive" && !vaultIsOpen()) {
      return null;
    }

    try {
      const previous = await readVaultManifest(alvo);
      const plan = await planVaultLayout(previous, { protectEmpty: !vaultIsOpen() });
      const temMudancaLayout = plan.writes.length > 0 || plan.deletes.length > 0;

      // Escrita do layout so quando ha mudanca: um sync sem mudanca nao toca
      // em arquivo nenhum.
      if (temMudancaLayout) {
        await writeVaultLayout(alvo, plan);
      }

      // Sem mudanca de layout e sem snapshot pendente: nada a fazer alem de
      // limpar a sujeira. O gancho nao roda (nao ha o que re-selar).
      if (!temMudancaLayout && !snapshotDirty) {
        dirty = false;
        snapshotDirty = false;
        erro = "";
        limparTimer();
        publicarSync();
        return { written: 0, deleted: 0, unchanged: plan.unchanged, at: agora() };
      }

      // Re-sela os snapshots quando houve mudanca de layout ou quando um
      // snapshot anterior falhou. Roda dentro da fila (emAndamento), sem
      // sobreposicao.
      if (vaultWriteHook && (temMudancaLayout || snapshotDirty)) {
        try {
          await vaultWriteHook(alvo);
        } catch (error) {
          // Snapshot falhou: o layout pode ter ido, mas o cofre continua sujo
          // e o snapshot fica pendente para a proxima tentativa.
          dirty = true;
          snapshotDirty = true;
          erro = "não foi possível enviar";
          publicarSync();
          agendarSync(SILENCE_MS);
          throw error;
        }
      }

      const result: SyncResult = temMudancaLayout
        ? {
            written: plan.writes.length,
            deleted: plan.deletes.length,
            unchanged: plan.unchanged,
            at: agora(),
          }
        : { written: 0, deleted: 0, unchanged: plan.unchanged, at: agora() };
      dirty = false;
      snapshotDirty = false;
      primeiraSujeira = 0;
      erro = "";
      if (temMudancaLayout) {
        ultimo = result;
        try {
          localStorage.setItem(LAST_KEY, JSON.stringify(result));
        } catch {
          // sem localStorage o resumo vive so nesta sessao
        }
      }
      limparTimer();
      publicarSync();
      return result;
    } catch (error) {
      // Falhou: o cofre continua sujo e nova tentativa entra no proximo prazo.
      dirty = true;
      erro = "não foi possível enviar";
      publicarSync();
      if (estaOffline()) agendarAoVoltarOnline();
      else agendarSync(SILENCE_MS);
      throw error;
    }
  })();

  emAndamento = execucao;
  publicarSync();
  void execucao.then(
    () => {
      emAndamento = null;
      publicarSync();
    },
    () => {
      emAndamento = null;
      publicarSync();
    },
  );
  return execucao;
}
