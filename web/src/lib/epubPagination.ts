/**
 * Indice de paginas da leitura: cada capitulo ocupa `count` paginas e a lista
 * plana e a ordem em que o leitor vira. A conta e pura para o teste e para a
 * tela usar o mesmo resultado.
 */

export interface PageRef {
  chapterIndex: number;
  pageInChapter: number;
}

export interface PageIndex {
  counts: number[];
  starts: number[];
  refs: PageRef[];
  total: number;
}

function sanitizeCount(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.floor(value));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function buildPageIndex(counts: number[]): PageIndex {
  const safe = counts.map(sanitizeCount);
  const starts: number[] = [];
  const refs: PageRef[] = [];
  let page = 0;

  safe.forEach((count, chapterIndex) => {
    starts.push(page + 1);
    for (let pageInChapter = 0; pageInChapter < count; pageInChapter += 1) {
      refs.push({ chapterIndex, pageInChapter });
      page += 1;
    }
  });

  return { counts: safe, starts, refs, total: page };
}

/** Indice global (0-based) de uma pagina dentro de um capitulo. */
export function globalPage(
  index: PageIndex,
  chapterIndex: number,
  pageInChapter: number,
): number {
  const start = index.starts[chapterIndex];
  const count = index.counts[chapterIndex];
  if (start === undefined || count === undefined) return 0;
  return start - 1 + clamp(Math.floor(pageInChapter), 0, count - 1);
}

/** Pagina (0-based) que contem uma fracao 0..1 do capitulo. */
export function pageForRatio(count: number, ratio: number): number {
  const safeCount = sanitizeCount(count);
  const safeRatio = Number.isFinite(ratio) ? clamp(ratio, 0, 1) : 0;
  return clamp(Math.floor(safeRatio * safeCount), 0, safeCount - 1);
}

/** Fracao 0..1 da pagina dentro do capitulo, para guardar a posicao. */
export function ratioForPage(count: number, pageInChapter: number): number {
  const safeCount = sanitizeCount(count);
  if (safeCount <= 1) return 0;
  return clamp(Math.floor(pageInChapter), 0, safeCount - 1) / (safeCount - 1);
}
