import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { api } from "../api";
import { useWorkspaceIndex } from "./useWorkspaceIndex";
import type { Entry } from "../types";

vi.mock("../api", () => ({
  api: {
    listEntriesCached: vi.fn(),
    listEntries: vi.fn(),
    listTags: vi.fn(),
  },
}));

function entry(id: string, overrides: Partial<Entry> = {}): Entry {
  return {
    id,
    title: `Nota ${id}`,
    status: "ready",
    source: "text",
    notebook_id: "ideias",
    original_filename: "",
    content_type: "",
    size_bytes: 0,
    duration_seconds: 0,
    sha256: "",
    recorded_at: "2026-12-06T10:00:00Z",
    created_at: "2026-12-06T10:00:00Z",
    updated_at: "2026-12-06T10:00:00Z",
    tags: [],
    preview: "",
    archived: false,
    word_count: 45,
    ...overrides,
  } as Entry;
}

describe("useWorkspaceIndex", () => {
  beforeEach(() => {
    vi.mocked(api.listEntriesCached).mockReset();
    vi.mocked(api.listEntries).mockReset();
    vi.mocked(api.listTags).mockReset();
    vi.mocked(api.listEntriesCached).mockResolvedValue({ entries: [entry("n1")] });
    vi.mocked(api.listEntries).mockResolvedValue({ entries: [entry("n1")] });
    vi.mocked(api.listTags).mockResolvedValue({ tags: [] });
  });

  it("pede a contagem de palavras nas leituras de cache e de rede", async () => {
    const { result } = renderHook(() => useWorkspaceIndex(0));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(api.listEntriesCached).toHaveBeenCalledWith({
      limit: 200,
      exclude_books: true,
      include_words: true,
    });
    expect(api.listEntries).toHaveBeenCalledWith({
      exclude_books: true,
      include_words: true,
      limit: 200,
      cursor: undefined,
    });
    expect(result.current.entries[0]?.word_count).toBe(45);
  });

  it("le o acervo em paginas e junta cada uma no fim", async () => {
    vi.mocked(api.listEntries)
      .mockResolvedValueOnce({ entries: [entry("n1"), entry("n2")], next_cursor: "2" })
      .mockResolvedValueOnce({ entries: [entry("n3")] });

    const { result } = renderHook(() => useWorkspaceIndex(0));

    await waitFor(() => expect(result.current.entries).toHaveLength(3));

    expect(api.listEntries).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.listEntries).mock.calls[1]?.[0]).toMatchObject({ cursor: "2" });
    // A primeira pagina substitui o cache; a segunda entra depois dela.
    expect(result.current.entries.map((item) => item.id)).toEqual(["n1", "n2", "n3"]);
  });

  it("mantem o que ja chegou quando uma pagina falha", async () => {
    vi.mocked(api.listEntries)
      .mockResolvedValueOnce({ entries: [entry("n1")], next_cursor: "2" })
      .mockRejectedValueOnce(new Error("sem rede"));

    const { result } = renderHook(() => useWorkspaceIndex(0));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.entries.map((item) => item.id)).toEqual(["n1"]);
    expect(result.current.error).toBe("");
  });
});
