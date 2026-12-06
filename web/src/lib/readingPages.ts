/**
 * Paginacao do leitor por contagem de palavras.
 *
 * O livro nao tem numeros de pagina fixos: cada capitulo ocupa
 * `ceil(palavras / wordsPerPage)` paginas e o capitulo seguinte comeca logo
 * depois. A conta e deterministica para a mesma fonte e o mesmo tamanho de
 * pagina, entao o marcador de leitura pode guardar so o offset (0..1).
 */

export interface PageChapter {
  entryId: string;
  words: number;
}

export interface ChapterPages {
  start: Map<string, number>;
  total: number;
  wordsPerPage: number;
}

function sanitizeWordsPerPage(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.floor(value));
}

function sanitizeWords(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

export function chapterStartPages(
  chapters: PageChapter[],
  wordsPerPage: number,
): ChapterPages {
  const perPage = sanitizeWordsPerPage(wordsPerPage);
  const start = new Map<string, number>();
  let accumulated = 0;

  for (const chapter of chapters) {
    start.set(chapter.entryId, 1 + Math.floor(accumulated / perPage));
    accumulated += sanitizeWords(chapter.words);
  }

  return {
    start,
    total: Math.max(1, Math.ceil(accumulated / perPage)),
    wordsPerPage: perPage,
  };
}

export function pageAtOffset(
  pages: ChapterPages,
  entryId: string,
  offset: number,
  chapterWords: number,
): number {
  const startPage = pages.start.get(entryId);
  if (startPage === undefined) return 1;

  const perPage = sanitizeWordsPerPage(pages.wordsPerPage);
  const safeOffset = Number.isFinite(offset) ? Math.min(1, Math.max(0, offset)) : 0;
  const chapterPages = Math.max(1, Math.ceil(sanitizeWords(chapterWords) / perPage));
  const inside = Math.min(chapterPages - 1, Math.floor(safeOffset * chapterPages));

  return startPage + Math.max(0, inside);
}
