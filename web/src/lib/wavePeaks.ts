/**
 * Picos de amplitude de um áudio para desenhar a onda do card.
 *
 * Decodificar o arquivo inteiro custa memória: 4 minutos em 48 kHz estéreo já
 * são ~90 MB de PCM. Por isso a onda só é medida em áudios curtos (o caso da
 * nota gravada no telefone); acima disso o card mostra a linha de progresso,
 * sem inventar uma forma que o áudio não tem.
 */

/** Teto de duração para decodificar e medir a onda. */
export const WAVE_MAX_SECONDS = 240;

/** Quantidade de barras desenhadas (uma por 4 px aprox.). */
const PEAKS = 96;

const cache = new Map<string, number[] | null>();

/**
 * Mede a onda de um áudio: `PEAKS` valores de 0 a 1, ou null quando o áudio é
 * longo demais, o formato não decodifica ou o navegador não tem Web Audio.
 */
export async function loadWavePeaks(
  src: string,
  durationSeconds: number,
  key?: string,
): Promise<number[] | null> {
  const cacheKey = key ?? src;
  if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null;
  if (!src || durationSeconds <= 0 || durationSeconds > WAVE_MAX_SECONDS) {
    cache.set(cacheKey, null);
    return null;
  }
  const Ctx: typeof AudioContext | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) {
    cache.set(cacheKey, null);
    return null;
  }

  let context: AudioContext | null = null;
  try {
    const response = await fetch(src);
    const bytes = await response.arrayBuffer();
    context = new Ctx();
    const decoded = await context.decodeAudioData(bytes);
    const peaks = measure(decoded);
    cache.set(cacheKey, peaks);
    return peaks;
  } catch {
    // Formato que o WebView não decodifica: o card fica com a linha simples.
    cache.set(cacheKey, null);
    return null;
  } finally {
    void context?.close().catch(() => undefined);
  }
}

/** Um valor por barras: o maior módulo de cada fatia, normalizado. */
export function measure(buffer: AudioBuffer): number[] {
  const channel = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(channel.length / PEAKS));
  const peaks: number[] = [];
  let max = 0;
  for (let i = 0; i < PEAKS; i += 1) {
    const start = i * step;
    const end = Math.min(channel.length, start + step);
    let peak = 0;
    for (let j = start; j < end; j += 1) {
      const value = Math.abs(channel[j]);
      if (value > peak) peak = value;
    }
    if (peak > max) max = peak;
    peaks.push(peak);
  }
  // Sem normalizar, uma gravação baixa viraria uma linha reta invisível.
  if (max > 0) {
    for (let i = 0; i < peaks.length; i += 1) {
      peaks[i] = Math.min(1, peaks[i] / max);
    }
  }
  return peaks;
}

/** Só para teste: limpa o cache de ondas. */
export function clearWaveCache(): void {
  cache.clear();
}
