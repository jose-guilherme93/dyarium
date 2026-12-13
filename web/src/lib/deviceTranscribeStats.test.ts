import { beforeEach, describe, expect, it } from "vitest";
import {
  averageSecondsPerAudioMinute,
  readDeviceTranscribeStats,
  recordDeviceTranscription,
  resetDeviceTranscribeStats,
} from "./deviceTranscribeStats";

beforeEach(() => {
  localStorage.clear();
});

describe("estatisticas da transcricao no aparelho", () => {
  it("comeca zerado e grava o que rodou", () => {
    expect(readDeviceTranscribeStats()).toEqual({
      count: 0,
      totalMs: 0,
      totalAudioSeconds: 0,
    });

    recordDeviceTranscription({ elapsedMs: 9000, audioSeconds: 300 });
    recordDeviceTranscription({ elapsedMs: 3000, audioSeconds: 60 });

    expect(readDeviceTranscribeStats()).toEqual({
      count: 2,
      totalMs: 12000,
      totalAudioSeconds: 360,
    });
    expect(averageSecondsPerAudioMinute(readDeviceTranscribeStats())).toBeCloseTo(2, 5);
  });

  it("descarta leitura corrompida e valores absurdos", () => {
    localStorage.setItem(
      "dyarium.device.transcribe.stats",
      JSON.stringify({ count: -4, totalMs: "x", totalAudioSeconds: Infinity }),
    );
    expect(readDeviceTranscribeStats()).toEqual({
      count: 0,
      totalMs: 0,
      totalAudioSeconds: 0,
    });

    localStorage.setItem(
      "dyarium.device.transcribe.stats",
      JSON.stringify({ count: 2, totalMs: 1000, totalAudioSeconds: 0 }),
    );
    expect(readDeviceTranscribeStats()).toEqual({
      count: 2,
      totalMs: 1000,
      totalAudioSeconds: 0,
    });
    expect(averageSecondsPerAudioMinute(readDeviceTranscribeStats())).toBeNull();
  });

  it("ignora medida negativa ou nao numerica ao somar", () => {
    const depois = recordDeviceTranscription({
      elapsedMs: Number.NaN,
      audioSeconds: -10,
    });
    expect(depois).toEqual({ count: 1, totalMs: 0, totalAudioSeconds: 0 });
  });

  it("zera quando o usuario limpa os dados do aparelho", () => {
    recordDeviceTranscription({ elapsedMs: 1000, audioSeconds: 30 });
    expect(resetDeviceTranscribeStats()).toEqual({
      count: 0,
      totalMs: 0,
      totalAudioSeconds: 0,
    });
    expect(readDeviceTranscribeStats().count).toBe(0);
  });
});
