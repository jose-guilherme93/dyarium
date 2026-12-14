/**
 * Modelo do Whisper no proprio aparelho, sem instancia no servidor.
 *
 * A tela de modelos do cofre local oferece o download aqui: baixa e carrega so
 * o transcritor (nunca o GGUF da analise) e guarda uma marca do modelo pronto.
 * Sem essa marca o botao nao teria como dizer "baixado" depois de recarregar.
 */

import type { WhisperModel } from "./browserModels";
import { WHISPER_MODELS } from "./browserModels";
import { readModelManifest, whisperScope } from "./modelManifest";
import { EngineClient } from "./engineClient";
import { readDeviceWhisperMark, markDeviceWhisperReady } from "./deviceWhisperStore";
import type { EngineProgress } from "../worker/engine";
import {
  constrainedWasm,
  type WhisperEngine,
  type WhisperPlan,
} from "./whisperRun";
import {
  allowGpuFor,
  detectHardwareOnce,
  effectiveThreads,
  readBackend,
  readThreadMode,
  resolveWorkerPlan,
} from "./workerSetup";

export interface DeviceWhisperProgress {
  stage: string;
  /** 0..1 quando o motor informa; ausente quando nao ha fracao. */
  fraction?: number;
  /** Bytes ja baixados do arquivo atual, quando o motor informa. */
  loadedBytes?: number;
  /** Tamanho do arquivo atual, quando o motor informa. */
  totalBytes?: number;
}

export interface PrepareDeviceWhisperOptions {
  /** Modelo do catalogo; sem ele, o perfil do hardware (tiny no WebView). */
  modelId?: string;
  onProgress?: (progress: DeviceWhisperProgress) => void;
  /** Injetaveis nos testes. */
  engineFactory?: () => WhisperEngine;
  planFactory?: () => Promise<WhisperPlan>;
}

function modelById(id: string | undefined): WhisperModel | undefined {
  if (!id) return undefined;
  return WHISPER_MODELS.find((model) => model.id === id || model.repo === id);
}

/**
 * Perfil que prepara o aparelho. No WebView sem isolamento, o modelo maior nao
 * aloca; o tiny e o unico que carrega e por isso vence a escolha.
 */
export async function deviceWhisperPlan(modelId?: string): Promise<WhisperPlan> {
  const snapshot = await detectHardwareOnce();
  const { plan } = resolveWorkerPlan(snapshot);
  const constrained = constrainedWasm();
  // A escolha do usuario vence mesmo sem isolamento: o modelo pode ate falhar
  // ao alocar no WebView, mas oferecer so o tiny e pior para quem tem PC ou
  // um aparelho com memoria. Sem escolha, o WebView cai no tiny.
  const model =
    modelById(modelId) ??
    (constrained ? modelById("whisper-tiny") : undefined) ??
    plan.whisper;
  return {
    plan: { ...plan, whisper: model },
    allowGpu: constrained ? false : allowGpuFor(snapshot, readBackend()),
    threads: constrained ? 1 : effectiveThreads(readThreadMode(), snapshot.cpu.threads),
  };
}

/** O modelo ja foi baixado neste aparelho e continua no cache do navegador. */
export function deviceWhisperReady(modelId?: string): boolean {
  const mark = readDeviceWhisperMark();
  if (!mark) return false;
  if (!modelId) return true;
  const model = modelById(modelId);
  if (!model) return mark.id === modelId;
  return mark.id === model.id && mark.revision === model.revision;
}

function report(progress: EngineProgress): DeviceWhisperProgress {
  const fraction =
    progress.stage === "ready"
      ? 1
      : progress.stage === "downloading-transcriber" && progress.progress >= 0
        ? progress.progress
        : undefined;
  return {
    stage: progress.stage,
    ...(fraction === undefined ? {} : { fraction }),
    ...(progress.loadedBytes === undefined ? {} : { loadedBytes: progress.loadedBytes }),
    ...(progress.totalBytes === undefined ? {} : { totalBytes: progress.totalBytes }),
  };
}

/**
 * Bytes deste modelo que o navegador guardou de verdade.
 *
 * Com a quota do IndexedDB estourada o download funciona na sessao, mas some na
 * recarga; gravar a marca sem esta medida faria a tela mentir. O manifesto e
 * escrito pelo cache a cada arquivo guardado, entao ele e a unica prova.
 */
export async function whisperBytesOnDevice(model: WhisperModel): Promise<number> {
  // Sem IndexedDB o manifesto nao existe e a leitura devolve null: nada e
  // prometido, e o download continua valendo para a sessao.
  const manifest = await readModelManifest(whisperScope(model.repo, model.revision));
  return manifest?.bytes ?? 0;
}

/** `true` quando os pesos deste modelo (ou do perfil) estao no navegador. */
export async function deviceWhisperStored(modelId?: string): Promise<boolean> {
  const model = modelById(modelId);
  if (!model) return false;
  return (await whisperBytesOnDevice(model)) > 0;
}

/**
 * Baixa (se preciso) e carrega o Whisper no aparelho. Nao precisa de servidor:
 * os pesos vem do Hugging Face, como na transcricao da nota.
 */
export async function prepareDeviceWhisper(
  options: PrepareDeviceWhisperOptions = {},
): Promise<WhisperModel> {
  const { plan, allowGpu, threads } = await (options.planFactory?.() ??
    deviceWhisperPlan(options.modelId));
  const ownEngine = options.engineFactory === undefined;
  const engine = (options.engineFactory ?? (() => new EngineClient({
    onEngineProgress: (progress) => options.onProgress?.(report(progress)),
  })))();
  try {
    if (!engine.prepareWhisper) {
      throw new Error("este motor nao prepara o modelo sem uma transcricao");
    }
    await engine.prepareWhisper(plan, allowGpu, threads);
    // A marca so entra quando existe byte guardado: e ela que a tela de
    // configuracao le depois de fechar e reabrir o navegador.
    if ((await whisperBytesOnDevice(plan.whisper)) > 0) {
      markDeviceWhisperReady(plan.whisper.id, plan.whisper.revision);
    }
    options.onProgress?.({ stage: "ready", fraction: 1 });
    return plan.whisper;
  } finally {
    if (ownEngine) engine.dispose?.();
  }
}
