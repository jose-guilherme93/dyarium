import type { DriveSessionState } from "../local/driveSession";

export type VaultLabel =
  | "Drive"
  | "local"
  | "reconectar"
  | "sincronizando"
  | "falhou"
  | "conectando";

export type VaultSyncState = "ok" | "warn" | "busy" | "local";

export interface VaultStatusInput {
  /** Ha client id do Google no build. */
  configured: boolean;
  /** Este navegador ja abriu um cofre no Drive. */
  marked: boolean;
  /** O usuario escolheu "so neste navegador". */
  offline: boolean;
  /** O Google negou o escopo do Drive no ultimo login. */
  scopeDenied: boolean;
  session: DriveSessionState;
  /** Renovacao silenciosa em curso (Worker ou retorno do redirect). */
  renewing: boolean;
  /** Trabalho de sync em andamento. */
  running: boolean;
  /** Ultima falha de sync, se houver. */
  error: string;
}

export interface VaultStatus {
  label: VaultLabel;
  state: VaultSyncState;
  /** O icone de nuvem deve pedir atencao. */
  needsYou: boolean;
}

/**
 * Estado do cofre no rodape.
 *
 * "reconectar" e a ultima palavra, nao a primeira: enquanto a sessao esta sendo
 * renovada pelo Worker o rotulo e "conectando" e o aviso fica desligado. Antes,
 * abrir uma aba nova piscava (e as vezes ficava) "reconectar" mesmo com a
 * conta valida, porque o estado olhava so o token em memoria.
 */
export function vaultStatus(input: VaultStatusInput): VaultStatus {
  if (input.offline || !input.configured) {
    return { label: "local", state: "local", needsYou: false };
  }
  if (input.running) {
    return { label: "sincronizando", state: "busy", needsYou: false };
  }
  if (input.error) {
    return { label: "falhou", state: "warn", needsYou: true };
  }
  if (input.session === "connected") {
    return { label: "Drive", state: "ok", needsYou: false };
  }
  if (input.renewing) {
    return { label: "conectando", state: "busy", needsYou: false };
  }
  if (input.scopeDenied || input.marked) {
    return { label: "reconectar", state: "warn", needsYou: true };
  }
  return { label: "local", state: "local", needsYou: false };
}
