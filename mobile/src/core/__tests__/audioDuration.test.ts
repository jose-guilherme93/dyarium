import { aacDurationMs, RECORDING_BITRATE_BPS } from '../audioDuration';

describe('duracao de audio recuperado', () => {
  it('converte bytes de AAC 128 kbps em milissegundos', () => {
    // 128 kbps = 16.000 bytes por segundo.
    expect(aacDurationMs(16_000)).toBe(1_000);
    expect(aacDurationMs(16_000 * 60)).toBe(60_000);
    expect(aacDurationMs(0)).toBe(0);
  });

  it('usa o bitrate pedido e nunca devolve duracao negativa', () => {
    expect(aacDurationMs(8_000, RECORDING_BITRATE_BPS * 2)).toBe(250);
    expect(aacDurationMs(-10)).toBe(0);
    expect(aacDurationMs(Number.NaN)).toBe(0);
  });
});
