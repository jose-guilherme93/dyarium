import { beforeEach, describe, expect, it } from "vitest";
import {
  RECORDING_QUALITIES,
  readRecordingQuality,
  recordingOptions,
  writeRecordingQuality,
} from "./recordingQuality";

beforeEach(() => {
  localStorage.clear();
});

describe("qualidade da gravacao", () => {
  it("sem escolha, grava em alta (48 kHz mono)", () => {
    const quality = readRecordingQuality();
    expect(quality.id).toBe("alta");
    expect(quality.sampleRate).toBe(48000);
    expect(quality.channels).toBe(1);
  });

  it("guarda e devolve a escolha", () => {
    writeRecordingQuality("maxima");
    expect(readRecordingQuality().id).toBe("maxima");
    writeRecordingQuality("leve");
    expect(readRecordingQuality().id).toBe("leve");
  });

  it("escolha invalida no armazenamento volta ao padrao", () => {
    localStorage.setItem("dyarium.recordingQuality", "estoura-fone");
    expect(readRecordingQuality().id).toBe("alta");
  });

  it("a opcao nativa leva taxa, canais e fonte", () => {
    const maxima = RECORDING_QUALITIES.find((item) => item.id === "maxima");
    expect(maxima).toBeDefined();
    expect(recordingOptions(maxima!)).toEqual({
      sampleRate: 48000,
      channels: 2,
      source: "unprocessed",
    });
  });
});
