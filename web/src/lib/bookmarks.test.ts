import { beforeEach, describe, expect, it } from "vitest";

import {
  addBookmark,
  bookmarksForChapter,
  readBookmarks,
  removeBookmark,
} from "./bookmarks";

describe("bookmarks", () => {
  beforeEach(() => localStorage.clear());

  it("guarda, lista e remove por livro", () => {
    addBookmark("livro-a", { chapterId: "c1", chapterTitle: "Um", offset: 0.25 });
    addBookmark("livro-a", { chapterId: "c2", chapterTitle: "Dois", offset: 0.9 });
    addBookmark("livro-b", { chapterId: "c1", chapterTitle: "Outro", offset: 0.1 });

    expect(readBookmarks("livro-a")).toHaveLength(2);
    expect(readBookmarks("livro-b")).toHaveLength(1);
    expect(bookmarksForChapter(readBookmarks("livro-a"), "c2")).toHaveLength(1);

    const [first] = readBookmarks("livro-a");
    removeBookmark("livro-a", first.id);
    expect(readBookmarks("livro-a")).toHaveLength(1);
  });

  it("limita o offset e ignora entrada corrompida", () => {
    addBookmark("livro", { chapterId: "c1", chapterTitle: "Um", offset: 4 });
    expect(readBookmarks("livro")[0].offset).toBe(1);

    localStorage.setItem("dyarium.bookmarks.v1.livro", "{nao e json");
    expect(readBookmarks("livro")).toEqual([]);
  });
});
