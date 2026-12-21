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

/** Tamanho de uma pagina do indice. O servidor ja pagina por cursor. */
const PAGE = 200;

/**
 * Indice unico do workspace: uma leitura de entradas e tags serve a arvore, a
 * pagina do caderno e as visoes. O cache aparece primeiro e a leitura completa
 * substitui depois, como na lista antiga. Falha nao vira lista vazia: a tela
 * guarda o ultimo retrato e o erro fica silencioso. Atualiza com `refreshKey`.
 *
 * A leitura vem em paginas: a primeira pinta a tela e as seguintes chegam em
 * sequencia, cedendo o quadro entre uma e outra. Com milhares de notas o app
 * abre com a primeira pagina em vez de esperar o acervo inteiro.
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
          limit: PAGE,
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

      const tagRead = api.listTags().catch(() => ({ tags: [] as Tag[] }));

      try {
        let cursor: string | undefined;
        let primeira = true;
        do {
          const result = await api.listEntries({
            exclude_books: true,
            include_words: true,
            limit: PAGE,
            cursor,
          });
          if (!vivo()) return;
          const page = result.entries ?? [];
          // A primeira pagina substitui o cache; as demais entram no fim. O
          // valor e fixado agora: o updater pode rodar depois do laco avancar.
          const substitui = primeira;
          setEntries((before) => (substitui ? page : [...before, ...page]));
          primeira = false;
          cursor = result.next_cursor;
          setLoading(false);
          // Devolve o quadro entre paginas: a lista pinta enquanto o resto chega.
          if (cursor) await new Promise((resolve) => setTimeout(resolve, 0));
        } while (cursor);

        const tagResult = await tagRead;
        if (!vivo()) return;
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
