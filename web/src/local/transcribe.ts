/**
 * Transcricao de uma nota de audio no proprio navegador.
 *
 * A nota pode existir so no cofre local (IndexedDB): o audio e lido do anexo,
 * decodificado na thread principal e entregue ao worker de inferencia, que roda
 * o Whisper. Nenhum byte sobe para o servidor.
 *
 * A armadilha aqui e o download: ligar o worker pelo caminho normal baixa
 * Whisper e GGUF. Para transcrever basta o Whisper, entao o plano e enviado com
 * `configure` (sem `warm`) e so o transcritor entra na memoria.
 */

import { getRecording, upsertRecording } from "../../../mobile/src/core/repo";
import { visibleTranscript } from "../../../mobile/src/core/transcriptReview";
import type { TranscriptSegment } from "../../../mobile/src/core/types";

import {
  runWhisperOnBlob,
  throwIfAborted,
  type TranscribeProgress,
  type WhisperEngine,
  type WhisperPlan,
} from "../lib/whisperRun";

import type { Segment, Transcript } from "../types";

import { audioBlobOf } from "./audio";

export type LocalTranscribeProgress = TranscribeProgress;

/** O motor de inferencia que a transcricao usa; so o que ela precisa. */
export type LocalTranscribeEngine = WhisperEngine;

export type LocalTranscribePlan = WhisperPlan;

export interface LocalTranscribeOptions {
  language?: string;
  /** Modelo escolhido no aparelho (id ou repo do catalogo). */
  modelId?: string;
  signal?: AbortSignal;
  onProgress?: (progress: LocalTranscribeProgress) => void;
  /** Injetavel nos testes; por padrao cria um EngineClient. */
  engineFactory?: () => LocalTranscribeEngine;
  /** Injetavel nos testes; por padrao detectHardwareOnce + resolveWorkerPlan. */
  planFactory?: () => Promise<LocalTranscribePlan>;
}

/** Trecho no formato do cofre (`transcriptSegments` do nucleo). */
function toStoredSegment(segment: Segment): TranscriptSegment {
  return {
    start_ms: segment.start_ms,
    end_ms: segment.end_ms,
    text: segment.text,
  };
}

/**
 * Transcreve o audio da nota com o Whisper do navegador e grava o resultado no
 * cofre local. Devolve o `Transcript` no formato que a web ja desenha.
 */
export async function transcribeEntryLocally(
  entryId: string,
  options: LocalTranscribeOptions = {},
): Promise<Transcript> {
  const { language = "portuguese", signal, onProgress } = options;

  const blob = await audioBlobOf(entryId);
  if (!blob) throw new Error("esta nota nao tem audio");
  throwIfAborted(signal);

  const { text, segments, model, durationSeconds } = await runWhisperOnBlob(blob, {
    language,
    modelId: options.modelId,
    signal,
    onProgress,
    engineFactory: options.engineFactory,
    planFactory: options.planFactory,
  });

  onProgress?.({ stage: "saving" });
  const recording = await getRecording(entryId);
  if (!recording) throw new Error("nota local nao encontrada");
  // O ultimo ponto de cancelamento: depois daqui o cofre ja seria alterado.
  throwIfAborted(signal);
  await upsertRecording({
    ...recording,
    transcript: text,
    transcriptSegments: segments.map(toStoredSegment),
    transcriptStatus: "ready",
    transcriptOrigin: "local",
    hasTranscript: true,
    transcriptLanguage: language,
    updatedAt: new Date().toISOString(),
  });

  onProgress?.({ stage: "done" });
  return {
    model,
    language,
    text,
    raw_text: text,
    trim_silence: false,
    duration_seconds: durationSeconds,
    segments,
  };
}

/**
 * Edita um trecho da transcricao no cofre local. A escrita do usuario vence a
 * revisao e nao pode ser revisada por cima, como no app.
 */
export async function updateTranscriptSegment(
  entryId: string,
  idx: number,
  text: string,
): Promise<void> {
  const value = text.trim();
  if (!value) return;
  const recording = await getRecording(entryId);
  if (!recording) throw new Error("nota local nao encontrada");
  const segments = [...(recording.transcriptSegments ?? [])];
  const atual = segments[idx];
  if (!atual) throw new Error("trecho nao encontrado");
  segments[idx] = { ...atual, text: value, revised: undefined, edited: true };
  await upsertRecording({
    ...recording,
    transcriptSegments: segments,
    transcript: visibleTranscript(segments),
    updatedAt: new Date().toISOString(),
  });
}

/** Transcricao ja gravada na nota, no formato que a web desenha. */
export async function transcriptOf(entryId: string): Promise<Transcript | null> {
  const recording = await getRecording(entryId);
  if (!recording || !recording.transcript) return null;
  const segments: Segment[] = (recording.transcriptSegments ?? []).map((segment, idx) => ({
    idx,
    start_ms: segment.start_ms,
    end_ms: segment.end_ms,
    text: segment.text,
    ...(segment.revised ? { revised: segment.revised } : {}),
    ...(segment.edited ? { edited: true } : {}),
  }));
  return {
    model: recording.transcriptOrigin === "local" ? "local" : "",
    language: recording.transcriptLanguage ?? "",
    text: recording.transcript,
    raw_text: recording.transcript,
    trim_silence: false,
    duration_seconds: Math.round((recording.durationMs ?? 0) / 1000),
    segments,
    ...(recording.transcriptReview ? { revised: true } : {}),
  };
}

/** Segmentos da transcricao, na ordem em que foram falados. */
export async function segmentsOf(entryId: string): Promise<Segment[]> {
  const transcript = await transcriptOf(entryId);
  return transcript?.segments ?? [];
}
