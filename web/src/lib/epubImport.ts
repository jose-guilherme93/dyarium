import { api } from "../api";
import type { ParsedEpub } from "./epub";

export interface EpubImportResult {
  notebookId: string;
  chapters: number;
}

/**
 * Um EPUB vira um livro de leitura: um caderno `kind=book` com um capitulo
 * por item do spine. O texto entra como nota do capitulo, no mesmo editor do
 * livro. Em falha no meio, o caderno recem-criado e removido para nao deixar
 * um livro pela metade na estante.
 */
export async function importEpubAsBook(epub: ParsedEpub): Promise<EpubImportResult> {
  const notebook = await api.createNotebook({
    name: epub.title,
    color: "",
    kind: "book",
    subtitle: "EPUB",
    author: epub.author,
    book_status: "done",
  });

  let chapters = 0;
  try {
    for (const [index, chapter] of epub.chapters.entries()) {
      const title = chapter.title || `Capitulo ${index + 1}`;
      const entry = await api.createEntry(title, null, notebook.id, "chapter");
      await api.createNote(entry.id, title, chapter.text);
      chapters += 1;
    }
  } catch (err) {
    await api.deleteNotebook(notebook.id).catch(() => undefined);
    throw err;
  }

  return { notebookId: notebook.id, chapters };
}
