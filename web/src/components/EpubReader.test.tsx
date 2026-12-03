import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { addBookmark } from "../lib/bookmarks";
import { addHighlight, readHighlights } from "../lib/highlights";
import type { BookExportInput, ExportChapter } from "../lib/bookExport";
import { DEFAULT_EXPORT_OPTIONS } from "../lib/bookExport";
import type { Entry, Notebook } from "../types";

const api = vi.hoisted(() => ({
  updateNotebook: vi.fn(async () => ({ status: "ok" })),
}));
vi.mock("../api", () => ({ api }));

import { EpubReader } from "./EpubReader";

const book: Notebook = {
  id: "book-epub",
  name: "A cidade",
  color: "",
  is_default: false,
  kind: "book",
  subtitle: "EPUB",
  author: "Ana",
  synopsis: "",
  language: "pt-BR",
  goal_words: 0,
  book_status: "done",
  entry_count: 4,
  chapter_count: 4,
  body_px: 18,
  body_font: "newsreader",
  body_leading: 160,
  has_cover: false,
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
};

function chapter(id: string, title: string, position: number): Entry {
  return {
    id,
    title,
    status: "ready",
    source: "text",
    original_filename: "",
    content_type: "",
    size_bytes: 0,
    duration_seconds: 0,
    sha256: "",
    recorded_at: null,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
    chapter_kind: "chapter",
    chapter_status: "draft",
    chapter_position: position,
    word_count: 10,
  };
}

const chapters: ExportChapter[] = [
  {
    entry: chapter("c1", "Um", 1),
    markdown: "Primeira frase do livro.\n\nSegunda frase do primeiro capítulo.",
    words: 9,
  },
  { entry: chapter("c2", "Dois", 2), markdown: "Texto do segundo capítulo.", words: 5 },
  { entry: chapter("c3", "Três", 3), markdown: "Texto do terceiro capítulo.", words: 5 },
  { entry: chapter("c4", "Quatro", 4), markdown: "Texto do quarto capítulo.", words: 5 },
];

const input: BookExportInput = { book, chapters, options: DEFAULT_EXPORT_OPTIONS };

function setup(overrides: Partial<Parameters<typeof EpubReader>[0]> = {}) {
  const props = {
    input,
    onClose: vi.fn(),
    onChanged: vi.fn(),
    ...overrides,
  };
  const view = render(<EpubReader {...props} />);
  return { props, ...view };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("EpubReader", () => {
  it("abre no primeiro capítulo, mostra livro, autor e o sumário", () => {
    setup();

    expect(screen.getByRole("dialog", { name: "Ler A cidade" })).toBeInTheDocument();
    expect(screen.getAllByText("A cidade").length).toBeGreaterThan(0);
    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(screen.getByText(/Capítulo 1/)).toBeInTheDocument();
    expect(screen.getByText("Primeira frase do livro.")).toBeInTheDocument();
    expect(
      screen.getByRole("complementary", { name: "Sumário do livro" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Um, página 1" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Editar/ })).not.toBeInTheDocument();
  });

  it("vira a página e o rótulo do pager muda", () => {
    const { container } = setup();
    const label = () => container.querySelector(".ep-pager-label")?.textContent;

    const first = label();
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));

    expect(label()).not.toBe(first);
    expect(screen.getByText("Texto do segundo capítulo.")).toBeInTheDocument();
  });

  it("vira a página clicando nas laterais de fora", () => {
    const { container } = setup();
    const label = () => container.querySelector(".ep-pager-label")?.textContent;
    const first = label();

    fireEvent.click(screen.getByRole("button", { name: "Avançar página (lado direito)" }));
    expect(label()).not.toBe(first);

    fireEvent.click(screen.getByRole("button", { name: "Voltar página (lado esquerdo)" }));
    expect(label()).toBe(first);
  });

  it("vira a página clicando no vazio ao lado das folhas", () => {
    const { container } = setup();
    const inner = container.querySelector(".ep-stage-inner") as HTMLElement;
    inner.getBoundingClientRect = () =>
      ({ left: 0, width: 1000, top: 0, height: 600, right: 1000, bottom: 600, x: 0, y: 0 }) as DOMRect;
    const label = () => container.querySelector(".ep-pager-label")?.textContent;
    const first = label();

    fireEvent.click(inner, { clientX: 900 });
    expect(label()).not.toBe(first);

    fireEvent.click(inner, { clientX: 100 });
    expect(label()).toBe(first);
  });

  it("recolhe e reabre o sumário", () => {
    const toc = () =>
      screen.queryByRole("complementary", { name: "Sumário do livro" });

    setup();
    expect(toc()).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Minimizar sumário" }));
    expect(toc()).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Alternar sumário" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    fireEvent.click(screen.getByRole("button", { name: "Alternar sumário" }));
    expect(toc()).toBeInTheDocument();
  });

  it("muda o tamanho da letra com Ctrl mais roda", async () => {
    const { container } = setup();
    const stage = container.querySelector(".ep-stage") as HTMLElement;
    const size = () => container.querySelector(".ep-zoom-value")?.textContent;

    expect(size()).toBe("18 px");
    fireEvent.wheel(stage, { ctrlKey: true, deltaY: -120 });
    expect(size()).toBe("19 px");
    await waitFor(
      () =>
        expect(api.updateNotebook).toHaveBeenCalledWith("book-epub", {
          body_px: 19,
          body_font: "newsreader",
          body_leading: 160,
        }),
      { timeout: 2000 },
    );
  });

  it("salva tamanho e fonte com debounce", async () => {
    setup();

    fireEvent.click(screen.getByRole("button", { name: "Tamanho e fonte" }));
    fireEvent.click(screen.getByRole("button", { name: "Aumentar letra" }));

    await waitFor(
      () =>
        expect(api.updateNotebook).toHaveBeenCalledWith("book-epub", {
          body_px: 19,
          body_font: "newsreader",
          body_leading: 160,
        }),
      { timeout: 2000 },
    );
  });

  it("abre o painel do livro e escolhe uma página", () => {
    setup();

    fireEvent.click(screen.getByRole("button", { name: "Painel do livro" }));
    expect(
      screen.getByRole("complementary", { name: "Painel do livro" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Páginas")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "1 página" }));
    expect(localStorage.getItem("dyarium.book.book-epub.pagemode")).toBe("single");

    fireEvent.click(screen.getByRole("button", { name: "Fechar painel" }));
    expect(
      screen.queryByRole("complementary", { name: "Painel do livro" }),
    ).not.toBeInTheDocument();
  });

  it("mantém duas páginas como padrão e aceita a volta", () => {
    const original = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });

    try {
      setup();
      fireEvent.click(screen.getByRole("button", { name: "Painel do livro" }));
      expect(screen.getByRole("button", { name: "2 páginas" })).toHaveClass("is-on");

      fireEvent.click(screen.getByRole("button", { name: "1 página" }));
      expect(screen.getByRole("button", { name: "1 página" })).toHaveClass("is-on");

      fireEvent.click(screen.getByRole("button", { name: "2 páginas" }));
      expect(localStorage.getItem("dyarium.book.book-epub.pagemode")).toBe("spread");
    } finally {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: original,
      });
    }
  });

  it("muda a entrelinha e persiste", async () => {
    setup();

    fireEvent.click(screen.getByRole("button", { name: "Painel do livro" }));
    fireEvent.click(screen.getByRole("button", { name: "1,8" }));

    await waitFor(
      () =>
        expect(api.updateNotebook).toHaveBeenCalledWith("book-epub", {
          body_px: 18,
          body_font: "newsreader",
          body_leading: 180,
        }),
      { timeout: 2000 },
    );
  });

  it("marca uma citação a partir da seleção", async () => {
    const { container } = setup();
    const flow = container.querySelector(".epub-flow") as HTMLElement;

    await waitFor(() => expect(flow.querySelector("p")).not.toBeNull());
    const paragraph = flow.querySelector("p") as HTMLElement;
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);

    fireEvent.mouseUp(flow);

    const item = await screen.findByRole("menuitem", { name: /Marcar citação/ });
    fireEvent.mouseDown(item);
    fireEvent.click(item);

    const stored = readHighlights("book-epub");
    expect(stored).toHaveLength(1);
    expect(stored[0].chapterId).toBe("c1");
    expect(stored[0].quote).toBe("Primeira frase do livro.");
  });

  it("lista marcadores e citações no sumário", () => {
    addBookmark("book-epub", {
      chapterId: "c1",
      chapterTitle: "Um",
      offset: 0.5,
    });
    addHighlight("book-epub", {
      chapterId: "c2",
      chapterTitle: "Dois",
      quote: "Um trecho marcado",
      start: 0,
      length: 5,
    });

    setup();

    fireEvent.click(screen.getByRole("tab", { name: /Marcadores/ }));
    expect(screen.getByRole("button", { name: "Um, página 1" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Citações/ }));
    expect(screen.getByText("Um trecho marcado")).toBeInTheDocument();
  });
});
