import { adtsFrameRange, bytesToMs, liveParagraphs, mergeLiveSegments } from '../liveTranscript';
import type { TranscriptSegment } from '../types';

const seg = (start: number, end: number, text: string): TranscriptSegment => ({
  start_ms: start,
  end_ms: end,
  text,
});

describe('bytesToMs', () => {
  it('converte ADTS 128 kbps em tempo', () => {
    expect(bytesToMs(0)).toBe(0);
    expect(bytesToMs(16_000)).toBe(1_000);
    expect(bytesToMs(160_000)).toBe(10_000);
    expect(bytesToMs(-5)).toBe(0);
    expect(bytesToMs(Number.NaN)).toBe(0);
  });
});

/** Frame ADTS sintetico: 0xFFF, protection absent, comprimento nos bits 12..0. */
function adtsFrame(length: number, fill = 0x22): Uint8Array {
  const bytes = new Uint8Array(length).fill(fill);
  bytes[0] = 0xff;
  bytes[1] = 0xf1;
  bytes[3] = (length >> 11) & 0x03;
  bytes[4] = (length >> 3) & 0xff;
  bytes[5] = (length & 0x07) << 5;
  return bytes;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

describe('adtsFrameRange', () => {
  it('apara a cauda que ainda nao completou um frame', () => {
    const chunk = concat([adtsFrame(100), adtsFrame(120), adtsFrame(90, 0x33).slice(0, 30)]);

    expect(adtsFrameRange(chunk)).toEqual({ start: 0, end: 220 });
  });

  it('recomeca no primeiro frame valido quando o trecho comeca no meio de um', () => {
    const chunk = concat([adtsFrame(100).slice(40), adtsFrame(120)]);

    expect(adtsFrameRange(chunk)).toEqual({ start: 60, end: 180 });
  });

  it('devolve vazio quando ainda nao ha um frame inteiro', () => {
    expect(adtsFrameRange(adtsFrame(100).slice(0, 50))).toEqual({ start: 0, end: 0 });
    expect(adtsFrameRange(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toEqual({
      start: 0,
      end: 0,
    });
  });
});

describe('mergeLiveSegments', () => {
  it('descarta a sobreposicao da cauda entre janelas', () => {
    const existing = [seg(0, 2_000, 'bom dia'), seg(2_000, 4_000, 'tudo bem')];
    const incoming = [seg(3_800, 5_000, 'tudo bem'), seg(5_000, 7_000, 'vamos comecar')];
    const merged = mergeLiveSegments(existing, incoming);
    expect(merged.map((item) => item.text)).toEqual(['bom dia', 'tudo bem', 'vamos comecar']);
  });

  it('acrescenta a cauda em ordem e ignora texto vazio', () => {
    const merged = mergeLiveSegments(
      [seg(0, 2_000, 'antes')],
      [seg(2_000, 3_000, 'depois'), seg(3_000, 4_000, '   ')],
    );
    expect(merged.map((item) => item.text)).toEqual(['antes', 'depois']);
  });
});

describe('liveParagraphs', () => {
  it('fecha paragrafo em pausa de fala', () => {
    const paragraphs = liveParagraphs([
      seg(0, 1_000, 'primeira frase.'),
      seg(1_000, 2_000, 'segunda frase.'),
      seg(4_000, 5_000, 'outro assunto.'),
    ]);
    expect(paragraphs).toEqual(['primeira frase. segunda frase.', 'outro assunto.']);
  });

  it('limita a quantidade de paragrafos', () => {
    const paragraphs = liveParagraphs(
      [
        seg(0, 1_000, 'um.'),
        seg(3_000, 4_000, 'dois.'),
        seg(6_000, 7_000, 'tres.'),
        seg(9_000, 10_000, 'quatro.'),
      ],
      { max: 2 },
    );
    expect(paragraphs).toEqual(['tres.', 'quatro.']);
  });

  it('quebra por limite de palavras para nao virar bloco unico', () => {
    const segments = Array.from({ length: 10 }, (_, index) =>
      seg(index * 1_000, index * 1_000 + 900, 'palavra '.repeat(5).trim()),
    );
    expect(liveParagraphs(segments, { max: 5, maxWords: 10 }).length).toBeGreaterThan(1);
  });
});
