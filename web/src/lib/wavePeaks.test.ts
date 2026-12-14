import { afterEach, describe, expect, it, vi } from "vitest";

import { clearWaveCache, loadWavePeaks, measure, WAVE_MAX_SECONDS } from "./wavePeaks";

afterEach(() => {
  clearWaveCache();
  vi.restoreAllMocks();
});

/** AudioBuffer de mentira: um canal com um pico no inicio e um menor no fim. */
function buffer(samples: number): AudioBuffer {
  const data = new Float32Array(samples);
  data[0] = 0.5;
  data[samples - 1] = 0.25;
  return { getChannelData: () => data } as unknown as AudioBuffer;
}

describe("onda do card de audio", () => {
  it("mede um pico por barra e normaliza pelo maior", () => {
    const peaks = measure(buffer(96 * 100));
    expect(peaks).toHaveLength(96);
    expect(peaks[0]).toBeCloseTo(1, 5);
    expect(peaks[95]).toBeCloseTo(0.5, 5);
    expect(Math.max(...peaks)).toBe(1);
  });

  it("audio longo nao e decodificado: o card fica na linha de progresso", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const peaks = await loadWavePeaks("blob:x", WAVE_MAX_SECONDS + 60);
    expect(peaks).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it("sem URL nao tenta medir", async () => {
    expect(await loadWavePeaks("", 10)).toBeNull();
  });
});
