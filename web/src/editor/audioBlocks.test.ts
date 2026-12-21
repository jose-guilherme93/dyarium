import { describe, expect, it } from "vitest";

import { audioViewState } from "./audioBlocks";

const conhecidos = new Set(["at_audio"]);

describe("audio do corpo no editor", () => {
  it("id com metadado na nota desenha o card normal", () => {
    expect(audioViewState("at_audio", conhecidos)).toEqual({ kind: "known" });
  });

  it("id de anexo real sem metadado pede o byte em vez de esperar para sempre", () => {
    // O AudioTrack e quem dispara o download do anexo; sem ele o bloco ficava
    // em "Audio sendo processado..." eternamente (nota com data e sem conteudo).
    expect(audioViewState("at_orfao", conhecidos)).toEqual({ kind: "orphan", id: "at_orfao" });
  });

  it("referencia local nunca e tratada como anexo: o arquivo nao subiu daqui", () => {
    expect(audioViewState("local:gravacao.wav", conhecidos)).toEqual({
      kind: "unsent",
      ref: "local:gravacao.wav",
    });
  });

  it("bloco sem id e invalido", () => {
    expect(audioViewState("  ", conhecidos)).toEqual({ kind: "empty" });
  });
});
