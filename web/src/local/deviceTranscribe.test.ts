/**
 * Transcricao no aparelho sem worker nem audio de verdade.
 *
 * O motor e substituido por um duble e a decodificacao por buffers falsos; o
 * servidor nao e tocado (`fetchAudio` e `saveTranscript` sao injetados). O que
 * os testes fixam e a escolha do caminho (cofre local x servidor), o idioma que
 * o motor recebe, o guarda de concorrencia e o estado que a tela assina.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const stubs = vi.hoisted(() => ({
  localMode: false,
  localTranscribe: vi.fn(),
  providerTranscribe: vi.fn(),
  retranscribe: vi.fn(),
  getSettings: vi.fn(),
  listAttachments: vi.fn(),
  decodeAudio: vi.fn(),
  toMono16k: vi.fn(),
}));

vi.mock("../api", () => ({
  api: {
    getSettings: stubs.getSettings,
    listAttachments: stubs.listAttachments,
    retranscribe: stubs.retranscribe,
  },
  isLocalMode: () => stubs.localMode,
}));

// O caminho local tem testes proprios; aqui interessa so a delegacao.
vi.mock("./transcribe", () => ({
  transcribeEntryLocally: stubs.localTranscribe,
}));
vi.mock("./providerTranscribe", () => ({
  transcribeWithProvider: stubs.providerTranscribe,
}));
vi.mock("../lib/audioDecode", () => ({
  decodeAudio: stubs.decodeAudio,
  toMono16k: stubs.toMono16k,
}));

import { planForTier } from "../lib/browserModels";
import type { Attachment, Transcript } from "../types";
import type { Transcription } from "../worker/engine";
import type { LocalTranscribeEngine, LocalTranscribePlan } from "./transcribe";

import {
  deviceTranscribeState,
  deviceTranscriptionAvailable,
  subscribeDeviceTranscribe,
  transcribeEntryOnDevice,
  transcribeUploadedOnDevice,
  type DeviceTranscribeOptions,
} from "./deviceTranscribe";

function audioDecodificado(duration: number): AudioBuffer {
  return {
    duration,
    numberOfChannels: 1,
    sampleRate: 16000,
    length: Math.ceil(duration * 16000),
  } as unknown as AudioBuffer;
}

function transcricaoDoMotor(): Transcription {
  return {
    text: "falei cedo e depois sai",
    language: "portuguese",
    segments: [
      { start_ms: 0, end_ms: 900, text: "falei cedo" },
      { start_ms: 900, end_ms: 1500, text: "e depois sai" },
    ],
    wallMs: 12,
  };
}

function motorFalso(): LocalTranscribeEngine & { transcribe: ReturnType<typeof vi.fn> } {
  return {
    configure: vi.fn(),
    transcribe: vi.fn(async () => transcricaoDoMotor()),
    dispose: vi.fn(),
  } as unknown as LocalTranscribeEngine & { transcribe: ReturnType<typeof vi.fn> };
}

function planoFalso(): LocalTranscribePlan {
  return { plan: planForTier(0), allowGpu: false, threads: 2 };
}

function anexoDeVoz(overrides: Partial<Attachment> = {}): Attachment {
  return {
    id: "a-voz",
    entry_id: "e1",
    kind: "original",
    content_type: "audio/mp4",
    size_bytes: 3,
    created_at: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

function transcricaoRemota(): Transcript {
  return {
    model: planForTier(0).whisper.id,
    language: "auto",
    text: "falei cedo e depois sai",
    raw_text: "falei cedo e depois sai",
    trim_silence: false,
    duration_seconds: 2,
    segments: [
      { idx: 0, start_ms: 0, end_ms: 900, text: "falei cedo" },
      { idx: 1, start_ms: 900, end_ms: 1500, text: "e depois sai" },
    ],
  };
}

interface RemoteDoubles {
  options: DeviceTranscribeOptions;
  fetchAudio: ReturnType<typeof vi.fn>;
  saveTranscript: ReturnType<typeof vi.fn>;
  listAttachments: ReturnType<typeof vi.fn>;
  settings: ReturnType<typeof vi.fn>;
  engine: ReturnType<typeof motorFalso>;
}

/** Caminho remoto com tudo injetado: nenhuma requisicao de verdade. */
function remoteDoubles(overrides: DeviceTranscribeOptions = {}): RemoteDoubles {
  const fetchAudio = vi.fn(async () => new Uint8Array([1, 2, 3]).buffer);
  const saveTranscript = vi.fn(async () => undefined);
  const listAttachments = vi.fn(async () => ({ attachments: [anexoDeVoz()] }));
  const settings = vi.fn(async () => ({ whisper_language: "", whisper_model: "" }));
  const engine = motorFalso();
  return {
    fetchAudio,
    saveTranscript,
    listAttachments,
    settings,
    engine,
    options: {
      engineFactory: () => engine,
      planFactory: async () => planoFalso(),
      fetchAudio,
      saveTranscript,
      listAttachments,
      settings,
      ...overrides,
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.stubEnv("VITE_ORT", "1");
  vi.stubGlobal("Worker", class {});
  stubs.localMode = false;
  stubs.localTranscribe.mockReset();
  stubs.providerTranscribe.mockReset();
  stubs.retranscribe.mockReset();
  stubs.getSettings.mockReset();
  stubs.listAttachments.mockReset();
  stubs.decodeAudio.mockReset();
  stubs.toMono16k.mockReset();
  stubs.getSettings.mockResolvedValue({ whisper_language: "", whisper_model: "" });
  stubs.listAttachments.mockResolvedValue({ attachments: [] });
  stubs.decodeAudio.mockResolvedValue(audioDecodificado(2.4));
  stubs.toMono16k.mockResolvedValue(new Float32Array(38400));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("disponibilidade do motor no aparelho", () => {
  it("so existe com o runtime do ONNX no build, wasm e Worker", () => {
    vi.stubEnv("VITE_ORT", "");
    expect(deviceTranscriptionAvailable()).toBe(false);

    vi.stubEnv("VITE_ORT", "0");
    expect(deviceTranscriptionAvailable()).toBe(false);

    vi.stubEnv("VITE_ORT", "1");
    expect(deviceTranscriptionAvailable()).toBe(true);
  });

  it("sem WebAssembly ou sem Worker nao promete transcricao no aparelho", () => {
    vi.stubEnv("VITE_ORT", "1");
    vi.stubGlobal("WebAssembly", undefined);
    expect(deviceTranscriptionAvailable()).toBe(false);

    vi.stubGlobal("WebAssembly", {});
    vi.stubGlobal("Worker", undefined);
    expect(deviceTranscriptionAvailable()).toBe(false);
  });
});

describe("transcricao no aparelho", () => {
  it("no cofre local delega para a transcricao que ja grava na nota", async () => {
    stubs.localMode = true;
    stubs.localTranscribe.mockResolvedValue(transcricaoRemota());

    const resultado = await transcribeEntryOnDevice("e1");

    expect(resultado).toEqual(transcricaoRemota());
    expect(stubs.localTranscribe).toHaveBeenCalledTimes(1);
    expect(stubs.localTranscribe.mock.calls[0][0]).toBe("e1");
    // A escolha de modelo le as configuracoes locais (IndexedDB), mas nada
    // sai para a rede: sem anexo nem servidor.
    expect(stubs.getSettings).toHaveBeenCalled();
    expect(stubs.listAttachments).not.toHaveBeenCalled();
  });

  it("no modo remoto baixa o audio original, transcreve e grava a transcricao", async () => {
    const remoto = remoteDoubles();

    const resultado = await transcribeEntryOnDevice("e1", remoto.options);

    expect(remoto.fetchAudio).toHaveBeenCalledWith("a-voz", undefined);
    expect(remoto.engine.transcribe).toHaveBeenCalledTimes(1);
    expect(resultado.text).toBe("falei cedo e depois sai");
    expect(remoto.saveTranscript).toHaveBeenCalledWith("e1", {
      attachment_id: "a-voz",
      language: "auto",
      text: "falei cedo e depois sai",
      segments: [
        { start_ms: 0, end_ms: 900, text: "falei cedo" },
        { start_ms: 900, end_ms: 1500, text: "e depois sai" },
      ],
    });
  });

  it("manda ao motor o nome do idioma que a configuracao pediu", async () => {
    const remoto = remoteDoubles({ settings: async () => ({ whisper_language: "en", whisper_model: "" }) });

    await transcribeEntryOnDevice("e1", remoto.options);

    expect(remoto.engine.transcribe.mock.calls[0][1]).toBe("english");
    // O que fica gravado na nota e o codigo, como o worker do navegador faz.
    expect(remoto.saveTranscript.mock.calls[0][1].language).toBe("en");
  });

  it("recusa nota sem anexo de audio sem baixar nem transcrever", async () => {
    const remoto = remoteDoubles({
      listAttachments: async () => ({
        attachments: [anexoDeVoz({ kind: "waveform", content_type: "image/png" })],
      }),
    });

    await expect(transcribeEntryOnDevice("e1", remoto.options)).rejects.toThrow(
      "esta nota nao tem audio",
    );
    expect(remoto.fetchAudio).not.toHaveBeenCalled();
    expect(remoto.engine.transcribe).not.toHaveBeenCalled();
  });

  it("nao grava nada quando o sinal aborta", async () => {
    const remoto = remoteDoubles();
    const controle = new AbortController();
    controle.abort();

    await expect(
      transcribeEntryOnDevice("e1", { ...remoto.options, signal: controle.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(remoto.saveTranscript).not.toHaveBeenCalled();
    expect(deviceTranscribeState("e1")).toEqual({ status: "idle" });
  });

  it("a segunda chamada da mesma nota espera a passada em voo", async () => {
    const remoto = remoteDoubles();
    const baixando = deferred<ArrayBuffer>();
    remoto.fetchAudio.mockImplementationOnce(() => baixando.promise);

    const primeira = transcribeEntryOnDevice("e1", remoto.options);
    // A segunda chega enquanto a primeira ainda espera o audio: nada de erro
    // proprio, nada de cair no provedor — e a mesma passada.
    const segunda = transcribeEntryOnDevice("e1", remoto.options);
    expect(segunda).toBe(primeira);

    baixando.resolve(new Uint8Array([1, 2, 3]).buffer);
    await expect(primeira).resolves.toMatchObject({ text: "falei cedo e depois sai" });
    await expect(segunda).resolves.toMatchObject({ text: "falei cedo e depois sai" });
    expect(remoto.fetchAudio).toHaveBeenCalledTimes(1);
  });

  it("avisa o progresso e deixa o estado da nota em pronto", async () => {
    const remoto = remoteDoubles();
    const etapas: string[] = [];
    const vistos: string[] = [];
    const parar = subscribeDeviceTranscribe((entryId, estado) => {
      if (entryId !== "e1") return;
      vistos.push(estado.status);
    });

    await transcribeEntryOnDevice("e1", {
      ...remoto.options,
      onProgress: (progresso) => etapas.push(progresso.stage),
    });
    parar();

    expect(etapas).toEqual(["preparing", "decoding", "transcribing", "saving", "done"]);
    expect(vistos[0]).toBe("running");
    expect(vistos.at(-1)).toBe("done");
    expect(deviceTranscribeState("e1")).toEqual({
      status: "done",
      text: "falei cedo e depois sai",
    });
  });

  it("guarda a falha do motor no estado, para a tela mostrar", async () => {
    const remoto = remoteDoubles();
    remoto.engine.transcribe.mockRejectedValueOnce(new Error("sem memoria"));

    await expect(transcribeEntryOnDevice("e1", remoto.options)).rejects.toThrow("sem memoria");
    expect(deviceTranscribeState("e1")).toEqual({ status: "error", message: "sem memoria" });
    expect(remoto.saveTranscript).not.toHaveBeenCalled();
  });
});

describe("transcricao depois do envio", () => {
  it("falhou no aparelho e o remoto devolve a nota para a fila do servidor", async () => {
    const remoto = remoteDoubles();
    remoto.engine.transcribe.mockRejectedValueOnce(new Error("sem memoria"));
    stubs.retranscribe.mockResolvedValueOnce({ status: "ok" });

    const desfecho = await transcribeUploadedOnDevice("e1", remoto.options);

    expect(desfecho.outcome).toBe("queued");
    expect(stubs.retranscribe).toHaveBeenCalledWith("e1");
  });

  it("no cofre local a falha volta para a tela, sem fila de servidor", async () => {
    stubs.localMode = true;
    stubs.localTranscribe.mockRejectedValueOnce(new Error("motor indisponivel"));

    const desfecho = await transcribeUploadedOnDevice("e1");

    expect(desfecho.outcome).toBe("failed");
    expect(desfecho.error?.message).toBe("motor indisponivel");
    expect(stubs.retranscribe).not.toHaveBeenCalled();
    expect(stubs.providerTranscribe).not.toHaveBeenCalled();
  });
});
