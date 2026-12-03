/**
 * Destaques de leitura do livro. Ficam neste navegador, por livro, e guardam o
 * trecho destacado e a posicao em caracteres dentro do texto montado do
 * capitulo. Nao e um dado do caderno: o mesmo livro em outro aparelho tem os
 * seus.
 */

export type HighlightColor = "yellow";

export interface Highlight {
  id: string;
  chapterId: string;
  chapterTitle: string;
  quote: string;
  start: number;
  length: number;
  color: HighlightColor;
  createdAt: string;
}

const PREFIX = "dyarium.highlights.v1";

function key(bookId: string): string {
  return `${PREFIX}.${bookId}`;
}

function isHighlightColor(value: unknown): value is HighlightColor {
  return value === "yellow";
}

function isHighlight(value: unknown): value is Highlight {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Highlight>;
  return (
    typeof item.id === "string" &&
    typeof item.chapterId === "string" &&
    typeof item.chapterTitle === "string" &&
    typeof item.quote === "string" &&
    typeof item.start === "number" &&
    Number.isFinite(item.start) &&
    item.start >= 0 &&
    typeof item.length === "number" &&
    Number.isFinite(item.length) &&
    item.length > 0 &&
    isHighlightColor(item.color) &&
    typeof item.createdAt === "string"
  );
}

export function readHighlights(bookId: string): Highlight[] {
  try {
    const raw = localStorage.getItem(key(bookId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isHighlight) : [];
  } catch {
    return [];
  }
}

function write(bookId: string, highlights: Highlight[]): Highlight[] {
  try {
    localStorage.setItem(key(bookId), JSON.stringify(highlights));
  } catch {
    // sem armazenamento: o destaque vale so para a sessao em memoria
  }
  return highlights;
}

export function addHighlight(
  bookId: string,
  input: {
    chapterId: string;
    chapterTitle: string;
    quote: string;
    start: number;
    length: number;
    color?: HighlightColor;
  },
): Highlight[] {
  const highlight: Highlight = {
    id: `hl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    quote: input.quote,
    start: Number.isFinite(input.start) ? Math.max(0, Math.floor(input.start)) : 0,
    length: Number.isFinite(input.length) ? Math.max(1, Math.floor(input.length)) : 1,
    color: input.color ?? "yellow",
    createdAt: new Date().toISOString(),
  };

  return write(bookId, [highlight, ...readHighlights(bookId)]);
}

export function removeHighlight(bookId: string, id: string): Highlight[] {
  return write(
    bookId,
    readHighlights(bookId).filter((highlight) => highlight.id !== id),
  );
}

export function highlightsForChapter(
  highlights: Highlight[],
  chapterId: string,
): Highlight[] {
  return highlights.filter((highlight) => highlight.chapterId === chapterId);
}

export function textOffset(root: Node, node: Node, offset: number): number {
  if (!root.contains(node)) return -1;

  const range = document.createRange();
  range.setStart(root, 0);

  try {
    if (node.nodeType === Node.TEXT_NODE) {
      const length = node.textContent?.length ?? 0;
      const safeOffset = Number.isFinite(offset)
        ? Math.min(length, Math.max(0, Math.floor(offset)))
        : 0;
      range.setEnd(node, safeOffset);
    } else {
      const length = node.childNodes.length;
      const safeOffset = Number.isFinite(offset)
        ? Math.min(length, Math.max(0, Math.floor(offset)))
        : 0;
      range.setEnd(node, safeOffset);
    }
  } catch {
    return -1;
  }

  return range.toString().length;
}

interface TextSegment {
  node: Text;
  from: number;
  to: number;
}

/** Trechos de texto que o intervalo [start, end) cobre, um por no de texto. */
function textSegments(root: Node, start: number, end: number): TextSegment[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const segments: TextSegment[] = [];
  let accumulated = 0;
  let current = walker.nextNode();

  while (current) {
    const text = current as Text;
    const length = text.data.length;
    const from = Math.max(start, accumulated);
    const to = Math.min(end, accumulated + length);

    if (to > from) {
      segments.push({ node: text, from: from - accumulated, to: to - accumulated });
    }

    accumulated += length;
    if (accumulated >= end) break;
    current = walker.nextNode();
  }

  return segments;
}

/**
 * Envolve o intervalo em uma ou mais marcas. Um destaque que atravessa
 * paragrafos vira uma marca por trecho: envolver blocos dentro de `<mark>`
 * gera HTML invalido e o navegador reescreve o texto.
 */
export function wrapRange(
  root: HTMLElement,
  start: number,
  length: number,
  className?: string,
): HTMLElement | null {
  const safeStart = Number.isFinite(start) ? Math.max(0, Math.floor(start)) : 0;
  const safeLength = Number.isFinite(length) ? Math.floor(length) : 0;
  if (safeLength < 1) return null;

  const total = root.textContent?.length ?? 0;
  if (safeStart >= total) return null;

  const end = Math.min(total, safeStart + safeLength);
  if (end <= safeStart) return null;

  const segments = textSegments(root, safeStart, end);
  if (segments.length === 0) return null;

  let first: HTMLElement | null = null;

  // De tras para frente: dividir um no nao invalida os trechos anteriores.
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const segment = segments[index];
    let target = segment.node;

    if (segment.from > 0) {
      target = target.splitText(segment.from);
    }
    const size = segment.to - segment.from;
    if (size < target.data.length) {
      target.splitText(size);
    }

    const mark = document.createElement("mark");
    mark.className = className ?? "br-cite";
    target.parentNode?.insertBefore(mark, target);
    mark.appendChild(target);

    if (index === 0) first = mark;
  }

  return first;
}

export function applyHighlights(root: HTMLElement, highlights: Highlight[]): void {
  const ordered = [...highlights].sort((a, b) => a.start - b.start);
  for (const highlight of ordered) {
    wrapRange(root, highlight.start, highlight.length);
  }
}
