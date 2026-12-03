import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { BookExportInput, ExportChapter } from "../lib/bookExport";
import { DEFAULT_EXPORT_OPTIONS } from "../lib/bookExport";
import { readBookmarks } from "../lib/bookmarks";
import type { Entry, Notebook } from "../types";

const api = vi.hoisted(() => ({ updateNotebook: vi.fn(async () => ({ status: "ok" })) }));
vi.mock("../api", () => ({ api }));

import { BookReader } from "./BookReader";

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
  entry_count: 2,
  chapter_count: 2,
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
];

const input: BookExportInput = { book, chapters, options: DEFAULT_EXPORT_OPTIONS };

function setup(overrides: Partial<Parameters<typeof BookReader>[0]> = {}) {
  const props = {
    open: true,
    input,
    onClose: vi.fn(),
    onEditChapter: vi.fn(),
    onChanged: vi.fn(),
    ...overrides,
  };
  render(<BookReader {...props} />);
  return props;
}

describe("BookReader", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("abre no primeiro capítulo, mostra o texto inteiro e navega", () => {
    setup();
    expect(screen.getByText("Primeira frase do livro.")).toBeInTheDocument();
    expect(screen.getByText("Segunda frase do primeiro capítulo.")).toBeInTheDocument();
    expect(screen.getByText("Capítulo 1 de 2")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Próximo →" }));
    expect(screen.getByText("Texto do segundo capítulo.")).toBeInTheDocument();
    expect(screen.getByText("Capítulo 2 de 2")).toBeInTheDocument();
  });

  it("aumenta a letra e troca a fonte salvando no livro", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Tamanho e fonte" }));
    fireEvent.click(screen.getByRole("button", { name: "Aumentar letra" }));
    await waitFor(() =>
      expect(api.updateNotebook).toHaveBeenCalledWith("book-epub", {
        body_px: 19,
        body_font: "newsreader",
      }),
    );

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "literata" } });
    await waitFor(() =>
      expect(api.updateNotebook).toHaveBeenLastCalledWith("book-epub", {
        body_px: 19,
        body_font: "literata",
      }),
    );
  });

  it("marca, lista e remove um marcador do capítulo", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Marcar" }));
    const marks = readBookmarks("book-epub");
    expect(marks).toHaveLength(1);
    expect(marks[0].chapterId).toBe("c1");

    fireEvent.click(screen.getByRole("button", { name: /Marcadores/ }));
    expect(screen.getByRole("button", { name: "Um0%" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remover marcador de Um" }));
    expect(readBookmarks("book-epub")).toHaveLength(0);
  });

  it("abre o editor pelo botão Editar", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    expect(props.onEditChapter).toHaveBeenCalledWith("c1");
  });
});
