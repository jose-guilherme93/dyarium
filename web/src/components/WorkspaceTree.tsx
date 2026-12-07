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

type WorkspaceView = "map" | "writing" | "calendar" | "settings" | "vault" | "notes" | "trash";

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
  /** No desktop, a arvore vira um trilho quando recolhida. */
  collapsed?: boolean;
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
  collapsed = false,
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
  const nothingMatches =
    Boolean(term) &&
    visibleNotebooks.length === 0 &&
    visibleBooks.length === 0 &&
    visibleEpubs.length === 0 &&
    visibleProjects.length === 0 &&
    visibleTags.length === 0 &&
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
        {open
          ? recent.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={
                  view === "notes" && !activeTag && activeNoteId === entry.id
                    ? "ws-row ws-row--note ws-row--active ws-row--child"
                    : "ws-row ws-row--note ws-row--child"
                }
                onClick={() => onOpenNote(entry.id)}
                aria-label={`Abrir nota ${noteTitle(entry)}`}
                title={noteTitle(entry)}
              >
                <span className="ws-label">{noteTitle(entry)}</span>
              </button>
            ))
          : null}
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
        {open
          ? list.map((chapter) => (
              <button
                key={chapter.id}
                type="button"
                className="ws-row ws-row--note ws-row--child"
                onClick={() => onOpenChapter(notebook.id, chapter.id)}
                aria-label={`Abrir capítulo ${noteTitle(chapter)}`}
                title={`${chapterDate(chapter)} · ${noteTitle(chapter)}`}
              >
                <span className="ws-label">{noteTitle(chapter)}</span>
              </button>
            ))
          : null}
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

  const viewRows: { key: WorkspaceView; label: string; icon: "network" | "chart" | "calendar" | "trash" | "gear"; run: () => void }[] = [
    { key: "map", label: "Mapa", icon: "network", run: () => onOpenView("map") },
    { key: "writing", label: "Estatísticas", icon: "chart", run: () => onOpenView("writing") },
    { key: "calendar", label: "Calendário", icon: "calendar", run: () => onOpenView("calendar") },
    { key: "trash", label: "Lixeira", icon: "trash", run: onOpenTrash },
  ];

  if (collapsed && onToggleCollapsed) {
    return (
      <div className="ws-tree ws-tree--rail">
        <div className="ws-rail-head">
          <button
            type="button"
            className="ws-brand-toggle"
            onClick={onToggleCollapsed}
            aria-label="Expandir menu"
            title="Expandir menu"
          >
            <span className="ws-brand-mark" aria-hidden="true" />
          </button>
        </div>
        <div className="ws-rail-foot">
          <span className="ws-dot" data-state={syncState} title={syncLabel} aria-hidden="true" />
        </div>
      </div>
    );
  }

  return (
    <div className="ws-tree">
      <div className="ws-head">
        {onToggleCollapsed ? (
          <button
            type="button"
            className="ws-brand-toggle"
            onClick={onToggleCollapsed}
            aria-label="Recolher menu"
            title="Recolher menu"
          >
            <span className="ws-brand-mark" aria-hidden="true" />
          </button>
        ) : (
          <span className="ws-brand-mark" aria-hidden="true" />
        )}
        <button
          type="button"
          className="ws-brand"
          onClick={onOpenRecents}
          aria-label="dyarium, ir para Recentes"
        >
          dyarium
        </button>
        <button
          type="button"
          className="ws-icon-btn"
          onClick={() => searchRef.current?.focus()}
          aria-label="Buscar"
          title="Buscar"
        >
          <Icon name="search" size={14} />
        </button>
      </div>

      <label className="ws-search">
        <Icon name="search" size={12} />
        <input
          ref={searchRef}
          id="ws-tree-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar"
          aria-label="Buscar no workspace"
        />
        <kbd aria-hidden="true">⌘K</kbd>
      </label>

      <button
        ref={newRef}
        type="button"
        className="ws-btn ws-btn--primary ws-new"
        onClick={(event) => openMenuAt(event, setNewMenu)}
        aria-haspopup="menu"
        aria-expanded={newMenu !== null}
      >
        <Icon name="plus" size={12} />
        <span>Novo</span>
        <span className="ws-new-sp">
          <Icon name="chevron" size={12} />
        </span>
      </button>

      <div className="ws-scroll">
        <button
          type="button"
          className={
            view === "notes" && !activeTag && !activeNotebookId
              ? "ws-row ws-row--active ws-row--recents"
              : "ws-row ws-row--recents"
          }
          onClick={onOpenRecents}
          aria-current={view === "notes" && !activeTag && !activeNotebookId ? "page" : undefined}
          aria-label={`Recentes, ${countLabel(entries.length, "nota", "notas")}`}
        >
          <span className="ws-ico">
            <Icon name="clock" size={14} />
          </span>
          <span className="ws-label">Recentes</span>
          <span className="ws-count">{entries.length}</span>
        </button>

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
                      ? "ws-row ws-row--note ws-search-note ws-row--active"
                      : "ws-row ws-row--note ws-search-note"
                  }
                  onClick={() => onOpenNote(entry.id)}
                  aria-label={`Abrir nota ${noteTitle(entry)}`}
                  title={noteTitle(entry)}
                >
                  <span className="ws-label">{noteTitle(entry)}</span>
                </button>
              </div>
            ))}
          </section>
        ) : null}

        <section className="ws-section" aria-label="Cadernos">
          <div className="ws-sechead">
            <h3>Cadernos</h3>
            <button
              type="button"
              className="ws-icon-btn ws-add"
              onClick={onNewNotebook}
              aria-label="Novo caderno"
              title="Novo caderno"
            >
              <Icon name="plus" size={12} />
            </button>
          </div>
          {visibleNotebooks.map(notebookRow)}
        </section>

        <section className="ws-section" aria-label="Livros">
          <div className="ws-sechead">
            <h3>Livros</h3>
            <button
              type="button"
              className="ws-icon-btn ws-add"
              onClick={onNewBook}
              aria-label="Novo livro"
              title="Novo livro"
            >
              <Icon name="plus" size={12} />
            </button>
          </div>
          {visibleBooks.map(bookRow)}
        </section>

        <section className="ws-section" aria-label="Epubs">
          <div className="ws-sechead">
            <h3>Epubs</h3>
            {onImportEpub ? (
              <button
                type="button"
                className="ws-icon-btn ws-add"
                onClick={onImportEpub}
                aria-label="Importar EPUB"
                title="Importar EPUB"
              >
                <Icon name="plus" size={12} />
              </button>
            ) : null}
          </div>
          {visibleEpubs.map(bookRow)}
        </section>

        <section className="ws-section" aria-label="Projetos">
          <div className="ws-sechead">
            <h3>Projetos</h3>
          </div>
          {visibleProjects.map(projectRow)}
        </section>

        <section className="ws-section" aria-label="Tags">
          <div className="ws-sechead">
            <h3>Tags</h3>
          </div>
          {visibleTags.map((tag) => {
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
          })}
        </section>

        <section className="ws-section" aria-label="Visões">
          <div className="ws-sechead">
            <h3>Visões</h3>
          </div>
          {viewRows.map((row) => {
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
          })}
        </section>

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
          <span className="ws-dot" aria-hidden="true" />
          <span>{syncLabel}</span>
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
          {notifications}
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
