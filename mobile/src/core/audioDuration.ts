/**
 * Duracao estimada de um AAC ADTS CBR quando o arquivo sobreviveu a uma queda e
 * o banco nao chegou a gravar `durationMs`.
 *
 * O app grava 128 kbps mono. A estimativa so e usada como fallback de
 * recuperacao; uma duracao ja persistida sempre vence.
 */
export const RECORDING_BITRATE_BPS = 128_000;

export function aacDurationMs(bytes: number, bitrateBps = RECORDING_BITRATE_BPS): number {
  const size = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  const rate = Number.isFinite(bitrateBps) ? Math.max(1, bitrateBps) : RECORDING_BITRATE_BPS;
  return Math.round((size * 8 * 1000) / rate);
}
