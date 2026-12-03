import { describe, expect, it } from "vitest";

import { chapterStartPages, pageAtOffset } from "./readingPages";

describe("readingPages", () => {
  it("distribui os capitulos em paginas pela contagem de palavras", () => {
    const pages = chapterStartPages(
      [
        { entryId: "a", words: 300 },
        { entryId: "b", words: 300 },
        { entryId: "c", words: 100 },
      ],
      100,
    );

    expect(pages.start.get("a")).toBe(1);
    expect(pages.start.get("b")).toBe(4);
    expect(pages.start.get("c")).toBe(7);
    expect(pages.total).toBe(7);
    expect(pages.wordsPerPage).toBe(100);
  });

  it("sanea wordsPerPage para pelo menos uma palavra por pagina", () => {
    const pages = chapterStartPages([{ entryId: "a", words: 0 }], 0);

    expect(pages.wordsPerPage).toBe(1);
    expect(pages.start.get("a")).toBe(1);
    expect(pages.total).toBe(1);
  });

  it("devolve a pagina do offset dentro do capitulo", () => {
    const pages = chapterStartPages(
      [
        { entryId: "a", words: 300 },
        { entryId: "b", words: 300 },
      ],
      100,
    );

    expect(pageAtOffset(pages, "a", 0, 300)).toBe(1);
    expect(pageAtOffset(pages, "b", 0.5, 300)).toBe(5);
    expect(pageAtOffset(pages, "a", 1, 300)).toBe(3);
  });

  it("devolve a primeira pagina quando o capitulo nao existe", () => {
    const pages = chapterStartPages([{ entryId: "a", words: 100 }], 100);

    expect(pageAtOffset(pages, "ausente", 0.5, 300)).toBe(1);
  });

  it("limita o offset entre 0 e 1", () => {
    const pages = chapterStartPages([{ entryId: "a", words: 300 }], 100);

    expect(pageAtOffset(pages, "a", -1, 300)).toBe(1);
    expect(pageAtOffset(pages, "a", 2, 300)).toBe(3);
  });

  it("trata capitulo sem palavras como uma pagina", () => {
    const pages = chapterStartPages([{ entryId: "a", words: 0 }], 100);

    expect(pages.start.get("a")).toBe(1);
    expect(pageAtOffset(pages, "a", 0.5, 0)).toBe(1);
    expect(pages.total).toBe(1);
  });
});
