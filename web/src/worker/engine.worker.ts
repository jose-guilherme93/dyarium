/// <reference lib="webworker" />
/**
 * Worker de inferencia do dashboard.
 *
 * A decodificacao do audio fica na thread principal (o AudioContext nao existe
 * aqui); este worker recebe o PCM 16 kHz pronto. Whisper e llama.cpp rodam aqui
 * para a interface continuar respondendo enquanto a nota e processada.
 */

import type { BrowserPlan } from "../lib/browserModels";
import type { EntityMemoryEntry } from "../../../mobile/src/core/entities";
import type { AnalysisProgress, WorkerNote } from "./analysis";
import { analyzeNoteInBrowser } from "./analysis";
import { BrowserEngine, type EngineProgress, type Transcription } from "./engine";

interface LoadRequest {
  id: number;
  type: "load";
  plan: BrowserPlan;
  allowGpu: boolean;
  contextSize?: number;
  /** Nucleos para o llama.cpp; 0 usa todos os que o navegador informa. */
  threads?: number;
}

interface PrepareRequest {
  id: number;
  type: "prepare";
  plan: BrowserPlan;
  allowGpu: boolean;
  contextSize?: number;
  threads?: number;
}

interface PrepareWhisperRequest {
  id: number;
  type: "prepare-whisper";
  plan: BrowserPlan;
  allowGpu: boolean;
  threads?: number;
}

/** Guarda o plano sem baixar modelo; o motor certo carrega no uso. */
interface ConfigureRequest {
  id: number;
  type: "configure";
  plan: BrowserPlan;
  allowGpu: boolean;
  contextSize?: number;
  threads?: number;
}

interface TranscribeRequest {
  id: number;
  type: "transcribe";
  audio: Float32Array;
  language?: string;
}

interface AnalyzeRequest {
  id: number;
  type: "analyze";
  note: WorkerNote;
  modelId: string;
  /** Dicionario do diario (nome real, rotulo, apelidos, rejeicoes). */
  memory?: EntityMemoryEntry[];
}

interface StopRequest {
  id: number;
  type: "stop";
}

interface DisposeRequest {
  id: number;
  type: "dispose";
}

type WorkerRequest =
  | LoadRequest
  | PrepareRequest
  | PrepareWhisperRequest
  | ConfigureRequest
  | TranscribeRequest
  | AnalyzeRequest
  | StopRequest
  | DisposeRequest;

type WorkerResponse =
  | { id: number; type: "engine-progress"; progress: EngineProgress }
  | { id: number; type: "analysis-progress"; progress: AnalysisProgress }
  | { id: number; type: "result"; result: unknown }
  | { id: number; type: "error"; message: string };

const scope = self as DedicatedWorkerGlobalScope;

let engine: BrowserEngine | null = null;
let stopped = false;

function post(message: WorkerResponse): void {
  scope.postMessage(message);
}

function ensureEngine(): BrowserEngine {
  if (!engine) {
    engine = new BrowserEngine((progress) => {
      post({ id: 0, type: "engine-progress", progress });
    });
  }
  return engine;
}

async function handle(request: WorkerRequest): Promise<void> {
  if (request.type === "stop") {
    stopped = true;
    return;
  }
  if (request.type === "dispose") {
    await engine?.dispose();
    engine = null;
    post({ id: request.id, type: "result", result: null });
    return;
  }
  const browser = ensureEngine();
  switch (request.type) {
    case "configure": {
      // So guarda o plano: nenhum download aqui. A transcricao carrega o
      // Whisper e a analise carrega o GGUF quando forem usados.
      browser.configure(request.plan, request.allowGpu, request.threads, request.contextSize);
      post({ id: request.id, type: "result", result: null });
      return;
    }
    case "load":
    case "prepare": {
      // Ativar o modo local ja baixa os dois modelos, um de cada vez. A nota
      // nao paga o primeiro download depois que o interruptor liga.
      browser.configure(request.plan, request.allowGpu, request.threads, request.contextSize);
      await browser.warm();
      post({ id: request.id, type: "result", result: { ready: true } });
      return;
    }
    case "prepare-whisper": {
      // So o transcritor: e o que "baixar modelo" precisa, sem pagar o GGUF da
      // analise nem exigir uma instancia no servidor.
      browser.configure(request.plan, request.allowGpu, request.threads);
      await browser.ensureTranscriber();
      post({ id: request.id, type: "result", result: { ready: true } });
      return;
    }
    case "transcribe": {
      await browser.ensureTranscriber();
      const transcription: Transcription = await browser.transcribe(
        request.audio,
        request.language ?? "portuguese",
      );
      post({ id: request.id, type: "result", result: transcription });
      return;
    }
    case "analyze": {
      stopped = false;
      await browser.ensureLlm();
      const result = await analyzeNoteInBrowser(
        request.note,
        request.modelId,
        (input) => browser.generate(input),
        {
          shouldStop: () => stopped,
          onProgress: (progress) => post({ id: request.id, type: "analysis-progress", progress }),
          memory: request.memory,
        },
      );
      post({ id: request.id, type: "result", result });
      return;
    }
    default:
      post({ id: (request as { id: number }).id, type: "error", message: "pedido desconhecido" });
  }
}

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  void handle(request).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "falha no processamento local";
    post({ id: request.id, type: "error", message });
  });
};
