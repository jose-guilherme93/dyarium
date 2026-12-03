/**
 * Marcadores de leitura do livro. Ficam neste navegador, por livro, na ordem
 * em que foram criados; o capitulo guarda o id e a posicao relativa (0..1).
 * Nao e um dado do caderno: o mesmo livro em outro aparelho tem os seus.
 */
export interface Bookmark {
  id: string;
  chapterId: string;
  chapterTitle: string;
  /** Posicao dentro do capitulo, de 0 a 1. */
  offset: number;
  createdAt: string;
}

const PREFIX = "dyarium.bookmarks.v1";

function key(bookId: string): string {
  return `${PREFIX}.${bookId}`;
}

function isBookmark(value: unknown): value is Bookmark {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Bookmark>;
  return (
    typeof item.id === "string" &&
    typeof item.chapterId === "string" &&
    typeof item.chapterTitle === "string" &&
    typeof item.offset === "number" &&
    typeof item.createdAt === "string"
  );
}

export function readBookmarks(bookId: string): Bookmark[] {
  try {
    const raw = localStorage.getItem(key(bookId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isBookmark) : [];
  } catch {
    return [];
  }
}

function write(bookId: string, bookmarks: Bookmark[]): Bookmark[] {
  try {
    localStorage.setItem(key(bookId), JSON.stringify(bookmarks));
  } catch {
    // sem armazenamento: o marcador vale so para a sessao em memoria
  }
  return bookmarks;
}

export function addBookmark(
  bookId: string,
  input: { chapterId: string; chapterTitle: string; offset: number },
): Bookmark[] {
  const bookmark: Bookmark = {
    id: `bm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    offset: Math.max(0, Math.min(1, input.offset)),
    createdAt: new Date().toISOString(),
  };
  return write(bookId, [bookmark, ...readBookmarks(bookId)]);
}

export function removeBookmark(bookId: string, id: string): Bookmark[] {
  return write(
    bookId,
    readBookmarks(bookId).filter((bookmark) => bookmark.id !== id),
  );
}

export function bookmarksForChapter(bookmarks: Bookmark[], chapterId: string): Bookmark[] {
  return bookmarks.filter((bookmark) => bookmark.chapterId === chapterId);
}
