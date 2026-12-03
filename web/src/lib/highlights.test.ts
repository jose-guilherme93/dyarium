import { beforeEach, describe, expect, it } from "vitest";

import {
  addHighlight,
  applyHighlights,
  highlightsForChapter,
  readHighlights,
  removeHighlight,
  textOffset,
  wrapRange,
  type Highlight,
} from "./highlights";

function rootWith(parts: string[]): HTMLElement {
  const root = document.createElement("div");
  for (const text of parts) {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    root.appendChild(paragraph);
  }
  document.body.appendChild(root);
  return root;
}

describe("highlights", () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
  });

  it("guarda, lista e remove por livro", () => {
    const [first] = addHighlight("livro-a", {
      chapterId: "c1",
      chapterTitle: "Um",
      quote: "trecho",
      start: 2,
      length: 5,
    });
    addHighlight("livro-a", {
      chapterId: "c2",
      chapterTitle: "Dois",
      quote: "outro",
      start: 0,
      length: 5,
    });
    addHighlight("livro-b", {
      chapterId: "c1",
      chapterTitle: "Outro",
      quote: "mais",
      start: 1,
      length: 4,
    });

    expect(first.id).toMatch(/^hl_/);
    expect(first.color).toBe("yellow");
    expect(first.createdAt).toMatch(/T/);
    expect(readHighlights("livro-a")).toHaveLength(2);
    expect(readHighlights("livro-a")[0].chapterId).toBe("c2");
    expect(readHighlights("livro-b")).toHaveLength(1);

    removeHighlight("livro-a", first.id);
    expect(readHighlights("livro-a").map((item) => item.id)).not.toContain(first.id);
    expect(readHighlights("livro-a")).toHaveLength(1);
  });

  it("descarta entrada corrompida e invalida", () => {
    localStorage.setItem("dyarium.highlights.v1.livro", "{nao e json");
    expect(readHighlights("livro")).toEqual([]);

    const valid = {
      id: "hl_1",
      chapterId: "c1",
      chapterTitle: "Um",
      quote: "trecho",
      start: 0,
      length: 4,
      color: "yellow",
      createdAt: new Date().toISOString(),
    };
    localStorage.setItem(
      "dyarium.highlights.v1.livro",
      JSON.stringify([
        valid,
        null,
        { id: 1 },
        { ...valid, color: "red" },
        { ...valid, start: -1 },
        { ...valid, length: 0 },
        { ...valid, quote: 3 },
      ]),
    );

    const stored = readHighlights("livro");
    expect(stored).toHaveLength(1);
    expect(stored[0]).toEqual(valid);
  });

  it("filtra por capitulo", () => {
    addHighlight("livro", { chapterId: "c1", chapterTitle: "Um", quote: "a", start: 0, length: 1 });
    addHighlight("livro", { chapterId: "c2", chapterTitle: "Dois", quote: "b", start: 0, length: 1 });
    addHighlight("livro", { chapterId: "c1", chapterTitle: "Um", quote: "c", start: 5, length: 1 });

    const list = readHighlights("livro");
    expect(highlightsForChapter(list, "c1")).toHaveLength(2);
    expect(highlightsForChapter(list, "c2")).toHaveLength(1);
    expect(highlightsForChapter(list, "ausente")).toEqual([]);
  });

  it("calcula o deslocamento de texto dentro de paragrafos", () => {
    const root = rootWith(["Um dois", "Tres quatro"]);
    const second = root.children[1];
    const text = second.firstChild;
    expect(text).not.toBeNull();

    expect(textOffset(root, text as Node, 0)).toBe(7);
    expect(textOffset(root, text as Node, 4)).toBe(11);

    const outside = document.createTextNode("fora");
    expect(textOffset(root, outside, 0)).toBe(-1);
  });

  it("envolve um trecho sem perder o texto", () => {
    const root = rootWith(["Um dois tres"]);

    const mark = wrapRange(root, 3, 4, "destacado");
    expect(mark).not.toBeNull();
    expect(mark?.tagName).toBe("MARK");
    expect(mark?.className).toBe("destacado");
    expect(mark?.textContent).toBe("dois");
    expect(root.textContent).toBe("Um dois tres");

    expect(wrapRange(root, 100, 5)).toBeNull();
    expect(wrapRange(root, 0, 0)).toBeNull();
  });

  it("separa o destaque por paragrafo quando cruza blocos", () => {
    const root = rootWith(["Um dois", "Tres quatro"]);

    wrapRange(root, 3, 8, "destacado");

    const marks = root.querySelectorAll("mark.destacado");
    expect(marks).toHaveLength(2);
    expect(Array.from(marks, (mark) => mark.textContent)).toEqual(["dois", "Tres"]);
    expect(root.innerHTML).not.toContain("<mark class=\"destacado\"><p>");
    expect(root.textContent).toBe("Um doisTres quatro");
  });

  it("usa a classe padrao ao envolver", () => {
    const root = rootWith(["trecho"]);
    const mark = wrapRange(root, 0, 3);

    expect(mark?.className).toBe("br-cite");
    expect(root.textContent).toBe("trecho");
  });

  it("aplica as marcas do capitulo", () => {
    const root = rootWith(["Alpha beta gamma"]);
    const createdAt = new Date().toISOString();
    const highlights: Highlight[] = [
      {
        id: "h1",
        chapterId: "c1",
        chapterTitle: "Um",
        quote: "Alpha",
        start: 0,
        length: 5,
        color: "yellow",
        createdAt,
      },
      {
        id: "h2",
        chapterId: "c1",
        chapterTitle: "Um",
        quote: "gamma",
        start: 11,
        length: 5,
        color: "yellow",
        createdAt,
      },
    ];

    applyHighlights(root, highlights);

    const marks = root.querySelectorAll("mark.br-cite");
    expect(marks).toHaveLength(2);
    expect(Array.from(marks, (mark) => mark.textContent)).toEqual(["Alpha", "gamma"]);
    expect(root.textContent).toBe("Alpha beta gamma");
  });
});
