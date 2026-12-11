/**
 * Regras puras da transcricao ao vivo sobre o arquivo que o gravador escreve.
 *
 * A gravacao e AAC ADTS a 128 kbps; o tamanho em bytes vira tempo sem precisar
 * decodificar o arquivo inteiro. O texto ao vivo e montado em paragrafos:
 * pausa longa ou fim de frase separa um bloco do seguinte.
 */

import type { TranscriptSegment } from './types';

/** Taxa do gravador (ADTS CBR): 128 kbps = 16 bytes por ms. */
export const LIVE_BYTES_PER_MS = 16;

/** Bytes de audio ja escritos viram o instante correspondente. */
export function bytesToMs(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return Math.round(bytes / LIVE_BYTES_PER_MS);
}

/**
 * Intervalo de frames ADTS completo dentro de um trecho copiado do arquivo que
 * ainda esta crescendo.
 *
 * O gravador escreve AAC em ADTS; o tick ao vivo copia o pedaco novo a partir do
 * ultimo byte lido. Se o corte cair no meio de um frame, o decoder nativo
 * encontra lixo (ou um falso sincronismo) e a previa morre sem erro visivel —
 * foi o que aconteceu perto de 1 minuto de gravacao. Aqui o trecho e aparado
 * para comecar e terminar em fronteira de frame.
 */
export interface AdtsFrameRange {
  /** Deslocamento do primeiro frame valido dentro do trecho. */
  start: number;
  /** Fim do ultimo frame completo; `start === end` quando nada esta completo. */
  end: number;
}

const ADTS_HEADER_BYTES = 7;

function adtsSync(bytes: Uint8Array, offset: number): boolean {
  return (
    offset + ADTS_HEADER_BYTES <= bytes.length &&
    bytes[offset] === 0xff &&
    (bytes[offset + 1] & 0xf0) === 0xf0
  );
}

function adtsFrameLength(bytes: Uint8Array, offset: number): number {
  const protectionAbsent = bytes[offset + 1] & 0x01;
  const headerSize = protectionAbsent === 1 ? 7 : 9;
  const length =
    ((bytes[offset + 3] & 0x03) << 11) | (bytes[offset + 4] << 3) | (bytes[offset + 5] >> 5);
  return length < headerSize ? 0 : length;
}

/** Procura o primeiro frame cujo sucessor tambem e sincronismo (evita falso 0xFFF). */
function firstAlignedFrame(bytes: Uint8Array): number {
  for (let offset = 0; offset + ADTS_HEADER_BYTES <= bytes.length; offset += 1) {
    if (!adtsSync(bytes, offset)) continue;
    const length = adtsFrameLength(bytes, offset);
    if (length === 0) continue;
    const next = offset + length;
    if (next === bytes.length) return offset;
    if (adtsSync(bytes, next)) return offset;
  }
  return -1;
}

export function adtsFrameRange(bytes: Uint8Array): AdtsFrameRange {
  let start = 0;
  if (!adtsSync(bytes, 0)) {
    start = firstAlignedFrame(bytes);
    if (start < 0) return { start: 0, end: 0 };
  }
  let offset = start;
  while (adtsSync(bytes, offset)) {
    const length = adtsFrameLength(bytes, offset);
    if (length === 0 || offset + length > bytes.length) break;
    offset += length;
  }
  return { start, end: offset };
}

/**
 * Junta os trechos novos aos ja gravados, descartando a sobreposicao da cauda.
 * A janela ao vivo recomeca alguns KB antes para o parser ADTS achar o sincronismo;
 * esse pedaco ja transcrito nao pode entrar duas vezes.
 */
export function mergeLiveSegments(
  existing: readonly TranscriptSegment[],
  incoming: readonly TranscriptSegment[],
): TranscriptSegment[] {
  const merged = [...existing];
  let lastEnd = 0;
  for (const segment of existing) {
    if (segment.end_ms > lastEnd) lastEnd = segment.end_ms;
  }
  for (const segment of incoming) {
    const text = segment.text.trim();
    if (!text) continue;
    // A janela ao vivo recomeca alguns KB antes para achar o sincronismo ADTS.
    // Um trecho que comeca antes do fim ja gravado e essa sobreposicao: manter
    // duplicaria a mesma fala no texto e no checkpoint.
    if (segment.start_ms < lastEnd) continue;
    merged.push({ ...segment, text });
  }
  merged.sort((a, b) => a.start_ms - b.start_ms);
  return merged;
}

/**
 * Agrupa os trechos em paragrafos curtos para a tela. Uma pausa de fala ou o
 * limite de palavras fecha o paragrafo; a tela mostra so os ultimos.
 */
export function liveParagraphs(
  segments: readonly TranscriptSegment[],
  options: { max?: number; pauseMs?: number; maxWords?: number } = {},
): string[] {
  const max = options.max ?? 3;
  const pauseMs = options.pauseMs ?? 1200;
  const maxWords = options.maxWords ?? 28;
  const paragraphs: string[] = [];
  let current: string[] = [];
  let words = 0;
  let previousEnd = -1;

  const flush = () => {
    const text = current.join(' ').trim();
    if (text) paragraphs.push(text);
    current = [];
    words = 0;
  };

  for (const segment of segments) {
    const text = segment.text.trim();
    if (!text) continue;
    if (previousEnd >= 0 && segment.start_ms - previousEnd > pauseMs) flush();
    const added = text.split(/\s+/).filter(Boolean).length;
    if (words + added > maxWords && current.length > 0) flush();
    current.push(text);
    words += added;
    previousEnd = segment.end_ms;
  }
  flush();
  return paragraphs.slice(-max);
}
