import { describe, expect, it } from "vitest";

import {
  buildPageIndex,
  globalPage,
  pageForRatio,
  ratioForPage,
} from "./epubPagination";

describe("epubPagination", () => {
  it("monta inicios e a lista plana de paginas", () => {
    const index = buildPageIndex([2, 1, 3]);

    expect(index.starts).toEqual([1, 3, 4]);
    expect(index.total).toBe(6);
    expect(index.refs).toEqual([
      { chapterIndex: 0, pageInChapter: 0 },
      { chapterIndex: 0, pageInChapter: 1 },
      { chapterIndex: 1, pageInChapter: 0 },
      { chapterIndex: 2, pageInChapter: 0 },
      { chapterIndex: 2, pageInChapter: 1 },
      { chapterIndex: 2, pageInChapter: 2 },
    ]);
  });

  it("converte capitulo e pagina para o indice global", () => {
    const index = buildPageIndex([2, 1, 3]);

    expect(globalPage(index, 0, 0)).toBe(0);
    expect(globalPage(index, 0, 1)).toBe(1);
    expect(globalPage(index, 1, 0)).toBe(2);
    expect(globalPage(index, 2, 2)).toBe(5);
  });

  it("limita capitulo e pagina invalidos", () => {
    const index = buildPageIndex([2, 1]);

    expect(globalPage(index, 1, 9)).toBe(2);
    expect(globalPage(index, 9, 0)).toBe(0);
    expect(globalPage(index, 0, -4)).toBe(0);
  });

  it("converte fracao em pagina e volta", () => {
    expect(pageForRatio(5, 0)).toBe(0);
    expect(pageForRatio(5, 0.37)).toBe(1);
    expect(pageForRatio(5, 0.5)).toBe(2);
    expect(pageForRatio(5, 1)).toBe(4);
    expect(pageForRatio(1, 1)).toBe(0);

    expect(ratioForPage(5, 0)).toBe(0);
    expect(ratioForPage(5, 2)).toBe(0.5);
    expect(ratioForPage(5, 4)).toBe(1);
    expect(ratioForPage(1, 0)).toBe(0);
  });

  it("saneia contagens invalidas", () => {
    const index = buildPageIndex([0, -3, Number.NaN, 2]);
    expect(index.counts).toEqual([1, 1, 1, 2]);
    expect(index.total).toBe(5);
  });
});
