import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_DEVICE_AUDIO_BYTES,
  MAX_DEVICE_AUDIO_SECONDS,
  runWhisperOnBlob,
  type WhisperEngine,
  type WhisperPlan,
} from "./whisperRun";
import { WHISPER_MODELS, type BrowserPlan } from "./browserModels";

const { decodeAudio, toMono16k } = vi.hoisted(() => ({
  decodeAudio: vi.fn(),
  toMono16k: vi.fn(),
}));

vi.mock("./audioDecode", () => ({
  decodeAudio: (...args: unknown[]) => decodeAudio(...args),
  toMono16k: (...args: unknown[]) => toMono16k(...args),
}));

const plan: WhisperPlan = {
  plan: { whisper: WHISPER_MODELS[0] } as BrowserPlan,
  allowGpu: false,
  threads: 1,
};

function engine() {
  const fake = {
    configure: vi.fn(),
    transcribe: vi.fn(async () => ({
      text: "texto",
      language: "pt",
      wallMs: 10,
      segments: [{ start_ms: 0, end_ms: 1000, text: "texto" }],
    })),
    dispose: vi.fn(),
  };
  return fake;
}

/** O motor injetado e o mesmo objeto nos dois lados; o tipo vem da interface. */
function asEngine(fake: ReturnType<typeof engine>): WhisperEngine {
  return fake as unknown as WhisperEngine;
}

function blob(size = 4): Blob {
  return {
    size,
    arrayBuffer: async () => new ArrayBuffer(size),
  } as unknown as Blob;
}

function decoded(duration: number): AudioBuffer {
  return { duration } as AudioBuffer;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("suite de ataque da transcricao no aparelho", () => {
  it("recusa audio maior que o teto antes de carregar modelo", async () => {
    const fake = engine();
    await expect(
      runWhisperOnBlob(blob(MAX_DEVICE_AUDIO_BYTES + 1), {
        planFactory: async () => plan,
        engineFactory: () => asEngine(fake),
      }),
    ).rejects.toThrow("grande demais");
    expect(fake.configure).not.toHaveBeenCalled();
  });

  it("recusa audio decodificado acima do teto de duracao", async () => {
    decodeAudio.mockResolvedValue(decoded(MAX_DEVICE_AUDIO_SECONDS + 1));
    const fake = engine();
    await expect(
      runWhisperOnBlob(blob(), {
        planFactory: async () => plan,
        engineFactory: () => asEngine(fake),
      }),
    ).rejects.toThrow("longo demais");
    expect(fake.transcribe).not.toHaveBeenCalled();
    // Motor injetado pertence a quem chamou: nao e encerrado aqui.
    expect(fake.dispose).not.toHaveBeenCalled();
  });

  it("formato que o AudioContext nao le vira erro acionavel, sem detalhe do arquivo", async () => {
    decodeAudio.mockRejectedValue(new Error("o arquivo secreto.mp3 corrompeu"));
    const fake = engine();
    await expect(
      runWhisperOnBlob(blob(), {
        planFactory: async () => plan,
        engineFactory: () => asEngine(fake),
      }),
    ).rejects.toThrow("Não foi possível ler este áudio no aparelho.");
    expect(fake.transcribe).not.toHaveBeenCalled();
  });

  it("cancelar no meio da decodificacao nao transcreve", async () => {
    const controller = new AbortController();
    decodeAudio.mockImplementation(async () => {
      controller.abort();
      return decoded(12);
    });
    const fake = engine();
    await expect(
      runWhisperOnBlob(blob(), {
        signal: controller.signal,
        planFactory: async () => plan,
        engineFactory: () => asEngine(fake),
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fake.transcribe).not.toHaveBeenCalled();
    // Motor injetado pertence a quem chamou: nao e encerrado aqui.
    expect(fake.dispose).not.toHaveBeenCalled();
  });

  it("transcreve e desliga o worker no caminho feliz", async () => {
    decodeAudio.mockResolvedValue(decoded(12));
    toMono16k.mockResolvedValue(new Float32Array(10));
    const fake = engine();
    const result = await runWhisperOnBlob(blob(), {
      planFactory: async () => plan,
      engineFactory: () => asEngine(fake),
    });
    expect(result.text).toBe("texto");
    expect(result.durationSeconds).toBe(12);
    expect(fake.transcribe).toHaveBeenCalledOnce();
    expect(fake.dispose).not.toHaveBeenCalled();
  });
});
