import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ data: new Map<string, unknown>() }));

vi.mock("./browserCache", () => ({
  browserCacheAvailable: () => true,
  modelCacheAvailable: () => true,
}));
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
import {
  deviceWhisperReady,
  deviceWhisperStored,
  prepareDeviceWhisper,
  whisperBytesOnDevice,
} from "./deviceWhisper";
import { clearModelManifest, readModelManifest, recordModelFile, whisperScope } from "./modelManifest";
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

/** Motor que grava (ou nao) os pesos no cache, como o transformers faria. */
function engineMock(writeBytes: number | null): WhisperEngine {
  return {
    configure: vi.fn(),
    transcribe: vi.fn(async () => ({ text: "", language: "pt", segments: [], wallMs: 0 })),
    prepareWhisper: vi.fn(async () => {
      if (writeBytes !== null) {
        await recordModelFile(whisperScope(tiny.repo, tiny.revision), writeBytes);
      }
      return { ready: true };
    }),
    dispose: vi.fn(),
  };
}

const prepare = (writeBytes: number | null) =>
  prepareDeviceWhisper({
    planFactory: async () => ({ plan, allowGpu: false, threads: 1 }),
    engineFactory: () => engineMock(writeBytes),
  });

beforeEach(() => {
  store.data.clear();
  localStorage.clear();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("modelo da transcricao guardado no aparelho", () => {
  it("quota estourada nao derruba o download e nao marca o modelo como baixado", async () => {
    const model = await prepare(null);

    expect(model.id).toBe("whisper-tiny");
    // O download desta sessao valeu, mas a tela nao promete o que sumiu.
    expect(deviceWhisperReady("whisper-tiny")).toBe(false);
    expect(await whisperBytesOnDevice(tiny)).toBe(0);
  });

  it("pesos guardados marcam o modelo e continuam valendo depois de reabrir", async () => {
    await prepare(tiny.sizeBytes);

    expect(deviceWhisperReady("whisper-tiny")).toBe(true);
    expect(await whisperBytesOnDevice(tiny)).toBe(tiny.sizeBytes);
    // "Reabrir o navegador" e so ler de novo: nada na memoria, so o IndexedDB.
    const manifest = await readModelManifest(whisperScope(tiny.repo, tiny.revision));
    expect(manifest?.files).toBe(1);
    expect(await deviceWhisperStored("whisper-tiny")).toBe(true);
  });

  it("despejo do navegador derruba a marca: a tela mostra ausente, nao baixado", async () => {
    await prepare(tiny.sizeBytes);
    expect(deviceWhisperReady("whisper-tiny")).toBe(true);

    // O navegador apagou os pesos (quota, despejo) e a marca ficou para tras.
    await clearModelManifest(whisperScope(tiny.repo, tiny.revision));

    expect(await deviceWhisperStored("whisper-tiny")).toBe(false);
    expect(await whisperBytesOnDevice(tiny)).toBe(0);
  });
});
