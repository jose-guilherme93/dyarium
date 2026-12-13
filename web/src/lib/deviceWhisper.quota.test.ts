import { afterEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
}));

vi.mock("./browserCache", () => ({
  browserCacheAvailable: () => true,
  modelCacheAvailable: () => true,
}));
vi.mock("./modelStore", () => ({
  modelStoreGet: (...args: unknown[]) => store.get(...args),
  modelStoreSet: (...args: unknown[]) => store.set(...args),
  modelStoreDelete: vi.fn(),
}));

import type { BrowserPlan } from "./browserModels";
import { WHISPER_MODELS } from "./browserModels";
import { deviceWhisperReady, prepareDeviceWhisper } from "./deviceWhisper";
import type { WhisperEngine } from "./whisperRun";

const tiny = WHISPER_MODELS.find((model) => model.id === "whisper-tiny")!;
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

function engineMock(): WhisperEngine {
  return {
    configure: vi.fn(),
    transcribe: vi.fn(async () => ({ text: "", language: "pt", segments: [], wallMs: 0 })),
    prepareWhisper: vi.fn(async () => ({ ready: true })),
    dispose: vi.fn(),
  };
}

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("quota do IndexedDB no download do modelo", () => {
  it("quota estourada nao derruba o download e nao marca o modelo como baixado", async () => {
    store.set.mockResolvedValue(undefined);
    store.get.mockResolvedValue(undefined);

    const model = await prepareDeviceWhisper({
      planFactory: async () => ({ plan, allowGpu: false, threads: 1 }),
      engineFactory: engineMock,
    });

    expect(model.id).toBe("whisper-tiny");
    // O download desta sessao valeu, mas a tela nao promete o que sumiu.
    expect(deviceWhisperReady("whisper-tiny")).toBe(false);
  });

  it("cache gravado marca o modelo pronto", async () => {
    store.set.mockResolvedValue(undefined);
    store.get.mockResolvedValue(true);

    await prepareDeviceWhisper({
      planFactory: async () => ({ plan, allowGpu: false, threads: 1 }),
      engineFactory: engineMock,
    });

    expect(deviceWhisperReady("whisper-tiny")).toBe(true);
  });
});
