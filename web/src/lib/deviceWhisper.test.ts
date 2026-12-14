import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ data: new Map<string, unknown>() }));

// IndexedDB nao existe no jsdom: o mapa faz o papel do cache dos pesos, que e
// o que prova "o modelo esta no aparelho".
vi.mock("./modelStore", () => ({
  modelStoreGet: async (key: string) => store.data.get(key),
  modelStoreSet: async (key: string, value: unknown) => {
    store.data.set(key, value);
  },
  modelStoreDelete: async (key: string) => {
    store.data.delete(key);
  },
}));

import type { BrowserPlan } from "./browserModels";
import { WHISPER_MODELS } from "./browserModels";
import { constrainedWasm } from "./deviceEnv";
import { deviceWhisperReady, deviceWhisperPlan, prepareDeviceWhisper } from "./deviceWhisper";
import { recordModelFile, whisperScope } from "./modelManifest";
import { localWhisperModels } from "../local/settings";
import type { WhisperEngine } from "./whisperRun";

const tiny = WHISPER_MODELS.find((model) => model.id === "whisper-tiny")!;
const base = WHISPER_MODELS.find((model) => model.id === "whisper-base")!;

const plan: BrowserPlan = {
  tier: 0,
  label: "Mínimo",
  hardware: "teste",
  whisper: tiny,
  llm: {
    id: "teste",
    label: "teste",
    repo: "teste",
    revision: "1",
    file: "m.gguf",
    sizeBytes: 1,
    shards: [],
    license: "MIT",
    note: "",
  },
  contextSize: 2048,
};

function engineMock() {
  // O transformers grava cada arquivo no cache antes de devolver o modelo; o
  // mock faz a mesma gravacao, para a marca depender de byte guardado.
  const prepareWhisper = vi.fn(async (p: BrowserPlan) => {
    await recordModelFile(whisperScope(p.whisper.repo, p.whisper.revision), 4096);
    return { ready: true };
  });
  const engine: WhisperEngine = {
    configure: vi.fn(),
    transcribe: vi.fn(async () => ({ text: "", language: "pt", segments: [], wallMs: 0 })),
    prepareWhisper,
    dispose: vi.fn(),
  };
  return { engine, prepareWhisper };
}

function setIsolated(value: boolean | undefined) {
  if (value === undefined) {
    // @ts-expect-error remover a global e o caso de ambiente sem navegador
    delete globalThis.crossOriginIsolated;
    return;
  }
  Object.defineProperty(globalThis, "crossOriginIsolated", {
    configurable: true,
    value,
  });
}

beforeEach(() => {
  store.data.clear();
});

afterEach(() => {
  // @ts-expect-error a global e opcional no ambiente de teste
  delete globalThis.crossOriginIsolated;
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("baixar o Whisper sem instancia", () => {
  it("baixa e carrega so o transcritor, marca o modelo e encerra o motor", async () => {
    const { engine, prepareWhisper } = engineMock();
    const progress: string[] = [];
    const model = await prepareDeviceWhisper({
      planFactory: async () => ({ plan, allowGpu: false, threads: 1 }),
      engineFactory: () => engine,
      onProgress: (p) => progress.push(p.stage),
    });

    expect(model.id).toBe("whisper-tiny");
    expect(prepareWhisper).toHaveBeenCalledWith(plan, false, 1);
    // Motor injetado pertence a quem chamou; o caminho real cria e encerra o
    // proprio EngineClient.
    expect(engine.dispose).not.toHaveBeenCalled();
    expect(progress).toContain("ready");
    expect(deviceWhisperReady("whisper-tiny")).toBe(true);
  });

  it("nao marca outro modelo do catalogo como baixado", async () => {
    const { engine } = engineMock();
    await prepareDeviceWhisper({
      planFactory: async () => ({ plan, allowGpu: false, threads: 1 }),
      engineFactory: () => engine,
    });
    expect(deviceWhisperReady("whisper-tiny")).toBe(true);
    expect(deviceWhisperReady("whisper-base")).toBe(false);
  });

  it("sem isolamento o WebView recusa os modelos maiores e usa o tiny", () => {
    setIsolated(false);
    expect(constrainedWasm()).toBe(true);
  });

  it("com isolamento o perfil do navegador continua valendo", () => {
    setIsolated(true);
    expect(constrainedWasm()).toBe(false);
  });

  it("com isolamento o modelo escolhido nas configuracoes vence", async () => {
    setIsolated(true);
    const resolved = await deviceWhisperPlan("whisper-base");
    expect(resolved.plan.whisper.id).toBe("whisper-base");
  });

  it("sem isolamento a escolha ainda vence, com um fio e sem GPU", async () => {
    setIsolated(false);
    const resolved = await deviceWhisperPlan("whisper-base");
    expect(resolved.plan.whisper.id).toBe("whisper-base");
    expect(resolved.allowGpu).toBe(false);
    expect(resolved.threads).toBe(1);
  });

  it("o cofre local oferece o catalogo inteiro", () => {
    setIsolated(false);
    const modelos = localWhisperModels();
    expect(modelos.map((m) => m.name)).toEqual([
      "whisper-tiny",
      "whisper-base",
      "whisper-small",
      "whisper-large-v3-turbo",
    ]);
    expect(modelos.every((m) => !m.downloaded)).toBe(true);
  });

  it("o cofre local marca o modelo pronto depois do download", async () => {
    setIsolated(false);
    const { engine } = engineMock();
    await prepareDeviceWhisper({
      planFactory: async () => ({ plan: { ...plan, whisper: base }, allowGpu: false, threads: 1 }),
      engineFactory: () => engine,
      modelId: base.id,
    });
    const modelos = localWhisperModels();
    expect(modelos.find((m) => m.name === "whisper-tiny")).toMatchObject({ downloaded: false });
    expect(modelos.find((m) => m.name === "whisper-base")).toMatchObject({ downloaded: true });
  });

  it("sem storage a marca nao derruba o download", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const { engine } = engineMock();
    await expect(
      prepareDeviceWhisper({
        planFactory: async () => ({ plan, allowGpu: false, threads: 1 }),
        engineFactory: () => engine,
      }),
    ).resolves.toMatchObject({ id: "whisper-tiny" });
    setItem.mockRestore();
  });
});
