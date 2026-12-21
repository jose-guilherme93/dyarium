import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent } from "react";
import { api, audioUrl } from "../api";
import { ContextMenu, type ContextMenuItem } from "../components/ContextMenu";
import { useToast } from "../components/Toasts";
import { Icon } from "../ui";
import { Sheet, useNarrowScreen } from "../ui/Sheet";
import { noteTitle } from "../lib/noteTitle";
import { isAutomaticTitle, isMediaTitle } from "../lib/notePreview";
import { noteDate } from "../lib/noteOrder";
import { ListSkeleton } from "../components/Skeleton";
import { confirmAction } from "../lib/confirm";
import { hapticTap } from "../lib/haptics";
import { normalizeSearch } from "../lib/search";
import { formatDateTime, formatShortDate, formatShortDateTime, formatDuration } from "../lib/format";
import type { Entry, Notebook, Tag } from "../types";
import "./WorkspacePage.css";

/** Posicao e janela da lista por escopo: voltar de uma nota nao pode recomecar do topo. */
const scrollMemory = new Map<string, { top: number; limit: number }>();

/** Linhas montadas por vez na lista. O resto entra conforme a rolagem. */
const LIST_PAGE = 40;

export type WorkspaceScope =
  | { kind: "notebook"; notebook: Notebook }
  | { kind: "tag"; tag: string }
  | { kind: "recents" }
  /** Caderno de audios: toda nota que tem audio, do mais recente ao antigo. */
  | { kind: "audios" };

interface WorkspacePageProps {
  scope: WorkspaceScope;
  /** Todas as entradas do diario, como o indice entrega. */
  entries: Entry[];
  tags: Tag[];
  notebooks: Notebook[];
  loading?: boolean;
  /**
   * Casca do telefone: o cabecalho e os chips saem da pagina porque a barra do
   * app ja mostra escopo, contagem e filtros. As folhas de filtro e tags sao
   * abertas pela barra e vivem aqui, onde o estado mora.
   */
  compact?: boolean;
  /** Busca controlada pela barra do app no estreito. */
  query?: string;
  onQueryChange?: (value: string) => void;
  mobileSheet?: "filters" | "tags" | null;
  onMobileSheetClose?: () => void;
  onOpenTrash?: () => void;
  /** Contagem, ordem, arquivadas, tags e visao para a barra refletir o filtro. */
  onMobileState?: (state: {
    count: number;
    order: SortMode;
    archived: boolean;
    tags: number;
    view: ViewMode;
  }) => void;
  /** Falhas por nota e progresso do processamento, como o App ja guarda. */
  failures?: Record<string, string>;
  progress?: Record<string, { stage: string; done: number; total: number }>;
  onOpenNote: (id: string) => void;
  onOpenNoteInNewTab?: (id: string, title: string) => void;
  /** Notas alteradas/apagadas: o dono do estado fecha as abas delas. */
  onMutated?: (removedIds: string[]) => void;
  onNewNote: () => void;
  onChanged: () => void;
  onOpenTag: (name: string) => void;
  onOpenTagManager: () => void;
  onRenameNotebook: (notebook: Notebook, name: string) => void | Promise<void>;
  onConvertToBook: (notebook: Notebook) => void;
  onDeleteNotebook: (notebook: Notebook) => void;
}

type ViewMode = "lista" | "tabela" | "quadro" | "calendario";
type SortMode = "recent" | "oldest" | "az" | "duracao";
type StateGroup = "rascunho" | "pronta" | "arquivada";
type TableCol = "title" | "state" | "tags" | "date" | "words";

const VIEW_KEY = "dyarium.workspace.view";
const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];
const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

function viewKeyOf(scope: WorkspaceScope): string {
  if (scope.kind === "notebook") return `${VIEW_KEY}.notebook:${scope.notebook.id}`;
  if (scope.kind === "tag") return `${VIEW_KEY}.tag:${scope.tag}`;
  return `${VIEW_KEY}.recents`;
}

function readView(key: string): ViewMode {
  try {
    const value = localStorage.getItem(key);
    if (value === "tabela" || value === "quadro" || value === "calendario") return value;
  } catch {
    // sem localStorage: a visao vale so para esta sessao
  }
  return "lista";
}

function writeView(key: string, view: ViewMode): void {
  try {
    localStorage.setItem(key, view);
  } catch {
    // sem localStorage: a visao vale so para esta sessao
  }
}

function timeOf(entry: Entry): number {
  const time = new Date(noteDate(entry)).getTime();
  return Number.isNaN(time) ? 0 : time;
}

/** Rascunho, Pronta e Arquivada derivam do que ja existe: arquivamento e o
 *  estado de processamento. Nenhum campo novo e gravado. */
function stateGroup(entry: Entry): StateGroup {
  if (entry.archived) return "arquivada";
  if (entry.status === "ready" || entry.status === "transcribed" || entry.status === "enriched") {
    return "pronta";
  }
  return "rascunho";
}

const STATE_LABEL: Record<StateGroup, string> = {
  rascunho: "Rascunho",
  pronta: "Pronta",
  arquivada: "Arquivada",
};

/** Data local AAAA-MM-DD, sem passar pelo fuso do `toISOString`. */
function dayKeyOf(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

function matchesQuery(entry: Entry, query: string): boolean {
  return normalizeSearch(
    `${noteTitle(entry)} ${entry.preview ?? ""} ${(entry.tags ?? []).join(" ")} ${
      entry.original_filename ?? ""
    }`,
  ).includes(query);
}

function hasTag(entry: Entry, tag: string): boolean {
  const wanted = normalizeSearch(tag);
  return (entry.tags ?? []).some((item) => normalizeSearch(item) === wanted);
}

export function WorkspacePage({
  scope,
  entries,
  notebooks,
  loading = false,
  compact = false,
  query: externalQuery,
  onQueryChange,
  mobileSheet = null,
  onMobileSheetClose,
  onOpenTrash,
  onMobileState,
  failures = {},
  progress = {},
  onOpenNote,
  onOpenNoteInNewTab,
  onMutated,
  onNewNote,
  onChanged,
  onOpenTag,
  onOpenTagManager,
  onRenameNotebook,
  onConvertToBook,
  onDeleteNotebook,
}: WorkspacePageProps) {
  const { notify } = useToast();
  const key = viewKeyOf(scope);
  const [view, setView] = useState<ViewMode>(() => readView(key));
  const [queryState, setQueryState] = useState("");
  // No estreito a barra do app manda no texto; no desktop o campo da pagina.
  const query = externalQuery ?? queryState;
  const setQuery = (value: string) => {
    if (onQueryChange) onQueryChange(value);
    else setQueryState(value);
  };
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [archived, setArchived] = useState(false);
  const [sort, setSort] = useState<SortMode>("recent");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [menu, setMenu] = useState<{
    kind: "page" | "sort" | "row";
    x: number;
    y: number;
    entry?: Entry;
  } | null>(null);
  // Toque longo no telefone abre o menu da nota. Com ele, o botao de tres
  // pontinhos sai do cartao e a nota fica mais baixa.
  const longPress = useRef<number | null>(null);
  const longPressStart = useRef<{ x: number; y: number } | null>(null);
  const suppressOpen = useRef(false);
  const clearLongPress = () => {
    if (longPress.current !== null) {
      window.clearTimeout(longPress.current);
      longPress.current = null;
    }
    longPressStart.current = null;
  };
  useEffect(() => clearLongPress, []);

  // Player da lista de audios: um audio por vez, sem abrir a nota.
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioProgress, setAudioProgress] = useState(0);
  const listAudioRef = useRef<HTMLAudioElement | null>(null);

  const stopRowAudio = () => {
    listAudioRef.current?.pause();
    setPlayingId(null);
    setAudioProgress(0);
  };

  const toggleRowAudio = (entry: Entry) => {
    if (playingId === entry.id) {
      stopRowAudio();
      return;
    }
    let element = listAudioRef.current;
    if (!element) {
      element = new Audio();
      element.preload = "metadata";
      listAudioRef.current = element;
    }
    const finish = () => {
      setPlayingId(null);
      setAudioProgress(0);
    };
    element.addEventListener("ended", finish, { once: true });
    element.addEventListener("timeupdate", () => {
      const total = element.duration || 0;
      if (total > 0) setAudioProgress((element.currentTime / total) * 100);
    });
    element.src = audioUrl(entry.id);
    void element.play().catch(() => setPlayingId(null));
    setPlayingId(entry.id);
  };

  // Sair da tela para o audio da lista: a barra sai de cena e o som tambem,
  // senao ficava tocando de fundo sem controle para parar.
  useEffect(() => {
    return () => {
      listAudioRef.current?.pause();
    };
  }, []);

  const pageRef = useRef<HTMLDivElement | null>(null);
  const scrollKey =
    scope.kind === "notebook"
      ? `notebook:${scope.notebook.id}`
      : scope.kind === "tag"
        ? `tag:${scope.tag}`
        : "recents";

  // A lista desenha aos poucos: uma pagina por vez, como um app. O acervo
  // inteiro pode ter milhares de notas; montar todas as linhas de uma vez era o
  // que travava abrir e fechar uma nota.
  const [listLimit, setListLimit] = useState(
    () => scrollMemory.get(scrollKey)?.limit ?? LIST_PAGE,
  );
  const moreRef = useRef<HTMLDivElement | null>(null);

  // Devolve a rolagem e a janela de linhas ao abrir a lista de novo (voltar de
  // uma nota no meio dela). Dois quadros: o primeiro deixa o React aplicar a
  // janela, o segundo rola ate o topo guardado.
  useEffect(() => {
    const element = pageRef.current;
    const saved = scrollMemory.get(scrollKey);
    setListLimit(saved?.limit ?? LIST_PAGE);
    if (!element || !saved) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        element.scrollTop = saved.top;
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [scrollKey]);

  const [tableSort, setTableSort] = useState<{ col: TableCol; dir: 1 | -1 }>({
    col: "date",
    dir: -1,
  });
  const [tagsOpen, setTagsOpen] = useState(false);
  const [calDay, setCalDay] = useState(() => dayKeyOf(new Date().toISOString()));
  const [titleDraft, setTitleDraft] = useState(
    scope.kind === "notebook"
      ? scope.notebook.name
      : scope.kind === "tag"
        ? `#${scope.tag}`
        : scope.kind === "audios"
          ? "Áudios"
          : "Recentes",
  );
  const [busy, setBusy] = useState(false);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const tagPopRef = useRef<HTMLDivElement | null>(null);
  // No telefone o filtro de tags sobe como folha; no desktop fica no popover.
  const narrow = useNarrowScreen();

  const notebook = scope.kind === "notebook" ? scope.notebook : null;
  const scopeId = scope.kind === "notebook" ? scope.notebook.id : scope.kind === "tag" ? scope.tag : "";

  // Cada caderno/tag guarda a propria visao no navegador; a preferencia e
  // local, como a decisao do workspace manda.
  useEffect(() => {
    setView(readView(key));
  }, [key]);

  useEffect(() => {
    writeView(key, view);
  }, [key, view]);

  useEffect(() => {
    setQuery("");
    setSelectedTags([]);
    setArchived(false);
    setSelected(new Set());
    setSort("recent");
    setCalDay(dayKeyOf(new Date().toISOString()));
    setTagsOpen(false);
    setMenu(null);
    setTitleDraft(
      scope.kind === "notebook"
        ? scope.notebook.name
        : scope.kind === "tag"
          ? `#${scope.tag}`
          : "Recentes",
    );
    // O escopo inteiro reseta a pagina; o objeto do caderno muda junto.
  }, [scopeId, scope.kind]);

  useEffect(() => {
    // Na folha, o veu cuida do toque fora; o painel esta no body (portal).
    if (!tagsOpen || narrow) return;
    const onPointer = (event: MouseEvent) => {
      if (tagPopRef.current && !tagPopRef.current.contains(event.target as Node)) {
        setTagsOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [tagsOpen, narrow]);

  useEffect(() => {
    if (scope.kind !== "notebook") return;
    setTitleDraft(scope.notebook.name);
    // Só o nome do caderno aberto repõe o rascunho; o objeto do escopo nasce
    // novo a cada render do App.
  }, [scope.kind === "notebook" ? scope.notebook.name : ""]);

  const scoped = useMemo(() => {
    if (scope.kind === "notebook") {
      return entries.filter((entry) => (entry.notebook_id ?? "") === scope.notebook.id);
    }
    if (scope.kind === "tag") {
      return entries.filter((entry) => hasTag(entry, scope.tag));
    }
    if (scope.kind === "audios") {
      return entries.filter((entry) => (entry.duration_seconds ?? 0) > 0);
    }
    return entries;
  }, [entries, scope]);

  const term = normalizeSearch(query.trim());
  const visible = useMemo(() => {
    let list = scoped.filter((entry) => Boolean(entry.archived) === archived);
    if (selectedTags.length > 0) {
      list = list.filter((entry) => selectedTags.every((tag) => hasTag(entry, tag)));
    }
    if (term) list = list.filter((entry) => matchesQuery(entry, term));
    return [...list].sort((a, b) => {
      if (sort === "az") return noteTitle(a).localeCompare(noteTitle(b));
      if (sort === "duracao") {
        const delta = (b.duration_seconds ?? 0) - (a.duration_seconds ?? 0);
        if (delta !== 0) return delta;
        return noteTitle(a).localeCompare(noteTitle(b));
      }
      const delta = timeOf(a) - timeOf(b);
      if (delta === 0) return noteTitle(a).localeCompare(noteTitle(b));
      return sort === "oldest" ? delta : -delta;
    });
  }, [scoped, archived, selectedTags, term, sort]);

  // Filtro mudou: a janela volta ao inicio. Na montagem nao, para nao apagar a
  // janela devolvida pela rolagem salva.
  const tagsKey = selectedTags.join("\u0000");
  const filterKey = `${term}\u0000${archived}\u0000${tagsKey}\u0000${sort}\u0000${view}`;
  const lastFilter = useRef(filterKey);
  useEffect(() => {
    if (lastFilter.current === filterKey) return;
    lastFilter.current = filterKey;
    setListLimit(LIST_PAGE);
  }, [filterKey]);

  const shown = visible.slice(0, listLimit);
  const hasMoreRows = visible.length > shown.length;

  // Sentinela no fim da lista: chegou perto do fim, mais uma pagina aparece.
  useEffect(() => {
    const root = pageRef.current;
    const target = moreRef.current;
    if (!root || !target || !hasMoreRows || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = new IntersectionObserver(
      (items) => {
        if (items.some((item) => item.isIntersecting)) {
          setListLimit((current) => current + LIST_PAGE);
        }
      },
      { root, rootMargin: "600px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMoreRows, listLimit]);

  // A barra do app reflete o filtro atual (contagem, ordem, arquivadas, tags e
  // visao). O callback fica num ref para o efeito nao depender da identidade.
  const mobileStateRef = useRef(onMobileState);
  mobileStateRef.current = onMobileState;
  useEffect(() => {
    mobileStateRef.current?.({
      count: visible.length,
      order: sort,
      archived,
      tags: selectedTags.length,
      view,
    });
  }, [visible.length, sort, archived, selectedTags.length, view]);

  const notebookTags = useMemo(() => {
    const seen = new Map<string, string>();
    for (const entry of scoped) {
      for (const tag of entry.tags ?? []) {
        const normalized = normalizeSearch(tag);
        if (!seen.has(normalized)) seen.set(normalized, tag);
      }
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [scoped]);

  const lastDate = useMemo(() => {
    let last: Entry | null = null;
    for (const entry of visible) {
      if (!last || timeOf(entry) > timeOf(last)) last = entry;
    }
    return last ? noteDate(last) : "";
  }, [visible]);

  const counts = useMemo(() => {
    const universe = new Map<string, { name: string; count: number }>();
    for (const entry of scoped) {
      for (const tag of entry.tags ?? []) {
        const normalized = normalizeSearch(tag);
        const current = universe.get(normalized);
        if (current) current.count += 1;
        else universe.set(normalized, { name: tag, count: 1 });
      }
    }
    return [...universe.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [scoped]);

  // A selecao so vale para o que esta na tela.
  useEffect(() => {
    setSelected((current) => {
      if (current.size === 0) return current;
      const alive = new Set(visible.map((entry) => entry.id));
      if ([...current].every((id) => alive.has(id))) return current;
      return new Set([...current].filter((id) => alive.has(id)));
    });
  }, [visible]);

  const patchEntries = async (targets: Entry[], patch: { archived?: boolean; chapter_status?: "draft" | "done" }) => {
    if (targets.length === 0) return;
    setBusy(true);
    let changed = 0;
    const changedIds: string[] = [];
    for (const entry of targets) {
      try {
        await api.patchEntry(entry.id, patch);
        changed += 1;
        changedIds.push(entry.id);
      } catch {
        // segue com as demais; o aviso do fim conta as que falharam
      }
    }
    setBusy(false);
    setSelected(new Set());
    if (changed > 0) {
      onMutated?.(changedIds);
      onChanged();
    }
    if (changed < targets.length) notify(`Não foi possível alterar ${targets.length - changed}`, "error");
  };

  const deleteEntries = async (targets: Entry[]) => {
    if (targets.length === 0) return;
    const uma = targets.length === 1;
    const ok = await confirmAction({
      title: uma ? "Apagar nota" : `Apagar ${targets.length} notas`,
      message: uma
        ? "A nota vai para a Lixeira."
        : `${targets.length} notas vão para a Lixeira.`,
      detail: "Dá para restaurar em Configurações > Lixeira.",
      confirmLabel: uma ? "Apagar nota" : "Apagar notas",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    const removed: string[] = [];
    for (const entry of targets) {
      try {
        await api.deleteEntry(entry.id);
        removed.push(entry.id);
      } catch {
        // o aviso do fim conta as que ficaram
      }
    }
    setBusy(false);
    setSelected(new Set());
    if (removed.length > 0) {
      onMutated?.(removed);
      onChanged();
    }
    if (removed.length < targets.length) {
      notify(`Não foi possível apagar ${targets.length - removed.length}`, "error");
    }
  };

  const commitTitle = () => {
    if (!notebook) return;
    const name = titleDraft.trim();
    if (!name || name === notebook.name) {
      setTitleDraft(notebook.name);
      return;
    }
    void Promise.resolve(onRenameNotebook(notebook, name)).catch(() => {
      setTitleDraft(notebook.name);
    });
  };

  const toggleTag = (name: string) => {
    setSelectedTags((current) =>
      current.some((tag) => normalizeSearch(tag) === normalizeSearch(name))
        ? current.filter((tag) => normalizeSearch(tag) !== normalizeSearch(name))
        : [...current, name],
    );
  };

  const tableRows = useMemo(() => {
    const { col, dir } = tableSort;
    return [...visible].sort((a, b) => {
      let result = 0;
      if (col === "title") result = noteTitle(a).localeCompare(noteTitle(b));
      else if (col === "state") result = stateGroup(a).localeCompare(stateGroup(b));
      else if (col === "words") result = (a.word_count ?? 0) - (b.word_count ?? 0);
      else if (col === "date") result = timeOf(a) - timeOf(b);
      return result * dir;
    });
  }, [visible, tableSort]);

  const pageMenuItems = (): ContextMenuItem[] => {
    if (!notebook) return [];
    return [
      {
        key: "rename",
        label: "Renomear",
        onSelect: () => {
          titleRef.current?.focus();
          titleRef.current?.select();
        },
      },
      { key: "convert", label: "Converter em livro", onSelect: () => onConvertToBook(notebook) },
      ...(notebook.is_default
        ? []
        : [
            {
              key: "delete",
              label: "Apagar caderno",
              danger: true,
              onSelect: () => onDeleteNotebook(notebook),
            },
          ]),
    ];
  };

  const sortItems: ContextMenuItem[] = [
    { key: "recent", label: "Recentes", onSelect: () => setSort("recent") },
    { key: "oldest", label: "Antigas", onSelect: () => setSort("oldest") },
    { key: "az", label: "A-Z", onSelect: () => setSort("az") },
  ];

  const rowItems = (entry: Entry): ContextMenuItem[] => [
    { key: "open", label: "Abrir", onSelect: () => onOpenNote(entry.id) },
    ...(onOpenNoteInNewTab
      ? [
          {
            key: "open-tab",
            label: "Abrir em nova aba",
            onSelect: () => onOpenNoteInNewTab(entry.id, noteTitle(entry)),
          },
        ]
      : []),
    {
      key: "archive",
      label: entry.archived ? "Desarquivar" : "Arquivar",
      onSelect: () => void patchEntries([entry], { archived: !entry.archived }),
    },
    {
      key: "delete",
      label: "Apagar",
      danger: true,
      onSelect: () => void deleteEntries([entry]),
    },
  ];

  const openAt = (
    event: ReactMouseEvent<HTMLElement>,
    kind: "page" | "sort" | "row",
    entry?: Entry,
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({ kind, x: rect.right, y: rect.bottom + 2, entry });
  };

  const headIcon = scope.kind === "notebook" ? "doc" : scope.kind === "tag" ? "tag" : "clock";
  const titleLabel =
    scope.kind === "notebook"
      ? "Título do caderno"
      : scope.kind === "tag"
        ? "Título da tag"
        : scope.kind === "audios"
          ? "Áudios"
          : "Recentes";
  const searchLabel =
    scope.kind === "notebook" ? "Buscar no caderno" : scope.kind === "tag" ? "Buscar na tag" : "Buscar nas notas";
  const emptyLabel = scoped.length === 0 ? "Nenhuma nota" : archived ? "Nenhuma nota arquivada" : "Nada aqui";

  /**
   * Titulo da linha. Nota que so tem audio e nao foi nomeada mostra a data e
   * hora com "(audio)"; a previa ao lado ja traz o comeco da transcricao.
   */
  const rowTitle = (entry: Entry) => {
    const hasAudio = (entry.duration_seconds ?? 0) > 0;
    const raw = (entry.title || "").trim();
    const automatic = raw === "" || isAutomaticTitle(raw) || isMediaTitle(raw);
    if (hasAudio && automatic) return `${formatDateTime(noteDate(entry))} (áudio)`;
    return noteTitle(entry);
  };

  const row = (entry: Entry) => {
    const title = rowTitle(entry);
    const isSelected = selected.has(entry.id);
    const group = stateGroup(entry);
    const entryTags = entry.tags ?? [];
    const job = progress[entry.id];
    const pct = job && job.total > 0 ? Math.round((job.done / job.total) * 100) : -1;
    const failed = Boolean(failures[entry.id]) || entry.status === "failed";
    const running =
      Boolean(job) ||
      ["queued", "transcribing", "analyzing", "received", "validating"].includes(
        entry.status ?? "",
      );
    const markClass = failed
      ? "ws-mark ws-mark--failed"
      : running
        ? "ws-mark ws-mark--run"
        : `ws-mark ws-mark--${group}`;
    const when = formatShortDateTime(noteDate(entry));
    const duration = entry.duration_seconds ?? 0;
    return (
      <div
        key={entry.id}
        className={
          isSelected
            ? "ws-lrow ws-lrow--sel" + (scope.kind === "audios" ? " ws-lrow--audio" : "")
            : "ws-lrow" + (scope.kind === "audios" ? " ws-lrow--audio" : "")
        }
        onPointerDown={(event) => {
          if (!compact || event.pointerType === "mouse") return;
          const { clientX, clientY } = event;
          clearLongPress();
          longPressStart.current = { x: clientX, y: clientY };
          longPress.current = window.setTimeout(() => {
            // O clique que segue o toque longo nao abre a nota.
            suppressOpen.current = true;
            hapticTap();
            setMenu({ kind: "row", x: clientX, y: clientY, entry });
          }, 450);
        }}
        onPointerUp={clearLongPress}
        onPointerCancel={clearLongPress}
        onPointerMove={(event) => {
          const start = longPressStart.current;
          if (!start) return;
          // Rolar a lista nao pode virar toque longo.
          if (Math.abs(event.clientX - start.x) > 8 || Math.abs(event.clientY - start.y) > 8) {
            clearLongPress();
          }
        }}
      >
        {playingId === entry.id ? (
          <input
            type="range"
            className="ws-row-seek"
            min={0}
            max={100}
            step={0.1}
            value={audioProgress}
            onChange={(event) => {
              const element = listAudioRef.current;
              if (element && element.duration > 0) {
                element.currentTime = (Number(event.target.value) / 100) * element.duration;
              }
            }}
            style={{ "--p": `${audioProgress}%` } as CSSProperties}
            aria-label={`Progresso de ${title}`}
          />
        ) : null}
        <span className="ws-grip" aria-hidden="true" />
        <input
          type="checkbox"
          className="ws-check"
          checked={isSelected}
          aria-label={`Selecionar ${title}`}
          onChange={() =>
            setSelected((current) => {
              const next = new Set(current);
              if (next.has(entry.id)) next.delete(entry.id);
              else next.add(entry.id);
              return next;
            })
          }
        />
        <span className={markClass} aria-hidden="true" />
        {scope.kind === "audios" ? (
          <button
            type="button"
            className={playingId === entry.id ? "ws-row-play ws-row-play--on" : "ws-row-play"}
            onClick={() => toggleRowAudio(entry)}
            aria-label={playingId === entry.id ? `Pausar ${title}` : `Ouvir ${title}`}
            title={playingId === entry.id ? "Pausar" : "Ouvir"}
          >
            <Icon name={playingId === entry.id ? "pause" : "play"} size={16} />
          </button>
        ) : null}
        <button
          type="button"
          className="ws-row-main"
          onClick={() => {
            if (suppressOpen.current) {
              suppressOpen.current = false;
              return;
            }
            onOpenNote(entry.id);
          }}
          aria-label={`Abrir ${title}`}
        >
          <span className="ws-row-top">
            {failed ? <span className="ws-row-fail" aria-label="não transcrita" title="não transcrita" /> : null}
            <span className="ws-row-title">{title}</span>
            <span className="ws-row-when ws-mono ws-only-compact">
              {when}
              {duration > 0 ? ` · ${formatDuration(duration)}` : ""}
              {running && pct >= 0 ? ` · ${pct}%` : ""}
            </span>
          </span>
          {entry.preview ? <span className="ws-row-preview">{entry.preview}</span> : null}
          {scope.kind !== "notebook" ? (
            <span className="ws-chip ws-chip--row">
              {notebooks.find((item) => item.id === entry.notebook_id)?.name ?? "Notas ao acaso"}
            </span>
          ) : null}
        </button>
        <span className="ws-row-tags">
          {entryTags.slice(0, 2).map((tag) => (
            <span key={tag} className="ws-chip">
              {tag}
            </span>
          ))}
          {entryTags.length > 2 ? <span className="ws-chip">+{entryTags.length - 2}</span> : null}
        </span>
        <span className="ws-row-date ws-mono">{formatShortDate(noteDate(entry))}</span>
        <span className="ws-row-words ws-mono">{entry.word_count ?? 0}</span>
        {!compact && (
          <button
            type="button"
            className="ws-row-more"
            onClick={(event) => openAt(event, "row", entry)}
            aria-label={`Ações de ${title}`}
            title="Ações"
          >
            <Icon name="more" size={14} />
          </button>
        )}
      </div>
    );
  };

  const listBody = () => {
    if (view === "tabela") {
      const cols: { col: TableCol; label: string; sortable: boolean }[] = [
        { col: "title", label: "Nome", sortable: true },
        { col: "state", label: "Estado", sortable: true },
        { col: "tags", label: "Tags", sortable: false },
        { col: "date", label: "Data", sortable: true },
        { col: "words", label: "Palavras", sortable: true },
      ];
      return (
        <div className="ws-tablewrap">
          <table>
            <thead>
              <tr>
                {cols.map((column) => {
                  const active = tableSort.col === column.col;
                  const arrow = active ? (tableSort.dir > 0 ? " ↑" : " ↓") : "";
                  return (
                    <th
                      key={column.col}
                      scope="col"
                      data-act={column.sortable ? "sort" : undefined}
                      aria-sort={active ? (tableSort.dir > 0 ? "ascending" : "descending") : undefined}
                      onClick={
                        column.sortable
                          ? () =>
                              setTableSort((current) =>
                                current.col === column.col
                                  ? { col: column.col, dir: current.dir === 1 ? -1 : 1 }
                                  : { col: column.col, dir: column.col === "title" ? 1 : -1 },
                              )
                          : undefined
                      }
                    >
                      {column.label}
                      {arrow}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {tableRows.slice(0, listLimit).map((entry) => (
                <tr key={entry.id} onClick={() => onOpenNote(entry.id)}>
                  <td>
                    <span className="ws-table-title">{noteTitle(entry)}</span>
                  </td>
                  <td>
                    <span className={`ws-mark ws-mark--${stateGroup(entry)}`} aria-hidden="true" />
                    {STATE_LABEL[stateGroup(entry)]}
                  </td>
                  <td>{(entry.tags ?? []).join(", ")}</td>
                  <td className="ws-mono">{formatShortDate(noteDate(entry))}</td>
                  <td className="ws-num">{entry.word_count ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {tableRows.length > listLimit ? (
            <div className="ws-more" ref={moreRef}>
              <button type="button" className="ws-link" onClick={() => setListLimit((n) => n + LIST_PAGE)}>
                Mais
              </button>
            </div>
          ) : null}
        </div>
      );
    }

    if (view === "quadro") {
      const columns: { key: StateGroup; label: string }[] = [
        { key: "rascunho", label: "Rascunho" },
        { key: "pronta", label: "Pronta" },
        { key: "arquivada", label: "Arquivada" },
      ];
      return (
        <div className="ws-board">
          {columns.map((column) => {
            const items = scoped.filter((entry) => stateGroup(entry) === column.key);
            return (
              <div
                key={column.key}
                className="ws-col"
                data-testid={`ws-col-${column.key}`}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const id = event.dataTransfer.getData("text/plain");
                  const entry = entries.find((item) => item.id === id);
                  if (!entry) return;
                  if (column.key === "arquivada") {
                    void patchEntries([entry], { archived: true });
                    return;
                  }
                  const chapterPatch = entry.chapter_kind
                    ? { chapter_status: (column.key === "pronta" ? "done" : "draft") as "done" | "draft" }
                    : {};
                  void patchEntries([entry], { archived: false, ...chapterPatch });
                }}
              >
                <div className="ws-col-head">
                  <h4>{column.label}</h4>
                  <span className="ws-mono">{items.length}</span>
                </div>
                {items.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="ws-card"
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData("text/plain", entry.id);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    onClick={() => onOpenNote(entry.id)}
                    aria-label={`Abrir ${noteTitle(entry)}`}
                  >
                    <span className="ws-card-title">{noteTitle(entry)}</span>
                    <span className="ws-card-meta ws-mono">
                      <span>{formatShortDate(noteDate(entry))}</span>
                      <span>{entry.word_count ?? 0}p</span>
                    </span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      );
    }

    if (view === "calendario") {
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth();
      const days = new Date(year, month + 1, 0).getDate();
      const start = new Date(year, month, 1).getDay();
      const weeks = Math.ceil((start + days) / 7);
      const byDay = new Map<string, Entry[]>();
      for (const entry of scoped) {
        const key = dayKeyOf(noteDate(entry));
        if (!key) continue;
        const list = byDay.get(key) ?? [];
        list.push(entry);
        byDay.set(key, list);
      }
      const selectedNotes = byDay.get(calDay) ?? [];
      const [selYear, selMonth, selDay] = calDay.split("-").map(Number);
      const selectedLabel =
        selYear && selMonth && selDay
          ? `${String(selDay).padStart(2, "0")} ${MONTHS[selMonth - 1]}`
          : "";
      return (
        <div className="ws-calwrap">
          <div className="ws-cal">
            {WEEKDAYS.map((weekday, index) => (
              <span key={`${weekday}-${index}`} className="ws-dow">
                {weekday}
              </span>
            ))}
            {Array.from({ length: weeks * 7 }, (_, index) => {
              const day = index - start + 1;
              if (day < 1 || day > days) {
                return <span key={`out-${index}`} className="ws-day ws-day--out" aria-hidden="true" />;
              }
              const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
              const dayNotes = byDay.get(key) ?? [];
              return (
                <button
                  key={key}
                  type="button"
                  className={key === calDay ? "ws-day ws-day--sel" : "ws-day"}
                  onClick={() => setCalDay(key)}
                  aria-label={`${day} de ${MONTHS[month]}`}
                  aria-pressed={key === calDay}
                >
                  <span>{day}</span>
                  <span className="ws-dots">
                    {dayNotes.slice(0, 4).map((entry) => (
                      <i
                        key={entry.id}
                        className={entry.archived ? "ws-caldot ws-caldot--arch" : "ws-caldot"}
                        aria-hidden="true"
                      />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="ws-daypanel">
            <h2 className="ws-month">
              {MONTHS[month]} de {year}
            </h2>
            <p className="ws-daylabel">
              {selectedLabel} · {selectedNotes.length} {selectedNotes.length === 1 ? "nota" : "notas"}
            </p>
            {selectedNotes.length === 0 ? (
              <p className="ws-empty">Nada aqui</p>
            ) : (
              selectedNotes.map((entry) => (
                <div key={entry.id} className="ws-dnote">
                  <span className={`ws-mark ws-mark--${stateGroup(entry)}`} aria-hidden="true" />
                  <button
                    type="button"
                    className="ws-dnote-title"
                    onClick={() => onOpenNote(entry.id)}
                    aria-label={`Abrir ${noteTitle(entry)}`}
                  >
                    {noteTitle(entry)}
                  </button>
                  <span className="ws-mono">{entry.word_count ?? 0}p</span>
                </div>
              ))
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="ws-list">
        {visible.length === 0 ? <p className="ws-empty">{emptyLabel}</p> : shown.map(row)}
        {hasMoreRows ? (
          <div className="ws-more" ref={moreRef}>
            <button type="button" className="ws-link" onClick={() => setListLimit((n) => n + LIST_PAGE)}>
              Mais
            </button>
          </div>
        ) : null}
      </div>
    );
  };

  const tagPopBody = (
    <>
      <div className="ws-tagpop-head">
        <span>Tags</span>
        <button
          type="button"
          className="ws-link"
          onClick={() => {
            setTagsOpen(false);
            onOpenTagManager();
          }}
        >
          Gerenciar
        </button>
      </div>
      {counts.length === 0 ? (
        <p className="ws-empty">Nenhuma tag</p>
      ) : (
        <div className="ws-taglist">
          <button
            type="button"
            className={selectedTags.length === 0 ? "ws-tag ws-tag--on" : "ws-tag"}
            onClick={() => setSelectedTags([])}
          >
            Todas
          </button>
          {counts.map((tag) => {
            const on = selectedTags.some(
              (item) => normalizeSearch(item) === normalizeSearch(tag.name),
            );
            return (
              <button
                key={normalizeSearch(tag.name)}
                type="button"
                className={on ? "ws-tag ws-tag--on" : "ws-tag"}
                aria-pressed={on}
                onClick={() => toggleTag(tag.name)}
              >
                {tag.name}
                <span className="ws-mono">{tag.count}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );

  return (
    <div
      className={compact ? "ws-page ws-page--compact" : "ws-page"}
      ref={pageRef}
      onScroll={(event) => {
        scrollMemory.set(scrollKey, { top: event.currentTarget.scrollTop, limit: listLimit });
      }}
    >
      {!compact ? (
      <div className="ws-page-head">
        <div className="ws-type-icon">
          <Icon name={headIcon} size={16} />
        </div>
        <div className="ws-ph-main">
          <input
            ref={titleRef}
            className="ws-page-title"
            value={titleDraft}
            onChange={(event) => setTitleDraft(event.target.value)}
            onBlur={commitTitle}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
              if (event.key === "Escape") {
                setTitleDraft(
                  scope.kind === "notebook"
                    ? scope.notebook.name
                    : scope.kind === "tag"
                      ? `#${scope.tag}`
                      : "Recentes",
                );
                event.currentTarget.blur();
              }
            }}
            readOnly={scope.kind !== "notebook"}
            aria-label={titleLabel}
          />
          <div className="ws-chips">
            {scope.kind === "notebook" ? (
              <>
                <span className="ws-chip">Caderno</span>
                <span className="ws-chip">
                  <b className="ws-mono">{visible.length}</b> {visible.length === 1 ? "nota" : "notas"}
                </span>
                {lastDate ? <span className="ws-chip">última {formatShortDate(lastDate)}</span> : null}
                {notebookTags.map((tag) => (
                  <button key={tag} type="button" className="ws-chip" onClick={() => onOpenTag(tag)}>
                    {tag}
                  </button>
                ))}
              </>
            ) : scope.kind === "audios" ? (
              <>
                <span className="ws-chip">Áudios</span>
                <span className="ws-chip">
                  <b className="ws-mono">{visible.length}</b>{" "}
                  {visible.length === 1 ? "nota" : "notas"}
                </span>
              </>
            ) : scope.kind === "tag" ? (
              <>
                <span className="ws-chip">Tag</span>
                <span className="ws-chip">
                  <b className="ws-mono">{visible.length}</b> {visible.length === 1 ? "nota" : "notas"}
                </span>
              </>
            ) : (
              <span className="ws-chip">
                <b className="ws-mono">{visible.length}</b> {visible.length === 1 ? "nota" : "notas"}
              </span>
            )}
          </div>
        </div>
        {scope.kind === "notebook" ? (
          <button
            type="button"
            className="ws-icon-btn"
            onClick={(event) => openAt(event, "page")}
            aria-label="Ações da página"
            title="Ações"
          >
            <Icon name="more" size={14} />
          </button>
        ) : null}
      </div>
      ) : null}

      {!compact ? (
      <div className="ws-viewbar">
        <div className="ws-seg" role="group" aria-label="Visão">
          {(
            [
              ["lista", "Lista"],
              ["tabela", "Tabela"],
              ["quadro", "Quadro"],
              ["calendario", "Calendário"],
            ] as [ViewMode, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={view === value ? "ws-seg-btn ws-seg-btn--on" : "ws-seg-btn"}
              onClick={() => setView(value)}
              aria-pressed={view === value}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="ws-vb-right">
          <button
            type="button"
            className={archived ? "ws-chip ws-chip--btn ws-chip--on" : "ws-chip ws-chip--btn"}
            onClick={() => setArchived((value) => !value)}
            aria-pressed={archived}
          >
            Arquivadas
          </button>
          <div className="ws-tagwrap" ref={tagPopRef}>
            <button
              type="button"
              className={
                selectedTags.length > 0
                  ? "ws-chip ws-chip--btn ws-chip--on"
                  : "ws-chip ws-chip--btn"
              }
              onClick={() => setTagsOpen((value) => !value)}
              aria-expanded={tagsOpen}
            >
              Tags{selectedTags.length > 0 ? ` ${selectedTags.length}` : ""}
            </button>
            {narrow ? (
              <Sheet
                open={tagsOpen}
                label="Filtrar por tags"
                onClose={() => setTagsOpen(false)}
                className="ws-tagpop"
              >
                {tagPopBody}
              </Sheet>
            ) : tagsOpen ? (
              <div className="ws-tagpop" role="dialog" aria-label="Filtrar por tags">
                {tagPopBody}
              </div>
            ) : null}
          </div>
          <input
            type="search"
            className="ws-search-field"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar"
            aria-label={searchLabel}
          />
          <button
            type="button"
            className="ws-chip ws-chip--btn"
            onClick={(event) => openAt(event, "sort")}
            aria-haspopup="menu"
          >
            {sort === "recent"
              ? "Recentes"
              : sort === "oldest"
                ? "Antigas"
                : sort === "duracao"
                  ? "Duração"
                  : "A-Z"}
          </button>
          <button
            type="button"
            className="ws-btn ws-btn--primary ws-btn--sm ws-new-note"
            onClick={onNewNote}
          >
            <Icon name="plus" size={12} />
            <span>Nova nota</span>
          </button>
        </div>
      </div>
      ) : null}

      {selected.size > 0 ? (
        <div className="ws-selbar" role="toolbar" aria-label="Notas selecionadas">
          <b>
            {selected.size} {selected.size === 1 ? "nota" : "notas"}
          </b>
          <span className="ws-selbar-sp">
            <button
              type="button"
              className="ws-btn ws-btn--sm"
              onClick={() => {
                const id = [...selected][0];
                if (id) onOpenNote(id);
              }}
              disabled={busy}
            >
              Abrir
            </button>
            <button
              type="button"
              className="ws-btn ws-btn--sm"
              onClick={() =>
                void patchEntries(
                  visible.filter((entry) => selected.has(entry.id)),
                  { archived: !archived },
                )
              }
              disabled={busy}
            >
              {archived ? "Desarquivar" : "Arquivar"}
            </button>
            <button
              type="button"
              className="ws-btn ws-btn--sm ws-btn--danger"
              onClick={() => void deleteEntries(visible.filter((entry) => selected.has(entry.id)))}
              disabled={busy}
            >
              Apagar
            </button>
            <button
              type="button"
              className="ws-btn ws-btn--sm ws-btn--ghost"
              onClick={() => setSelected(new Set())}
            >
              Limpar
            </button>
          </span>
        </div>
      ) : null}

      {loading && visible.length === 0 ? <ListSkeleton rows={6} /> : listBody()}

      {/* Folhas do telefone: a barra do app abre filtros e tags; o estado
          continua aqui, onde a lista o consome. */}
      <Sheet
        open={mobileSheet === "filters"}
        label="Filtrar"
        onClose={() => onMobileSheetClose?.()}
      >
        <div className="m-sheet">
          <div className="m-sheet-head">
            <span className="m-sheet-title">Filtrar</span>
            <span className="m-sheet-sub">{visible.length}</span>
          </div>
          {(
            [
              ["recent", "Recentes"],
              ["oldest", "Mais antigas"],
              ["duracao", "Maior duração"],
              ["az", "A-Z"],
            ] as [SortMode, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={sort === value ? "m-row m-row--on" : "m-row"}
              onClick={() => {
                setSort(value);
                onMobileSheetClose?.();
              }}
            >
              <span className="m-row-label">{label}</span>
              {sort === value ? <Icon name="check" size={16} /> : null}
            </button>
          ))}
          <div className="m-row">
            <span className="m-row-label">Arquivadas</span>
            <button
              type="button"
              role="switch"
              aria-checked={archived}
              aria-label="Arquivadas"
              className="m-sw"
              onClick={() => setArchived((value) => !value)}
            >
              <i />
            </button>
          </div>
          {onOpenTrash ? (
            <button
              type="button"
              className="m-row"
              onClick={() => {
                onMobileSheetClose?.();
                onOpenTrash();
              }}
            >
              <Icon name="trash" size={16} />
              <span className="m-row-label">Lixeira</span>
              <Icon name="chevron" size={14} />
            </button>
          ) : null}
          <div className="m-sheet-label">Visão</div>
          <div className="m-seg m-seg--wrap" role="group" aria-label="Visão">
            {(
              [
                ["lista", "Lista"],
                ["tabela", "Tabela"],
                ["quadro", "Quadro"],
                ["calendario", "Calendário"],
              ] as [ViewMode, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => {
                  setView(value);
                  onMobileSheetClose?.();
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </Sheet>

      <Sheet
        open={mobileSheet === "tags"}
        label="Tags"
        onClose={() => onMobileSheetClose?.()}
      >
        <div className="m-sheet">
          <div className="m-sheet-head">
            <span className="m-sheet-title">Tags</span>
            <button
              type="button"
              className="m-sheet-link"
              onClick={() => {
                onMobileSheetClose?.();
                onOpenTagManager();
              }}
            >
              Gerenciar
            </button>
          </div>
          {counts.length === 0 ? (
            <p className="m-sheet-empty">Nenhuma tag</p>
          ) : (
            <>
              <button
                type="button"
                className={selectedTags.length === 0 ? "m-row m-row--on" : "m-row"}
                onClick={() => setSelectedTags([])}
              >
                <span className="m-row-label">Todas</span>
                {selectedTags.length === 0 ? <Icon name="check" size={16} /> : null}
              </button>
              {counts.map((tag) => {
                const on = selectedTags.some(
                  (item) => normalizeSearch(item) === normalizeSearch(tag.name),
                );
                return (
                  <button
                    key={normalizeSearch(tag.name)}
                    type="button"
                    className={on ? "m-row m-row--on" : "m-row"}
                    aria-pressed={on}
                    onClick={() => toggleTag(tag.name)}
                  >
                    <Icon name="tag" size={16} />
                    <span className="m-row-label">{tag.name}</span>
                    <span className="m-row-value">{tag.count}</span>
                    {on ? <Icon name="check" size={16} /> : null}
                  </button>
                );
              })}
            </>
          )}
        </div>
      </Sheet>

      {menu?.kind === "page" ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label="Ações da página"
          items={pageMenuItems()}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {menu?.kind === "sort" ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label="Ordenar"
          items={sortItems}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {menu?.kind === "row" && menu.entry ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label="Ações da nota"
          items={rowItems(menu.entry)}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}

export default WorkspacePage;
