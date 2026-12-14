/**
 * Transcricao no proprio aparelho, nos dois modos.
 *
 * O mesmo caminho roda em dois clientes: no cofre local o Whisper le o anexo do
 * IndexedDB; no servidor ele baixa o audio original e devolve o texto por
 * `PUT /entries/{id}/transcript`. Nos dois, nenhum audio sai do aparelho no
 * modo local e, no remoto, o servidor nao precisa enfileirar transcricao (o
 * upload ja vai com `local_transcribe`).
 *
 * O motor depende do runtime do ONNX em `/ort`. No build self-hosted o binario
 * Go serve esses arquivos; no site do Cloudflare o Worker do site os entrega
 * (proxy do release do runtime, com MIME correto e cache). Por isso a
 * disponibilidade nao depende mais de `VITE_ORT`: qualquer aparelho que rode o
 * site consegue baixar o runtime e o modelo e guardar os dois.
 *
 * O estado de cada nota vive num mapa minúsculo aqui, sem React: a tela assina
 * para mostrar "transcrevendo" e para aparecer o texto quando a gravacao
 * terminou depois de a nota ja estar aberta.
 */

import { api, isLocalMode } from "../api";
import { whisperLanguageName } from "../lib/whisperLanguage";
import {
  abortError,
  runWhisperOnBlob,
  throwIfAborted,
  type TranscribeProgress,
  type WhisperEngine,
  type WhisperPlan,
} from "../lib/whisperRun";
import {
  fetchAudio as fetchAudioFromServer,
  saveTranscript as saveTranscriptOnServer,
  type TranscriptPayload,
} from "../lib/workerApi";
import { recordDeviceTranscription } from "../lib/deviceTranscribeStats";
import type { Attachment, Settings, Transcript } from "../types";

export interface DeviceTranscribeOptions {
  /** Idioma pedido; por padrao o da configuracao da instancia. */
  language?: string;
  /** Modelo escolhido no aparelho; por padrao o das configuracoes. */
  modelId?: string;
  signal?: AbortSignal;
  onProgress?: (progress: TranscribeProgress) => void;
  /** Injetaveis nos testes. */
  engineFactory?: () => WhisperEngine;
  planFactory?: () => Promise<WhisperPlan>;
  fetchAudio?: (attachmentId: string, signal?: AbortSignal) => Promise<ArrayBuffer>;
  saveTranscript?: (entryId: string, payload: TranscriptPayload) => Promise<void>;
  listAttachments?: (entryId: string) => Promise<{ attachments: Attachment[] }>;
  settings?: () => Promise<Pick<Settings, "whisper_language" | "whisper_model">>;
}

export type DeviceTranscribeState =
  | { status: "idle" }
  | { status: "running"; progress: TranscribeProgress }
  | { status: "done"; text: string }
  | { status: "error"; message: string };

/**
 * O motor do aparelho so existe mesmo quando o build leva o runtime do ONNX e
 * o navegador entrega wasm e Worker. E a mesma checagem que libera o botao.
 */
export function deviceTranscriptionAvailable(): boolean {
  return typeof WebAssembly !== "undefined" && typeof Worker !== "undefined";
}

const IDLE: DeviceTranscribeState = { status: "idle" };
const states = new Map<string, DeviceTranscribeState>();
const listeners = new Set<(entryId: string, state: DeviceTranscribeState) => void>();
/** Transcricao em voo por nota: o segundo pedido recebe a mesma promessa. */
const running = new Map<string, Promise<Transcript>>();

/** Estado da nota; `idle` quando ninguem transcreveu nela nesta sessao. */
export function deviceTranscribeState(entryId: string): DeviceTranscribeState {
  return states.get(entryId) ?? IDLE;
}

/** Assina as mudancas de estado; devolve a funcao que cancela a assinatura. */
export function subscribeDeviceTranscribe(
  listener: (entryId: string, state: DeviceTranscribeState) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function publish(entryId: string, state: DeviceTranscribeState): void {
  states.set(entryId, state);
  for (const listener of listeners) listener(entryId, state);
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "falha na transcricao no aparelho";
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException ? error.name === "AbortError" : false;
}

/** O anexo que tem o som da nota: o `kind` separa do que for derivado. */
function originalAudio(attachments: Attachment[]): Attachment | undefined {
  return attachments.find(
    (item) => item.kind === "original" && item.content_type.startsWith("audio/"),
  );
}

function toTranscript(
  result: { text: string; segments: Transcript["segments"]; model: string; durationSeconds: number },
  language: string,
): Transcript {
  return {
    model: result.model,
    language,
    text: result.text,
    raw_text: result.text,
    trim_silence: false,
    duration_seconds: result.durationSeconds,
    segments: result.segments,
  };
}

async function transcribeLocal(
  entryId: string,
  options: DeviceTranscribeOptions,
  onProgress: (progress: TranscribeProgress) => void,
): Promise<Transcript> {
  // O cofre local tem o proprio caminho, que ja grava na nota; aqui so muda
  // quem chamou.
  const { transcribeEntryLocally } = await import("./transcribe");
  return transcribeEntryLocally(entryId, {
    ...(options.language ? { language: options.language } : {}),
    ...(options.modelId ? { modelId: options.modelId } : {}),
    signal: options.signal,
    onProgress,
    engineFactory: options.engineFactory,
    planFactory: options.planFactory,
  });
}

async function transcribeRemote(
  entryId: string,
  options: DeviceTranscribeOptions,
  onProgress: (progress: TranscribeProgress) => void,
): Promise<Transcript> {
  const settings = await (options.settings ?? (() => api.getSettings()))();
  const attachments = await (options.listAttachments ?? ((id: string) => api.listAttachments(id)))(
    entryId,
  );
  throwIfAborted(options.signal);

  const original = originalAudio(attachments.attachments ?? []);
  if (!original) throw new Error("esta nota nao tem audio");

  // O motor espera o nome do idioma; a nota guarda o codigo, como o worker do
  // navegador ja faz.
  const code = options.language?.trim() || (settings.whisper_language ?? "").trim();
  const engineLanguage = whisperLanguageName(code) || "portuguese";
  const storedLanguage = code || "auto";

  const bytes = await (options.fetchAudio ?? fetchAudioFromServer)(original.id, options.signal);
  throwIfAborted(options.signal);

  const result = await runWhisperOnBlob(new Blob([bytes], { type: original.content_type }), {
    language: engineLanguage,
    modelId: options.modelId?.trim() || (settings.whisper_model ?? "").trim(),
    signal: options.signal,
    onProgress,
    engineFactory: options.engineFactory,
    planFactory: options.planFactory,
  });
  throwIfAborted(options.signal);

  onProgress({ stage: "saving" });
  await (options.saveTranscript ?? saveTranscriptOnServer)(entryId, {
    attachment_id: original.id,
    language: storedLanguage,
    text: result.text,
    segments: result.segments.map((segment) => ({
      start_ms: segment.start_ms,
      end_ms: segment.end_ms,
      text: segment.text,
    })),
  });
  onProgress({ stage: "done" });

  return toTranscript(result, storedLanguage);
}

/**
 * Transcreve a nota no aparelho. No cofre local grava no IndexedDB; no modo
 * remoto baixa o audio original e devolve o texto pela API. Duas chamadas da
 * mesma nota enquanto a primeira roda recebem a mesma transcricao.
 */
export function transcribeEntryOnDevice(
  entryId: string,
  options: DeviceTranscribeOptions = {},
): Promise<Transcript> {
  // A mesma nota so tem uma passada. Quem chega depois espera a que ja roda e
  // recebe o mesmo resultado; sem isso, o segundo clique virava um erro seu,
  // que a tela disfarcava caindo no provedor.
  const emVoo = running.get(entryId);
  if (emVoo) return emVoo;
  const promise = runTranscription(entryId, options).finally(() => {
    running.delete(entryId);
  });
  running.set(entryId, promise);
  return promise;
}

async function runTranscription(
  entryId: string,
  options: DeviceTranscribeOptions,
): Promise<Transcript> {
  // O estado nasce "rodando" antes de qualquer espera, para a tela nao achar
  // que o botao nao fez nada enquanto o audio e o modelo carregam.
  const startedAt = Date.now();
  publish(entryId, { status: "running", progress: { stage: "preparing" } });
  const onProgress = (progress: TranscribeProgress) => {
    const atual = states.get(entryId);
    const repetido =
      atual?.status === "running" &&
      atual.progress.stage === progress.stage &&
      atual.progress.fraction === progress.fraction;
    if (!repetido) publish(entryId, { status: "running", progress });
    options.onProgress?.(progress);
  };

  try {
    throwIfAborted(options.signal);
    // A escolha de modelo da tela vale para o motor do aparelho, nos dois modos.
    const settings = await (options.settings ?? (() => api.getSettings()))();
    const modelId = options.modelId?.trim() || (settings.whisper_model ?? "").trim();
    const effective: DeviceTranscribeOptions = {
      ...options,
      ...(modelId ? { modelId } : {}),
    };
    const transcript = isLocalMode()
      ? await transcribeLocal(entryId, effective, onProgress)
      : await transcribeRemote(entryId, effective, onProgress);
    // So a passada que terminou conta na media do aparelho.
    recordDeviceTranscription({
      elapsedMs: Date.now() - startedAt,
      audioSeconds: transcript.duration_seconds,
    });
    publish(entryId, { status: "done", text: transcript.text });
    return transcript;
  } catch (error) {
    // Cancelar nao e falha: a nota volta ao estado de antes, sem erro na tela.
    publish(entryId, isAbort(error)
      ? IDLE
      : { status: "error", message: messageOf(error) });
    throw isAbort(error) ? abortError() : error;
  }
}

export interface DeviceTranscribeOutcome {
  outcome: "done" | "queued" | "failed";
  /** Erro do motor (ou do servidor, quando o envio de reserva falha). */
  error?: Error;
}

/**
 * Depois de salvar a gravacao: transcreve aqui e, se o motor falhar, o remoto
 * devolve a nota para a fila do servidor. No cofre local nao existe fila: a
 * falha volta para a tela mostrar o que aconteceu.
 */
export async function transcribeUploadedOnDevice(
  entryId: string,
  options: DeviceTranscribeOptions = {},
): Promise<DeviceTranscribeOutcome> {
  try {
    await transcribeEntryOnDevice(entryId, options);
    return { outcome: "done" };
  } catch (error) {
    const falha = error instanceof Error ? error : new Error(messageOf(error));
    if (isLocalMode()) return { outcome: "failed", error: falha };
    try {
      await api.retranscribe(entryId);
      return { outcome: "queued", error: falha };
    } catch (serverError) {
      return {
        outcome: "failed",
        error: serverError instanceof Error ? serverError : falha,
      };
    }
  }
}

/**
 * O caminho de reserva quando o motor do aparelho nao deu conta e existe
 * servidor: a nota volta para a fila. No cofre local nao ha reserva silenciosa;
 * quem chamou deve mostrar o erro do aparelho.
 */
export async function transcribeFallback(entryId: string): Promise<void> {
  if (isLocalMode()) {
    throw new Error("transcricao no aparelho indisponivel");
  }
  await api.retranscribe(entryId);
}
