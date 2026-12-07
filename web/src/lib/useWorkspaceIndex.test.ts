import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { api } from "../api";
import { useWorkspaceIndex } from "./useWorkspaceIndex";
import type { Entry } from "../types";

vi.mock("../api", () => ({
  api: {
    listEntriesCached: vi.fn(),
    listAllEntries: vi.fn(),
    listTags: vi.fn(),
  },
}));

const ENTRY = {
  id: "n1",
  title: "Planejamento",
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
} as Entry;

describe("useWorkspaceIndex", () => {
  beforeEach(() => {
    vi.mocked(api.listEntriesCached).mockReset();
    vi.mocked(api.listAllEntries).mockReset();
    vi.mocked(api.listTags).mockReset();
    vi.mocked(api.listEntriesCached).mockResolvedValue({ entries: [ENTRY] });
    vi.mocked(api.listAllEntries).mockResolvedValue({ entries: [ENTRY] });
    vi.mocked(api.listTags).mockResolvedValue({ tags: [] });
  });

  it("pede a contagem de palavras nas leituras de cache e de rede", async () => {
    const { result } = renderHook(() => useWorkspaceIndex(0));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(api.listEntriesCached).toHaveBeenCalledWith({
      limit: 1000,
      exclude_books: true,
      include_words: true,
    });
    expect(api.listAllEntries).toHaveBeenCalledWith({
      exclude_books: true,
      include_words: true,
    });
    expect(result.current.entries[0]?.word_count).toBe(45);
  });
});
