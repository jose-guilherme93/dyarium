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

/**
 * Teto do audio que o aparelho decodifica. O PCM de 16 kHz mono ocupa ~230 MB
 * em uma hora; o limite de 50 min e o mesmo da duracao maxima do servidor
 * (DIARY_MAX_DURATION_SECONDS), para os dois clientes recusarem a mesma nota.
 */
export const MAX_DEVICE_AUDIO_SECONDS = 3000;
/** Teto de bytes antes de decodificar: o arquivo comprimido nao pode estourar a memoria. */
export const MAX_DEVICE_AUDIO_BYTES = 256 * 1024 * 1024;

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
  const constrained = constrainedWasm();
  // A escolha do usuario vence; sem escolha, o WebView sem isolamento cai no
  // tiny, o unico que sempre aloca. Com isolamento, o perfil do hardware.
  const chosen = whisperById(modelId);
  const model = chosen ?? (constrained ? whisperById("whisper-tiny") : undefined) ?? plan.whisper;
  return {
    plan: { ...plan, whisper: model },
    allowGpu: constrained ? false : allowGpuFor(snapshot, readBackend()),
    // Sem contexto isolado o motor cai para uma thread; o numero reflete isso.
    threads: constrained ? 1 : effectiveThreads(readThreadMode(), snapshot.cpu.threads),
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

  // Recusa antes de baixar modelo: um audio acima do teto nao pode ocupar a
  // memoria do WebView so para falhar depois.
  if (blob.size > MAX_DEVICE_AUDIO_BYTES) {
    throw new Error("Áudio grande demais para transcrever no aparelho.");
  }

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
    let decoded: AudioBuffer;
    try {
      decoded = await decodeAudio(await blob.arrayBuffer());
    } catch {
      // Formato que o AudioContext nao le (ou byte corrompido). Mensagem
      // acionavel e sem detalhe do arquivo, que pode ter conteudo.
      throw new Error("Não foi possível ler este áudio no aparelho.");
    }
    throwIfAborted(signal);
    if (decoded.duration > MAX_DEVICE_AUDIO_SECONDS) {
      throw new Error("Áudio longo demais para transcrever no aparelho.");
    }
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
