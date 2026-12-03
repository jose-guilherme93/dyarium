import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api";
import { importEpubAsBook } from "./epubImport";

vi.mock("../api", () => ({
  api: {
    createNotebook: vi.fn(),
    createEntry: vi.fn(),
    createNote: vi.fn(),
    deleteNotebook: vi.fn(),
  },
}));

const apiMock = vi.mocked(api);

const epub = {
  title: "A cidade",
  author: "Ana",
  chapters: [
    { title: "A praça", text: "O chão estava molhado." },
    { title: "A voz", text: "A pausa não entra na transcrição." },
  ],
};

describe("importEpubAsBook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("cria o livro e um capitulo por item do spine", async () => {
    apiMock.createNotebook.mockResolvedValue({ id: "nb_1", name: "A cidade" } as never);
    apiMock.createEntry
      .mockResolvedValueOnce({ id: "e1" } as never)
      .mockResolvedValueOnce({ id: "e2" } as never);
    apiMock.createNote.mockResolvedValue(null as never);

    const result = await importEpubAsBook(epub);

    expect(apiMock.createNotebook).toHaveBeenCalledWith({
      name: "A cidade",
      color: "",
      kind: "book",
      subtitle: "EPUB",
      author: "Ana",
      book_status: "done",
    });
    expect(apiMock.createEntry).toHaveBeenNthCalledWith(1, "A praça", null, "nb_1", "chapter");
    expect(apiMock.createEntry).toHaveBeenNthCalledWith(2, "A voz", null, "nb_1", "chapter");
    expect(apiMock.createNote).toHaveBeenNthCalledWith(1, "e1", "A praça", "O chão estava molhado.");
    expect(apiMock.createNote).toHaveBeenNthCalledWith(2, "e2", "A voz", "A pausa não entra na transcrição.");
    expect(result).toEqual({ notebookId: "nb_1", chapters: 2 });
  });

  it("remove o livro se um capitulo falhar no meio", async () => {
    apiMock.createNotebook.mockResolvedValue({ id: "nb_1", name: "A cidade" } as never);
    apiMock.createEntry.mockResolvedValue({ id: "e1" } as never);
    apiMock.createNote.mockRejectedValueOnce(new Error("quota"));
    apiMock.deleteNotebook.mockResolvedValue(undefined as never);

    await expect(importEpubAsBook(epub)).rejects.toThrow("quota");
    expect(apiMock.deleteNotebook).toHaveBeenCalledWith("nb_1");
  });
});
