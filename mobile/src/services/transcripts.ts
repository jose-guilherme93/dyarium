/**
 * Busca a transcricao das gravacoes ja enviadas. Enquanto o servidor ainda
 * estiver transcrevendo, `GET /entries/{id}/transcript` responde 404; nesse caso
 * mantemos pendente e tentamos de novo depois.
 */

import { ApiError, DyariumApi, type FetchLike, type ServerEntry, type SyncManifestEntry } from '@/core/api';
import { mergeServerTranscript, reviewFromServer } from '@/core/transcriptReview';
import { hasFinalTranscript, needsTranscript, type Recording } from '@/core/types';

import { notify } from './notifications';
import {
  listRecordings,
  getRecording,
  setTranscriptSyncAt,
  getTranscriptSyncAt,
  getTranscriptSyncAtEnv,
  loadTranscriptSyncMarkers,
  setTranscriptSyncAtEnv,
  upsertRecording,
} from './db';
import { loadServerConfig } from './secure';
import { emitRecording } from './uploaderLoop';
import {
  failServerTranscription,
  finishServerTranscription,
  trackServerTranscription,
} from './remoteTranscription';

const doFetch = globalThis.fetch as unknown as FetchLike;

/** O aparelho ja tem copia da transcricao? (texto ou trechos) */
function hasLocalTranscript(recording: Recording): boolean {
  return (
    (recording.transcript ?? '').trim() !== '' ||
    (recording.transcriptSegments?.length ?? 0) > 0
  );
}

let running = false;
// Backoff por entrada quando o servidor responde 404 (ainda transcrevendo).
// Sem isso, cada ciclo de 8 s pedia /transcript de todas as notas pendentes.
const retryAt = new Map<string, number>();
const retryDelay = new Map<string, number>();
const MAX_RETRY_MS = 5 * 60_000;

/**
 * Pede ao servidor que transcreva uma entrada que ja subiu com a etapa nas
 * maos do aparelho. O audio ja esta la; so a fila precisa ser criada.
 */
export async function requestServerTranscript(entryId: string): Promise<{ status: string }> {
  const config = await loadServerConfig();
  if (!config) throw new ApiError(0, 'no_server', 'servidor nao configurado');
  const api = new DyariumApi(config, doFetch);
  return api.retranscribe(entryId);
}

export type ServerTranscriptionResult =
  | { status: 'ready' }
  | { status: 'queued' }
  | { status: 'no_entry' }
  | { status: 'no_server' }
  | { status: 'rejected'; code: number };

/**
 * Transcreve uma nota no servidor, do jeito que o usuario escolheu.
 *
 * Puxa o texto uma vez (pode ja estar pronto), pede uma fila nova quando o
 * audio subiu marcado como trabalho do aparelho e marca a nota como `pending`
 * de origem `server`. Nunca chama o motor do aparelho: se o servidor recusar,
 * a resposta diz o motivo e nada troca de lado.
 */
export async function transcribeRecordingOnServer(
  recording: Recording,
): Promise<ServerTranscriptionResult> {
  // O servidor vem antes da entrada: sem ambiente, o motivo e "sem servidor"
  // (nao "a nota ainda nao chegou", que faria o usuario esperar um envio que
  // nao vai acontecer).
  const config = await loadServerConfig();
  if (!config) return { status: 'no_server' };
  if (!recording.entryId) return { status: 'no_entry' };
  const fresh = await refreshServerTranscript(recording).catch(() => null);
  if (fresh && hasFinalTranscript(fresh)) {
    finishServerTranscription(recording.id);
    return { status: 'ready' };
  }
  try {
    await requestServerTranscript(recording.entryId);
  } catch (error) {
    if (error instanceof ApiError) {
      failServerTranscription(recording.id, 'O servidor não aceitou a transcrição');
      return { status: 'rejected', code: error.status };
    }
    return { status: 'no_server' };
  }
  const current = await getRecording(recording.id).catch(() => null);
  if (current) {
    const updated: Recording = {
      ...current,
      transcriptStatus: 'pending',
      transcriptOrigin: 'server',
      updatedAt: new Date().toISOString(),
    };
    await upsertRecording(updated).catch(() => undefined);
    emitRecording(updated);
    trackServerTranscription(updated);
  }
  return { status: 'queued' };
}

/**
 * Move para o servidor as notas com audio ja enviado e sem texto final. Uma por
 * vez; o servidor recusa entrada que nao existe e a nota continua pendente.
 */
export async function sendPendingTranscriptsToServer(): Promise<{ sent: number; failed: number }> {
  const config = await loadServerConfig();
  if (!config) return { sent: 0, failed: 0 };
  const api = new DyariumApi(config, doFetch);
  let sent = 0;
  let failed = 0;
  for (const recording of await listRecordings().catch(() => [])) {
    const entryId = recording.entryId;
    if (!entryId || !recording.filePath) continue;
    if (hasFinalTranscript(recording)) continue;
    try {
      await api.retranscribe(entryId);
      const updated: Recording = {
        ...recording,
        transcriptStatus: 'pending',
        transcriptOrigin: 'server',
        updatedAt: new Date().toISOString(),
      };
      await upsertRecording(updated);
      trackServerTranscription(updated);
      sent += 1;
    } catch {
      failed += 1;
    }
  }
  return { sent, failed };
}

export async function fetchTranscriptsOnce(): Promise<number> {
  if (running) return 0;
  running = true;
  let changed = 0;
  try {
    const config = await loadServerConfig();
    if (!config) return 0;
    const api = new DyariumApi(config, doFetch);
    const recordings = await listRecordings();
    for (const recording of recordings) {
      if (!needsTranscript(recording)) continue;
      const entryId = recording.entryId as string;
      if ((retryAt.get(entryId) ?? 0) > Date.now()) continue;
      // Servidor transcrevendo ha mais tempo que o app: o centro de atividade
      // volta a mostrar a nota, mesmo depois de reabrir o aplicativo.
      if (recording.transcriptOrigin === 'server' && recording.transcriptStatus === 'pending') {
        trackServerTranscription(recording);
      }
      try {
        const transcript = await api.getTranscript(entryId);
        const segments = transcript.segments ?? [];
        const updated: Recording = {
          ...recording,
          transcript: transcript.text,
          transcriptLanguage: transcript.language,
          // A transcricao veio do servidor: o app nao pode reenvia-la como se
          // tivesse transcrito aqui. Sem esta marca, cada abertura do app
          // substituia a linha no servidor, criava uma notificacao falsa e
          // apagava a compreensao da revisao.
          transcriptOrigin: 'server',
          transcriptStatus: 'ready',
          // Marca explicita de transcricao pronta: e o que impede a fila local
          // de refazer o texto que veio do servidor.
          hasTranscript: true,
          transcriptSegments: segments,
          // Revisao feita no servidor: o aparelho reaproveita em vez de gastar
          // bateria revisando de novo. O estado da passada (fim, alcance e
          // recusados) vem junto, senao o chip ficava preso em "revisando".
          transcriptReview:
            reviewFromServer(transcript, segments) ?? recording.transcriptReview,
          updatedAt: new Date().toISOString(),
        };
        await upsertRecording(updated);
        emitRecording(updated);
        changed += 1;
        finishServerTranscription(recording.id);
        retryAt.delete(entryId);
        retryDelay.delete(entryId);
        // Aviso generico (sem conteudo sensivel).
        void notify('Transcrição pronta', 'Uma nota sua foi transcrita.');
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          // ainda transcrevendo no servidor: espera mais a cada tentativa
          const delay = Math.min((retryDelay.get(entryId) ?? 4_000) * 2, MAX_RETRY_MS);
          retryDelay.set(entryId, delay);
          retryAt.set(entryId, Date.now() + delay);
          continue;
        }
        // Sem modelo local, nao ha como retomar: mantem pendente e tenta de
        // novo no proximo ciclo. Marcar como falha aqui inventava um erro que
        // o usuario nao tinha: a nota so espera o servidor.
        // outros erros (rede, etc.): mantem pendente e tenta de novo depois
      }
    }
  } finally {
    running = false;
  }
  return changed;
}

/**
 * Traz as transcricoes que mudaram no servidor desde o ultimo pull. O sinal e
 * `transcript_at` da lista de entradas; a busca acontece uma vez por mudanca.
 * Uma nota sem transcricao local recebe a do servidor; uma nota ja pronta
 * reaproveita as revisoes pelo mesmo merge usado antes.
 */
export async function syncServerTranscripts(
  entries: ServerEntry[],
  recordings: Recording[],
): Promise<number> {
  const config = await loadServerConfig();
  if (!config) return 0;
  const api = new DyariumApi(config, doFetch);
  const byEntry = new Map<string, Recording>();
  for (const recording of recordings) {
    if (!recording.entryId || recording.deletedAt) continue;
    byEntry.set(recording.entryId, recording);
  }

  let changed = 0;
  // Uma leitura para a biblioteca inteira em vez de uma consulta por entrada.
  const marcadoresPorEntrada = await loadTranscriptSyncMarkers();
  for (const entry of entries) {
    if (!entry.id || !entry.transcript_at) continue;
    const sourceAt = entry.transcript_at;
    const last = marcadoresPorEntrada.get(entry.id) ?? null;
    if (last === sourceAt) continue;
    const recording = byEntry.get(entry.id);
    if (!recording) {
      await setTranscriptSyncAt(entry.id, sourceAt);
      continue;
    }
    // Sem marcador (backup restaurado, versao antiga) e com a transcricao ja no
    // aparelho: a copia local veio deste ambiente. Carimba em vez de baixar de
    // novo — sincronizar e trocar o que falta, nao rebaixar o que ja se tem.
    // Quando o servidor mudar a transcricao, `transcript_at` sera outro e a
    // comparacao volta a pedir a versao nova.
    if (!last && hasLocalTranscript(recording)) {
      await setTranscriptSyncAt(entry.id, sourceAt);
      continue;
    }
    try {
      if (recording.transcriptStatus === 'ready') {
        const merged = await refreshServerTranscript(recording);
        if (merged) changed += 1;
      } else if (recording.transcriptOrigin !== 'local') {
        // Nota ainda sem transcricao local: adota a do servidor com a mesma
        // marca de origem, para nao reenviar como se tivesse sido feita aqui.
        const transcript = await api.getTranscript(entry.id);
        const segments = transcript.segments ?? [];
        const updated: Recording = {
          ...recording,
          transcript: transcript.text,
          transcriptLanguage: transcript.language,
          transcriptOrigin: 'server',
          transcriptStatus: 'ready',
          hasTranscript: true,
          transcriptSegments: segments,
          transcriptReview:
            reviewFromServer(transcript, segments) ?? recording.transcriptReview,
          updatedAt: new Date().toISOString(),
        };
        await upsertRecording(updated);
        emitRecording(updated);
        changed += 1;
      }
      await setTranscriptSyncAt(entry.id, sourceAt);
    } catch {
      // Rede/5xx: o marcador fica como esta e o proximo pull tenta de novo.
    }
  }
  return changed;
}

/**
 * O mesmo pull de transcricoes, para um ambiente especifico. O marcador e por
 * `(server_id, entry_id)`: a mesma nota pode ter sido transcrita no aparelho,
 * no primario ou em outro ambiente, e cada um tem sua hora de atualizacao.
 */
export async function syncServerTranscriptsFor(
  api: DyariumApi,
  serverId: string,
  entries: SyncManifestEntry[],
  byEntry: Map<string, Recording>,
  primary = false,
): Promise<number> {
  let changed = 0;
  for (const entry of entries) {
    if (!entry.id || !entry.transcript_at) continue;
    const sourceAt = entry.transcript_at;
    const last = primary
      ? await getTranscriptSyncAt(entry.id)
      : await getTranscriptSyncAtEnv(serverId, entry.id);
    if (last === sourceAt) continue;
    const recording = byEntry.get(entry.id);
    if (!recording) {
      if (primary) await setTranscriptSyncAt(entry.id, sourceAt);
      else await setTranscriptSyncAtEnv(serverId, entry.id, sourceAt);
      continue;
    }
    // Idem para o ambiente primario: a copia local ja e a deste ambiente.
    if (primary && !last && hasLocalTranscript(recording)) {
      await setTranscriptSyncAt(entry.id, sourceAt);
      continue;
    }
    try {
      if (recording.transcriptStatus === 'ready') {
        const merged = await refreshServerTranscriptWith(api, recording, entry.id);
        if (merged) changed += 1;
      } else if (recording.transcriptOrigin !== 'local') {
        const transcript = await api.getTranscript(entry.id);
        const segments = transcript.segments ?? [];
        const updated: Recording = {
          ...recording,
          transcript: transcript.text,
          transcriptLanguage: transcript.language,
          transcriptOrigin: 'server',
          transcriptStatus: 'ready',
          hasTranscript: true,
          transcriptSegments: segments,
          transcriptReview:
            reviewFromServer(transcript, segments) ?? recording.transcriptReview,
          updatedAt: new Date().toISOString(),
        };
        await upsertRecording(updated);
        emitRecording(updated);
        changed += 1;
      }
      if (primary) await setTranscriptSyncAt(entry.id, sourceAt);
      else await setTranscriptSyncAtEnv(serverId, entry.id, sourceAt);
    } catch {
      // Rede/5xx: o marcador fica como esta e o proximo ciclo tenta de novo.
    }
  }
  return changed;
}

/**
 * Confere no servidor se a revisao de uma nota pronta mudou desde o ultimo pull
 * (outro aparelho, o dashboard) e atualiza a copia local. Devolve a gravacao
 * nova, ou `null` quando nada mudou ou quando a copia local vence.
 *
 * Nao avisa nada: nao e uma transcricao nova, so o mesmo texto revisado de novo.
 */
export async function refreshServerTranscript(recording: Recording): Promise<Recording | null> {
  if (!recording.entryId || recording.transcriptStatus !== 'ready') return null;
  const config = await loadServerConfig();
  if (!config) return null;
  const api = new DyariumApi(config, doFetch);
  return refreshServerTranscriptWith(api, recording, recording.entryId);
}

async function refreshServerTranscriptWith(
  api: DyariumApi,
  recording: Recording,
  entryId: string,
): Promise<Recording | null> {
  const transcript = await api.getTranscript(entryId);
  const merged = mergeServerTranscript(recording, transcript);
  if (!merged) return null;
  await upsertRecording(merged);
  emitRecording(merged);
  return merged;
}
