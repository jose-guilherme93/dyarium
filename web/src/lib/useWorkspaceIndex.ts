import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { noteDate } from "./noteOrder";
import type { Entry, Tag } from "../types";

/** Duas notas mais recentes por caderno, como a arvore mostra. */
const RECENT_PER_NOTEBOOK = 2;

/** Data da nota em milissegundos; data ilegivel vai para o fim. */
function timeOf(entry: Entry): number {
  const time = new Date(noteDate(entry)).getTime();
  return Number.isNaN(time) ? 0 : time;
}

export interface WorkspaceIndex {
  /** Entradas do diario, sem os livros, da mais recente para a mais antiga. */
  entries: Entry[];
  /** Tags do servidor, com a contagem que ele devolve. */
  tags: Tag[];
  loading: boolean;
  error: string;
  entryCount: number;
  countByNotebook: Map<string, number>;
  recentByNotebook: Map<string, Entry[]>;
  /** Data da nota mais recente, em ISO; vazia quando nao ha nota. */
  lastNoteDate: string;
}

/**
 * Indice unico do workspace: uma leitura de entradas e tags serve a arvore, a
 * pagina do caderno e as visoes. O cache aparece primeiro e a leitura completa
 * substitui depois, como na lista antiga. Falha nao vira lista vazia: a tela
 * guarda o ultimo retrato e o erro fica silencioso. Atualiza com `refreshKey`.
 */
export function useWorkspaceIndex(refreshKey: number): WorkspaceIndex {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const seq = useRef(0);

  useEffect(() => {
    const atual = ++seq.current;
    const vivo = () => atual === seq.current;

    void (async () => {
      let cached: { entries: Entry[] } | null | undefined;
      try {
        cached = await api.listEntriesCached({
          limit: 1000,
          exclude_books: true,
          include_words: true,
        });
        if (cached && vivo()) {
          setEntries(cached.entries ?? []);
          setLoading(false);
        }
      } catch {
        // sem cache: a leitura completa decide
      }

      try {
        const [result, tagResult] = await Promise.all([
          api.listAllEntries({ exclude_books: true, include_words: true }),
          api.listTags().catch(() => ({ tags: [] as Tag[] })),
        ]);
        if (!vivo()) return;
        setEntries(result.entries ?? []);
        setTags(tagResult.tags ?? []);
        setError("");
      } catch (err) {
        if (!vivo()) return;
        if (!cached) {
          // A tela nunca diz "nenhuma nota" por falha de leitura; o erro e
          // exposto para quem quiser mostrar uma linha discreta.
          setError(err instanceof Error ? err.message : "falha ao carregar");
        }
      } finally {
        if (vivo()) setLoading(false);
      }
    })();
  }, [refreshKey]);

  const sorted = useMemo(
    () => [...entries].sort((a, b) => timeOf(b) - timeOf(a)),
    [entries],
  );

  const countByNotebook = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of sorted) {
      const id = entry.notebook_id ?? "";
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }, [sorted]);

  const recentByNotebook = useMemo(() => {
    const recent = new Map<string, Entry[]>();
    for (const entry of sorted) {
      const id = entry.notebook_id ?? "";
      const list = recent.get(id) ?? [];
      if (list.length >= RECENT_PER_NOTEBOOK) continue;
      list.push(entry);
      recent.set(id, list);
    }
    return recent;
  }, [sorted]);

  const lastNoteDate = sorted.length > 0 ? noteDate(sorted[0]) : "";

  return {
    entries: sorted,
    tags,
    loading,
    error,
    entryCount: sorted.length,
    countByNotebook,
    recentByNotebook,
    lastNoteDate,
  };
}

export default useWorkspaceIndex;
