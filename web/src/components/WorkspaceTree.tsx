import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { api } from "../api";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { Icon } from "../ui";
import { normalizeSearch } from "../lib/search";
import { noteTitle } from "../lib/noteTitle";
import { noteDate } from "../lib/noteOrder";
import { formatShortDate } from "../lib/format";
import type { Entry, Notebook, Tag } from "../types";
import "./WorkspaceTree.css";

type WorkspaceView =
  | "map"
  | "writing"
  | "calendar"
  | "settings"
  | "vault"
  | "notes"
  | "audios"
  | "trash";

interface WorkspaceTreeProps {
  notebooks: Notebook[];
  entries: Entry[];
  tags: Tag[];
  /** Caderno aberto, ou vazio quando a pagina e Recentes/Tag. */
  activeNotebookId: string;
  activeTag: string | null;
  activeNoteId: string | null;
  view: WorkspaceView;
  refreshKey: number;
  syncLabel: string;
  syncState: "ok" | "warn" | "busy" | "local";
  /** Conta conectada; sem conta o pe mostra "local". */
  account?: { name?: string; email?: string } | null;
  /** Muda a cada Ctrl+K/botao Buscar: foca o campo da arvore. */
  focusSearchKey?: number;
  notifications?: ReactNode;
  onOpenRecents: () => void;
  onOpenNotebook: (id: string) => void;
  onOpenTag: (name: string) => void;
  onOpenNote: (id: string) => void;
  onOpenChapter: (bookId: string, chapterId: string) => void;
  onOpenView: (view: WorkspaceView) => void;
  onOpenSettings: () => void;
  onOpenTrash: () => void;
  onOpenVault: () => void;
  onNewNote: () => void;
  onNewNotebook: () => void;
  onNewBook: () => void;
  onImportEpub?: () => void;
  /** Recolhe a arvore: no desktop ela some por inteiro. */
  onToggleCollapsed?: () => void;
  onRenameNotebook: (notebook: Notebook) => void;
  onDeleteNotebook: (notebook: Notebook) => void;
}

interface MenuState {
  x: number;
  y: number;
  notebook?: Notebook;
}

/** "" quando o caderno nao se aplica (Recentes/Tag). */
const noNotebook = "";

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function chapterDate(entry: Entry): string {
  return formatShortDate(noteDate(entry));
}

function accountInitial(name: string): string {
  const first = name.trim().charAt(0);
  return first ? first.toUpperCase() : "L";
}

/**
 * Arvore unica do workspace. Recentes, Cadernos (com as duas notas mais
 * recentes), Livros, Projetos, Tags e Visoes no mesmo lugar. As contagens dos
 * cadernos e livros vem do proprio caderno (`entry_count`/`chapter_count`); as
 * notas recentes e as tags vem do indice carregado uma vez pelo App.
 */
export function WorkspaceTree({
  notebooks,
  entries,
  tags,
  activeNotebookId,
  activeTag,
  activeNoteId,
  view,
  refreshKey,
  syncLabel,
  syncState,
  account,
  focusSearchKey = 0,
  notifications,
  onOpenRecents,
  onOpenNotebook,
  onOpenTag,
  onOpenNote,
  onOpenChapter,
  onOpenView,
  onOpenSettings,
  onOpenTrash,
  onOpenVault,
  onNewNote,
  onNewNotebook,
  onNewBook,
  onImportEpub,
  onToggleCollapsed,
  onRenameNotebook,
  onDeleteNotebook,
}: WorkspaceTreeProps) {
  const noteNotebooks = useMemo(
    () =>
      notebooks
        .filter((notebook) => notebook.kind !== "book" && notebook.kind !== "mcp")
        .sort((a, b) => Number(a.is_default) - Number(b.is_default)),
    [notebooks],
  );
  const books = useMemo(
    () => notebooks.filter((notebook) => notebook.kind === "book"),
    [notebooks],
  );
  const shelfBooks = useMemo(
    () => books.filter((notebook) => (notebook.subtitle ?? "").trim().toLowerCase() !== "epub"),
    [books],
  );
  const epubBooks = useMemo(
    () => books.filter((notebook) => (notebook.subtitle ?? "").trim().toLowerCase() === "epub"),
    [books],
  );
  const projects = useMemo(
    () => notebooks.filter((notebook) => notebook.kind === "mcp"),
    [notebooks],
  );

  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    if (activeNotebookId && activeNotebookId !== noNotebook) initial.add(activeNotebookId);
    return initial;
  });
  const [query, setQuery] = useState("");
  const [newMenu, setNewMenu] = useState<MenuState | null>(null);
  const [itemMenu, setItemMenu] = useState<MenuState | null>(null);
  const [chapters, setChapters] = useState<Record<string, Entry[]>>({});

  // Abrir uma nota pela busca/Recentes revela o caderno dela na arvore.
  useEffect(() => {
    if (!activeNoteId) return;
    const notebookId = entries.find((entry) => entry.id === activeNoteId)?.notebook_id;
    if (!notebookId) return;
    setExpanded((current) => (current.has(notebookId) ? current : new Set(current).add(notebookId)));
  }, [activeNoteId, entries]);
  const loadingChapters = useRef(new Set<string>());
  const searchRef = useRef<HTMLInputElement | null>(null);
  const newRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!focusSearchKey) return;
    searchRef.current?.focus();
  }, [focusSearchKey]);

  // Abrir um caderno pela pagina tambem revela a linha dele na arvore.
  useEffect(() => {
    if (!activeNotebookId) return;
    const notebook = notebooks.find((item) => item.id === activeNotebookId);
    if (!notebook || notebook.kind === "book" || notebook.kind === "mcp") return;
    setExpanded((current) => {
      if (current.has(activeNotebookId)) return current;
      const next = new Set(current);
      next.add(activeNotebookId);
      return next;
    });
  }, [activeNotebookId, notebooks]);

  useEffect(() => {
    if (!query) return;
    setExpanded((current) => {
      if (current.size === 0) return current;
      const next = new Set(current);
      for (const notebook of notebooks) {
        const name = normalizeSearch(notebook.name);
        if (name.includes(normalizeSearch(query))) next.add(notebook.id);
      }
      return next;
    });
  }, [query, notebooks]);

  const recentFor = (notebookId: string): Entry[] => {
    const list: Entry[] = [];
    for (const entry of entries) {
      if ((entry.notebook_id ?? "") !== notebookId) continue;
      list.push(entry);
      if (list.length === 2) break;
    }
    return list;
  };

  const loadChapters = (bookId: string, force = false) => {
    if (!force && (chapters[bookId] || loadingChapters.current.has(bookId))) return;
    if (loadingChapters.current.has(bookId)) return;
    loadingChapters.current.add(bookId);
    api
      .listEntriesCached({ notebook_id: bookId, limit: 1000 })
      .then((result) => {
        setChapters((current) => ({ ...current, [bookId]: result?.entries ?? [] }));
      })
      .catch(() => undefined)
      .finally(() => loadingChapters.current.delete(bookId));
  };

  // Um lancamento novo (sync, importacao) invalida os capitulos ja lidos.
  useEffect(() => {
    if (!refreshKey) return;
    setChapters({});
    loadingChapters.current.clear();
    for (const id of expanded) {
      const notebook = notebooks.find((item) => item.id === id);
      if (notebook?.kind === "book") loadChapters(id, true);
    }
  }, [refreshKey]);

  const toggle = (notebook: Notebook) => {
    const open = !expanded.has(notebook.id);
    setExpanded((current) => {
      const next = new Set(current);
      if (open) next.add(notebook.id);
      else next.delete(notebook.id);
      return next;
    });
    if (open && notebook.kind === "book") loadChapters(notebook.id);
  };

  const term = normalizeSearch(query.trim());
  const visibleNotebooks = term
    ? noteNotebooks.filter((notebook) => normalizeSearch(notebook.name).includes(term))
    : noteNotebooks;
  const visibleBooks = term
    ? shelfBooks.filter((notebook) => normalizeSearch(notebook.name).includes(term))
    : shelfBooks;
  const visibleEpubs = term
    ? epubBooks.filter((notebook) => normalizeSearch(notebook.name).includes(term))
    : epubBooks;
  const visibleProjects = term
    ? projects.filter((notebook) => normalizeSearch(notebook.name).includes(term))
    : projects;
  const visibleTags = term
    ? tags.filter((tag) => normalizeSearch(tag.name).includes(term))
    : tags;
  // A busca do workspace tambem acha notas pelo titulo, previa e tags: antes
  // Ctrl+K so filtrava nomes de caderno/livro e uma nota existente dava
  // "Nada aqui".
  const searchedNotes = useMemo(() => {
    if (!term) return [];
    return entries
      .filter((entry) =>
        normalizeSearch(
          `${noteTitle(entry)} ${entry.preview ?? ""} ${(entry.tags ?? []).join(" ")}`,
        ).includes(term),
      )
      .slice(0, 20);
  }, [entries, term]);

  const viewRows: {
    key: WorkspaceView;
    label: string;
    icon: "network" | "chart" | "calendar" | "trash";
    run: () => void;
  }[] = [
    { key: "map", label: "Mapa", icon: "network", run: () => onOpenView("map") },
    { key: "writing", label: "Números", icon: "chart", run: () => onOpenView("writing") },
    { key: "calendar", label: "Agenda", icon: "calendar", run: () => onOpenView("calendar") },
    { key: "trash", label: "Lixeira", icon: "trash", run: onOpenTrash },
  ];
  const visibleViews = term
    ? viewRows.filter((row) => normalizeSearch(row.label).includes(term))
    : viewRows;

  const nothingMatches =
    Boolean(term) &&
    visibleNotebooks.length === 0 &&
    visibleBooks.length === 0 &&
    visibleEpubs.length === 0 &&
    visibleProjects.length === 0 &&
    visibleTags.length === 0 &&
    visibleViews.length === 0 &&
    searchedNotes.length === 0;

  const openMenuAt = (
    event: ReactMouseEvent<HTMLElement>,
    set: (value: MenuState | null) => void,
    notebook?: Notebook,
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();
    set({ x: rect.right, y: rect.bottom + 2, notebook });
  };

  const newItems: ContextMenuItem[] = [
    { key: "note", label: "Nota", onSelect: onNewNote },
    { key: "notebook", label: "Caderno", onSelect: onNewNotebook },
    { key: "book", label: "Livro", onSelect: onNewBook },
  ];

  const itemItems = (notebook: Notebook): ContextMenuItem[] => [
    { key: "open", label: "Abrir", onSelect: () => onOpenNotebook(notebook.id) },
    { key: "rename", label: "Renomear", onSelect: () => onRenameNotebook(notebook) },
    ...(notebook.is_default
      ? []
      : [
          {
            key: "delete",
            label: notebook.kind === "book" ? "Apagar livro" : "Apagar caderno",
            danger: true,
            onSelect: () => onDeleteNotebook(notebook),
          },
        ]),
  ];

  const notebookRow = (notebook: Notebook) => {
    const open = expanded.has(notebook.id);
    const active = view === "notes" && !activeTag && activeNotebookId === notebook.id;
    const recent = open ? recentFor(notebook.id) : [];
    return (
      <div key={notebook.id} className="ws-item">
        <div className={active ? "ws-row ws-row--active" : "ws-row"}>
          <button
            type="button"
            className={open ? "ws-chev ws-chev--open" : "ws-chev"}
            onClick={() => toggle(notebook)}
            aria-label={`${open ? "Recolher" : "Expandir"} ${notebook.name}`}
            aria-expanded={open}
          >
            <Icon name="chevron" size={14} />
          </button>
          <button
            type="button"
            className="ws-main"
            onClick={() => onOpenNotebook(notebook.id)}
            aria-current={active ? "page" : undefined}
            aria-label={`${notebook.name}, ${countLabel(notebook.entry_count, "nota", "notas")}`}
          >
            <span className="ws-ico">
              <Icon name="doc" size={14} />
            </span>
            <span className="ws-label">{notebook.name}</span>
            <span className="ws-count">{notebook.entry_count}</span>
          </button>
          {!notebook.is_default ? (
            <button
              type="button"
              className="ws-act"
              onClick={(event) => openMenuAt(event, setItemMenu, notebook)}
              aria-label="Ações do item"
              title="Ações"
            >
              <Icon name="more" size={14} />
            </button>
          ) : null}
        </div>
        {open && recent.length > 0 ? (
          <div className="ws-children">
            {recent.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={
                  view === "notes" && !activeTag && activeNoteId === entry.id
                    ? "ws-row ws-row--child ws-row--active"
                    : "ws-row ws-row--child"
                }
                onClick={() => onOpenNote(entry.id)}
                aria-label={`Abrir nota ${noteTitle(entry)}`}
                title={noteTitle(entry)}
              >
                <span className="ws-note-dot" aria-hidden="true" />
                <span className="ws-label">{noteTitle(entry)}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  };

  const bookRow = (notebook: Notebook) => {
    const open = expanded.has(notebook.id);
    const active = view === "notes" && activeNotebookId === notebook.id;
    const list = chapters[notebook.id] ?? [];
    return (
      <div key={notebook.id} className="ws-item">
        <div className={active ? "ws-row ws-row--active" : "ws-row"}>
          <button
            type="button"
            className={open ? "ws-chev ws-chev--open" : "ws-chev"}
            onClick={() => toggle(notebook)}
            aria-label={`${open ? "Recolher" : "Expandir"} ${notebook.name}`}
            aria-expanded={open}
          >
            <Icon name="chevron" size={14} />
          </button>
          <button
            type="button"
            className="ws-main"
            onClick={() => onOpenNotebook(notebook.id)}
            aria-current={active ? "page" : undefined}
            aria-label={`${notebook.name}, ${countLabel(notebook.chapter_count, "capítulo", "capítulos")}`}
          >
            <span className="ws-ico">
              <Icon name="book" size={14} />
            </span>
            <span className="ws-label">{notebook.name}</span>
            <span className="ws-count">{notebook.chapter_count}</span>
          </button>
          <button
            type="button"
            className="ws-act"
            onClick={(event) => openMenuAt(event, setItemMenu, notebook)}
            aria-label="Ações do item"
            title="Ações"
          >
            <Icon name="more" size={14} />
          </button>
        </div>
        {open && list.length > 0 ? (
          <div className="ws-children">
            {list.map((chapter) => (
              <button
                key={chapter.id}
                type="button"
                className="ws-row ws-row--child"
                onClick={() => onOpenChapter(notebook.id, chapter.id)}
                aria-label={`Abrir capítulo ${noteTitle(chapter)}`}
                title={`${chapterDate(chapter)} · ${noteTitle(chapter)}`}
              >
                <span className="ws-note-dot" aria-hidden="true" />
                <span className="ws-label">{noteTitle(chapter)}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  };

  const projectRow = (notebook: Notebook) => {
    const active = view === "notes" && activeNotebookId === notebook.id;
    return (
      <div key={notebook.id} className="ws-item">
        <div className={active ? "ws-row ws-row--active" : "ws-row"}>
          <span className="ws-chev ws-chev--static" aria-hidden="true" />
          <button
            type="button"
            className="ws-main"
            onClick={() => onOpenNotebook(notebook.id)}
            aria-current={active ? "page" : undefined}
            aria-label={`${notebook.name}, ${countLabel(notebook.entry_count, "sessão", "sessões")}`}
          >
            <span className="ws-ico">
              <Icon name="tree" size={14} />
            </span>
            <span className="ws-label">{notebook.name}</span>
            <span className="ws-count">{notebook.entry_count}</span>
          </button>
          <button
            type="button"
            className="ws-act"
            onClick={(event) => openMenuAt(event, setItemMenu, notebook)}
            aria-label="Ações do item"
            title="Ações"
          >
            <Icon name="more" size={14} />
          </button>
        </div>
      </div>
    );
  };

  const section = (
    label: string,
    visible: boolean,
    action: ReactNode | null,
    rows: ReactNode,
  ) =>
    visible ? (
      <section className="ws-section" aria-label={label}>
        <div className="ws-sechead">
          <h3>{label}</h3>
          {action}
        </div>
        {rows}
      </section>
    ) : null;

  const accountName = account?.name?.trim() || account?.email?.trim() || "Você";
  const homeActive = view === "notes" && !activeTag && !activeNotebookId;

  return (
    <div className="ws-tree">
      <div className="ws-head">
        {onToggleCollapsed ? (
          <button
            type="button"
            className="ws-icon-btn"
            onClick={onToggleCollapsed}
            aria-label="Recolher menu"
            title="Recolher menu"
          >
            <Icon name="panel" size={14} />
          </button>
        ) : null}
        <div className="ws-head-actions">
          {notifications}
          <button
            ref={newRef}
            type="button"
            className="ws-icon-btn ws-compose"
            onClick={(event) => openMenuAt(event, setNewMenu)}
            aria-label="Novo"
            title="Novo"
            aria-haspopup="menu"
            aria-expanded={newMenu !== null}
          >
            <Icon name="plus" size={14} />
          </button>
        </div>
      </div>

      <div className="ws-search-wrap">
        <label className="ws-search">
          <Icon name="search" size={14} />
          <input
            ref={searchRef}
            id="ws-tree-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar no workspace"
            aria-label="Buscar no workspace"
          />
          <kbd aria-hidden="true">⌘K</kbd>
        </label>
      </div>

      <div className="ws-scroll">
        <div className={homeActive ? "ws-home ws-home--active" : "ws-home"}>
          <button
            type="button"
            className="ws-home-label"
            onClick={onOpenRecents}
            aria-current={homeActive ? "page" : undefined}
            aria-label={`Recentes, ${countLabel(entries.length, "nota", "notas")}`}
          >
            <Icon name="clock" size={16} />
            <span className="ws-label">Recentes</span>
            <span className="ws-count">{entries.length}</span>
          </button>
          <span className="ws-home-quick">
            <button
              type="button"
              onClick={() => onOpenView("map")}
              aria-label="Mapa"
              title="Mapa"
            >
              <Icon name="network" size={14} />
            </button>
            <button
              type="button"
              onClick={() => onOpenView("calendar")}
              aria-label="Agenda"
              title="Agenda"
            >
              <Icon name="calendar" size={14} />
            </button>
          </span>
        </div>

        {searchedNotes.length > 0 ? (
          <section className="ws-section" aria-label="Notas">
            <div className="ws-sechead">
              <h3>Notas</h3>
              <span className="ws-count">{searchedNotes.length}</span>
            </div>
            {searchedNotes.map((entry) => (
              <div className="ws-item" key={entry.id}>
                <button
                  type="button"
                  className={
                    view === "notes" && activeNoteId === entry.id
                      ? "ws-row ws-search-note ws-row--active"
                      : "ws-row ws-search-note"
                  }
                  onClick={() => onOpenNote(entry.id)}
                  aria-label={`Abrir nota ${noteTitle(entry)}`}
                  title={noteTitle(entry)}
                >
                  <span className="ws-ico">
                    <Icon name="doc" size={14} />
                  </span>
                  <span className="ws-label">{noteTitle(entry)}</span>
                </button>
              </div>
            ))}
          </section>
        ) : null}

        {section(
          "Cadernos",
          visibleNotebooks.length > 0 || !term,
          <button
            type="button"
            className="ws-add"
            onClick={onNewNotebook}
            aria-label="Novo caderno"
            title="Novo caderno"
          >
            <Icon name="plus" size={12} />
          </button>,
          visibleNotebooks.map(notebookRow),
        )}

        {section(
          "Livros",
          visibleBooks.length > 0 || !term,
          <button
            type="button"
            className="ws-add"
            onClick={onNewBook}
            aria-label="Novo livro"
            title="Novo livro"
          >
            <Icon name="plus" size={12} />
          </button>,
          visibleBooks.map(bookRow),
        )}

        {section(
          "Epubs",
          visibleEpubs.length > 0 || !term,
          onImportEpub ? (
            <button
              type="button"
              className="ws-add"
              onClick={onImportEpub}
              aria-label="Importar EPUB"
              title="Importar EPUB"
            >
              <Icon name="plus" size={12} />
            </button>
          ) : null,
          visibleEpubs.map(bookRow),
        )}

        {section(
          "Projetos",
          visibleProjects.length > 0 || !term,
          null,
          visibleProjects.map(projectRow),
        )}

        {section(
          "Tags",
          visibleTags.length > 0 || !term,
          null,
          visibleTags.map((tag) => {
            const active = view === "notes" && !activeNotebookId && activeTag === tag.name;
            return (
              <div key={tag.id || tag.name} className="ws-item">
                <button
                  type="button"
                  className={active ? "ws-row ws-row--active" : "ws-row"}
                  onClick={() => onOpenTag(tag.name)}
                  aria-current={active ? "page" : undefined}
                  aria-label={`Abrir tag ${tag.name}`}
                >
                  <span className="ws-ico">
                    <Icon name="tag" size={14} />
                  </span>
                  <span className="ws-label">{tag.name}</span>
                  <span className="ws-count">{tag.entry_count}</span>
                </button>
              </div>
            );
          }),
        )}

        {section(
          "Visões",
          visibleViews.length > 0 || !term,
          null,
          visibleViews.map((row) => {
            const active = view === row.key;
            return (
              <div key={row.key} className="ws-item">
                <button
                  type="button"
                  className={active ? "ws-row ws-row--active" : "ws-row"}
                  onClick={row.run}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="ws-ico">
                    <Icon name={row.icon} size={14} />
                  </span>
                  <span className="ws-label">{row.label}</span>
                </button>
              </div>
            );
          }),
        )}

        {nothingMatches ? <p className="ws-tree-empty">Nada aqui</p> : null}
      </div>

      <div className="ws-foot">
        <button
          type="button"
          className={syncState === "warn" ? "ws-sync appbar-cloud--off" : "ws-sync"}
          data-state={syncState}
          onClick={onOpenVault}
          aria-label={`Cofre: ${syncLabel}`}
          title={syncLabel}
        >
          <span className="ws-avatar" aria-hidden="true">
            {accountInitial(accountName)}
          </span>
          <span className="ws-account">{accountName}</span>
          <span className="ws-dot" aria-hidden="true" />
          {syncLabel && syncLabel !== accountName ? (
            <span className="ws-sync-label">{syncLabel}</span>
          ) : null}
        </button>
        <div className="ws-foot-actions">
          <button
            type="button"
            className="ws-icon-btn"
            onClick={onOpenSettings}
            aria-label="Configurações"
            title="Configurações"
          >
            <Icon name="gear" size={14} />
          </button>
        </div>
      </div>

      {newMenu ? (
        <ContextMenu
          x={newMenu.x}
          y={newMenu.y}
          label="Novo"
          items={newItems}
          onClose={() => setNewMenu(null)}
        />
      ) : null}
      {itemMenu?.notebook ? (
        <ContextMenu
          x={itemMenu.x}
          y={itemMenu.y}
          label={`Ações de ${itemMenu.notebook.name}`}
          items={itemItems(itemMenu.notebook)}
          onClose={() => setItemMenu(null)}
        />
      ) : null}
    </div>
  );
}

export default WorkspaceTree;
