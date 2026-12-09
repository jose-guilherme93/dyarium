/**
 * Estado vivo da analise de uma nota, fora da tela.
 *
 * A passada continua no servico quando o usuario sai da nota; sem guardar o
 * estado num lugar que sobrevive ao unmount, ao voltar a nota parecia que nada
 * estava rodando ate a analise terminar. Aqui ficam a etapa, o progresso, o
 * documento parcial e as estatisticas por entrada; a tela assina e hidrata o
 * que ja existe.
 */

import type { ServerAnalysis } from '@/core/api';
import type { AnalysisStage } from '@/core/analysisStages';

export interface AnalysisLive {
  elapsedMs: number;
  tokens: number;
  battery: number | null;
}

export interface AnalysisLast {
  elapsedMs: number;
  tokensPerSecond: number;
  batteryDelta: number | null;
  threads: number;
}

export interface AnalysisRunState {
  entryId: string;
  busy: boolean;
  stage: AnalysisStage | null;
  progress: { read: number; total: number } | null;
  live: AnalysisLive | null;
  liveDoc: ServerAnalysis | null;
  startedAt: number | null;
  error: string | null;
  last: AnalysisLast | null;
  /** Handle da passada local; sobrevive ao unmount para o "Parar" funcionar. */
  stop: (() => void) | null;
  /** Pedido ao servidor: o app acompanha, mas quem roda e a VPS. */
  serverBusy: boolean;
  serverPending: boolean;
  serverStartedAt: number | null;
  serverInfo: string | null;
}

type Listener = (state: AnalysisRunState) => void;

const runs = new Map<string, AnalysisRunState>();
const listeners = new Map<string, Set<Listener>>();

function emptyRun(entryId: string): AnalysisRunState {
  return {
    entryId,
    busy: false,
    stage: null,
    progress: null,
    live: null,
    liveDoc: null,
    startedAt: null,
    error: null,
    last: null,
    stop: null,
    serverBusy: false,
    serverPending: false,
    serverStartedAt: null,
    serverInfo: null,
  };
}

function notify(state: AnalysisRunState): void {
  const set = listeners.get(state.entryId);
  if (!set) return;
  for (const listener of set) {
    try {
      listener(state);
    } catch {
      // Um ouvinte quebrado nao interrompe os outros.
    }
  }
}

/** Estado guardado, ou `null` quando esta entrada nunca rodou nesta sessao. */
export function getAnalysisRun(entryId: string): AnalysisRunState | null {
  if (!entryId) return null;
  return runs.get(entryId) ?? null;
}

/** Atualiza o estado e avisa a tela aberta (se houver). */
export function updateAnalysisRun(
  entryId: string,
  patch: Partial<Omit<AnalysisRunState, 'entryId'>>,
): void {
  if (!entryId) return;
  const next: AnalysisRunState = { ...(runs.get(entryId) ?? emptyRun(entryId)), ...patch, entryId };
  runs.set(entryId, next);
  notify(next);
}

/** Assina as mudancas de uma entrada. */
export function subscribeAnalysisRun(
  entryId: string,
  listener: Listener,
): () => void {
  if (!entryId) return () => undefined;
  const set = listeners.get(entryId) ?? new Set<Listener>();
  set.add(listener);
  listeners.set(entryId, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(entryId);
  };
}

/** Para os testes: nenhuma passada sobrevive entre suites. */
export function resetAnalysisRunForTests(): void {
  runs.clear();
  listeners.clear();
}
