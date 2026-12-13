/**
 * O caminho de inferencia do Whisper sobre um audio, compartilhado.
 *
 * Dois clientes transcrevem no proprio aparelho: a nota do cofre local (o audio
 * vem do IndexedDB) e a nota do servidor (o audio desce pela API). O que muda e
 * de onde vem o byte e onde o texto fica; o resto — escolha do perfil, download
 * do modelo, decodificacao e ciclo de vida do worker — e o mesmo, e mora aqui
 * para os dois nao divergirem.
 */

import type { Segment } from "../types";
import type { Transcription } from "../worker/engine";

import { decodeAudio, toMono16k } from "./audioDecode";
import type { BrowserPlan } from "./browserModels";
import { WHISPER_MODELS } from "./browserModels";
import { constrainedWasm } from "./deviceEnv";
export { constrainedWasm };
import { EngineClient } from "./engineClient";
import {
  allowGpuFor,
  detectHardwareOnce,
  effectiveThreads,
  readBackend,
  readThreadMode,
  resolveWorkerPlan,
} from "./workerSetup";

export type TranscribeStage = "preparing" | "decoding" | "transcribing" | "saving" | "done";

export interface TranscribeProgress {
  stage: TranscribeStage;
  /** 0..1 quando o motor souber; ausente quando nao ha fracao. */
  fraction?: number;
}

/** O motor de inferencia que a transcricao usa; so o que ela precisa. */
export interface WhisperEngine {
  configure(plan: BrowserPlan, allowGpu: boolean, threads?: number): void;
  transcribe(audio: Float32Array, language?: string): Promise<Transcription>;
  /** Baixa e carrega so o transcritor; opcional para motores de teste. */
  prepareWhisper?(plan: BrowserPlan, allowGpu: boolean, threads?: number): Promise<unknown>;
  dispose?(): void;
}

export interface WhisperPlan {
  plan: BrowserPlan;
  allowGpu: boolean;
  threads: number;
}

export interface WhisperRunOptions {
  language?: string;
  /** Modelo escolhido no aparelho (id ou repo do catalogo). */
  modelId?: string;
  signal?: AbortSignal;
  onProgress?: (progress: TranscribeProgress) => void;
  /** Injetavel nos testes; por padrao cria um EngineClient. */
  engineFactory?: () => WhisperEngine;
  /** Injetavel nos testes; por padrao detectHardwareOnce + resolveWorkerPlan. */
  planFactory?: () => Promise<WhisperPlan>;
}

/** Texto do Whisper no formato que a web ja desenha, sem gravar nada. */
export interface WhisperRunResult {
  text: string;
  segments: Segment[];
  /** Whisper que produziu o texto. */
  model: string;
  language: string;
  /** Tempo real do audio decodificado, em segundos. */
  durationSeconds: number;
}

/** O modelo escolhido nas configuracoes: id do catalogo ou repo. */
function whisperById(id: string | undefined) {
  const key = (id ?? "").trim();
  if (!key) return undefined;
  return WHISPER_MODELS.find((model) => model.id === key || model.repo === key);
}

/**
 * Perfil que o botao da nota usa. O mesmo caminho do laboratorio: escolha salva
 * vence a recomendacao, e a GPU so entra quando o navegador a entrega.
 */
async function defaultPlan(modelId?: string): Promise<WhisperPlan> {
  const snapshot = await detectHardwareOnce();
  const { plan } = resolveWorkerPlan(snapshot);
  if (constrainedWasm()) {
    const tiny = whisperById("whisper-tiny");
    return {
      plan: tiny ? { ...plan, whisper: tiny } : plan,
      allowGpu: false,
      threads: 1,
    };
  }
  const chosen = whisperById(modelId);
  return {
    plan: chosen ? { ...plan, whisper: chosen } : plan,
    allowGpu: allowGpuFor(snapshot, readBackend()),
    // Sem contexto isolado o motor cai para uma thread; o numero reflete isso.
    threads: effectiveThreads(readThreadMode(), snapshot.cpu.threads),
  };
}

export function abortError(): DOMException {
  return new DOMException("aborted", "AbortError");
}

/** Cancela entre etapas: a transcricao nao segue para o proximo passo. */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

/**
 * Roda o Whisper no audio e devolve o texto. Nao grava nada: quem chama decide
 * onde o resultado fica (o cofre local ou a nota no servidor) e avisa "saving"
 * e "done" no momento certo.
 */
export async function runWhisperOnBlob(
  blob: Blob,
  options: WhisperRunOptions = {},
): Promise<WhisperRunResult> {
  const { language = "portuguese", signal, onProgress } = options;

  onProgress?.({ stage: "preparing" });
  const resolvePlan = options.planFactory ?? (() => defaultPlan(options.modelId));
  const { plan, allowGpu, threads } = await resolvePlan();
  throwIfAborted(signal);

  // Criar o cliente aqui e o unico caminho que ele tem: se fomos nos, o worker
  // e encerrado no fim para nao guardar o Whisper carregado na aba.
  const ownEngine = options.engineFactory === undefined;
  const engine = (options.engineFactory ?? (() => new EngineClient()))();
  try {
    // Sem `warm`: so o Whisper precisa entrar, o GGUF da analise nao.
    engine.configure(plan, allowGpu, threads);
    throwIfAborted(signal);

    onProgress?.({ stage: "decoding" });
    const decoded = await decodeAudio(await blob.arrayBuffer());
    const pcm = await toMono16k(decoded);
    throwIfAborted(signal);

    onProgress?.({ stage: "transcribing" });
    const transcription = await engine.transcribe(pcm, language);
    throwIfAborted(signal);

    const segments: Segment[] = transcription.segments.map((segment, idx) => ({
      idx,
      start_ms: segment.start_ms,
      end_ms: segment.end_ms,
      text: segment.text,
    }));

    return {
      text: transcription.text,
      segments,
      model: plan.whisper.id,
      language,
      // O tempo real vem do audio decodificado, nao da estimativa do modelo.
      durationSeconds: Math.round(decoded.duration),
    };
  } finally {
    if (ownEngine) engine.dispose?.();
  }
}
