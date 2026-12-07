import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { WorkspaceTree } from "./WorkspaceTree";
import type { Entry, Notebook, Tag } from "../types";

const NOTEBOOKS: Notebook[] = [
  {
    id: "ideias",
    name: "Ideias",
    color: "",
    is_default: false,
    kind: "notes",
    subtitle: "",
    author: "",
    synopsis: "",
    language: "",
    goal_words: 0,
    book_status: "drafting",
    entry_count: 3,
    chapter_count: 0,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
  },
  {
    id: "avulso",
    name: "Notas ao acaso",
    color: "",
    is_default: true,
    kind: "notes",
    subtitle: "",
    author: "",
    synopsis: "",
    language: "",
    goal_words: 0,
    book_status: "drafting",
    entry_count: 1,
    chapter_count: 0,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
  },
  {
    id: "cidade",
    name: "O caderno e a cidade",
    color: "",
    is_default: false,
    kind: "book",
    subtitle: "",
    author: "José",
    synopsis: "",
    language: "",
    goal_words: 60000,
    book_status: "drafting",
    entry_count: 4,
    chapter_count: 4,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
  },
  {
    id: "mcp",
    name: "Projetos",
    color: "",
    is_default: false,
    kind: "mcp",
    subtitle: "",
    author: "",
    synopsis: "",
    language: "",
    goal_words: 0,
    book_status: "drafting",
    entry_count: 12,
    chapter_count: 0,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
  },
];

function entry(id: string, title: string, notebook_id: string, date: string, tags: string[] = []): Entry {
  return {
    id,
    title,
    status: "ready",
    source: "text",
    notebook_id,
    original_filename: "",
    content_type: "",
    size_bytes: 0,
    duration_seconds: 0,
    sha256: "",
    recorded_at: date,
    created_at: date,
    updated_at: date,
    tags,
    preview: "",
    archived: false,
  };
}

const ENTRIES: Entry[] = [
  entry("n1", "Por que o caderno vira livro", "ideias", "2026-12-03T10:00:00Z", ["escrita"]),
  entry("n2", "O que o caderno resolve", "ideias", "2026-12-02T10:00:00Z"),
  entry("n3", "Mapa de entidades", "ideias", "2026-11-30T10:00:00Z"),
  entry("n4", "Sábado de manhã", "avulso", "2026-12-01T10:00:00Z"),
];

const TAGS: Tag[] = [
  { id: "escrita", name: "escrita", color: "", entry_count: 2 },
  { id: "produto", name: "produto", color: "", entry_count: 1 },
];

function setup(overrides: Partial<Parameters<typeof WorkspaceTree>[0]> = {}) {
  const props = {
    notebooks: NOTEBOOKS,
    entries: ENTRIES,
    tags: TAGS,
    activeNotebookId: "ideias",
    activeTag: null as string | null,
    activeNoteId: null as string | null,
    view: "notes" as const,
    refreshKey: 0,
    syncLabel: "Drive",
    syncState: "ok" as const,
    focusSearchKey: 0,
    onOpenRecents: vi.fn(),
    onOpenNotebook: vi.fn(),
    onOpenTag: vi.fn(),
    onOpenNote: vi.fn(),
    onOpenChapter: vi.fn(),
    onOpenView: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenTrash: vi.fn(),
    onOpenVault: vi.fn(),
    onNewNote: vi.fn(),
    onNewNotebook: vi.fn(),
    onNewBook: vi.fn(),
    onRenameNotebook: vi.fn(),
    onDeleteNotebook: vi.fn(),
    ...overrides,
  };
  render(<WorkspaceTree {...props} />);
  return props;
}

describe("WorkspaceTree", () => {
  it("separa livros importados de EPUB na estante Epubs", () => {
    const epub: Notebook = {
      ...NOTEBOOKS[2],
      id: "epub-cidade",
      name: "A cidade importada",
      subtitle: "EPUB",
    };
    setup({ notebooks: [...NOTEBOOKS, epub] });

    const epubs = screen.getByRole("region", { name: "Epubs" });
    expect(within(epubs).getByRole("button", { name: /^A cidade importada,/ })).toBeInTheDocument();

    const livros = screen.getByRole("region", { name: "Livros" });
    expect(within(livros).queryByRole("button", { name: /^A cidade importada,/ })).not.toBeInTheDocument();
  });

  it("mostra as secoes na ordem do prototipo com as contagens reais", () => {
    setup();

    const headings = screen.getAllByRole("heading", { level: 3 }).map((node) => node.textContent);
    expect(headings).toEqual(["Cadernos", "Livros", "Epubs", "Projetos", "Tags", "Visões"]);

    const ideias = screen.getByRole("button", { name: /^Ideias,/ });
    expect(within(ideias).getByText("3")).toBeInTheDocument();
    const livro = screen.getByRole("button", { name: /^O caderno e a cidade,/ });
    expect(within(livro).getByText("4")).toBeInTheDocument();
    const projeto = screen.getByRole("button", { name: /^Projetos,/ });
    expect(within(projeto).getByText("12")).toBeInTheDocument();
    const tag = screen.getByRole("button", { name: /escrita/ });
    expect(within(tag).getByText("2")).toBeInTheDocument();
  });

  it("expande o caderno e mostra as duas notas mais recentes", () => {
    setup();

    // O caderno aberto ja nasce expandido; recolher e expandir de novo prova
    // que as duas notas recentes voltam.
    fireEvent.click(screen.getByRole("button", { name: "Recolher Ideias" }));
    expect(screen.queryByRole("button", { name: "Abrir nota Por que o caderno vira livro" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expandir Ideias" }));

    expect(screen.getByRole("button", { name: "Abrir nota Por que o caderno vira livro" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir nota O que o caderno resolve" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Abrir nota Mapa de entidades" })).not.toBeInTheDocument();
  });

  it("a busca do workspace encontra a nota pelo titulo", () => {
    setup();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar no workspace" }), {
      target: { value: "sabado" },
    });

    expect(screen.getByRole("button", { name: "Abrir nota Sábado de manhã" })).toBeInTheDocument();
    expect(screen.queryByText("Nada aqui")).not.toBeInTheDocument();
  });

  it("abre a nota recente pelo titulo e a tag pela linha", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Abrir nota Por que o caderno vira livro" }));
    expect(props.onOpenNote).toHaveBeenCalledWith("n1");

    fireEvent.click(screen.getByRole("button", { name: /Abrir tag escrita/ }));
    expect(props.onOpenTag).toHaveBeenCalledWith("escrita");
  });

  it("abre o menu Novo sem criar nada inline", () => {
    const props = setup();

    fireEvent.click(screen.getByRole("button", { name: "Novo" }));

    const menu = screen.getByRole("menu", { name: "Novo" });
    for (const nome of ["Nota", "Caderno", "Livro"]) {
      expect(within(menu).getByRole("menuitem", { name: nome })).toBeInTheDocument();
    }
    expect(within(menu).queryByRole("menuitem", { name: "Projeto" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Novo projeto" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    fireEvent.click(within(menu).getByRole("menuitem", { name: "Caderno" }));
    expect(props.onNewNotebook).toHaveBeenCalled();
  });

  it("os atalhos da linha Recentes abrem mapa e calendario", () => {
    const props = setup();

    fireEvent.click(screen.getAllByRole("button", { name: "Mapa" })[0]);
    expect(props.onOpenView).toHaveBeenCalledWith("map");

    fireEvent.click(screen.getAllByRole("button", { name: "Calendário" })[0]);
    expect(props.onOpenView).toHaveBeenCalledWith("calendar");
  });

  it("os + das secoes criam caderno, livro e importam EPUB", () => {
    const props = setup({ onImportEpub: vi.fn() });

    fireEvent.click(screen.getByRole("button", { name: "Novo caderno" }));
    expect(props.onNewNotebook).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Novo livro" }));
    expect(props.onNewBook).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Importar EPUB" }));
    expect(props.onImportEpub).toHaveBeenCalled();
  });

  it("sem conta o pe mostra Voce e o estado local sem repetir o nome", () => {
    setup({ syncLabel: "local", syncState: "local" });

    expect(screen.getByText("Você")).toBeInTheDocument();
    expect(screen.getByText("local")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cofre: local" })).toBeInTheDocument();
  });

  it("mostra a conta e o estado do cofre no pe", () => {
    const props = setup({
      account: { name: "Ana Prado", email: "ana@example.com" },
      syncLabel: "Drive",
      syncState: "ok",
    });

    expect(screen.getByText("Ana Prado")).toBeInTheDocument();
    expect(screen.getByText("Drive")).toBeInTheDocument();
    const cofre = screen.getByRole("button", { name: /Cofre: Drive/ });
    fireEvent.click(cofre);
    expect(props.onOpenVault).toHaveBeenCalled();
  });

  it("leva as visoes e o rodape para as telas existentes", () => {
    const props = setup({ activeNotebookId: "", view: "map" });

    fireEvent.click(screen.getByRole("button", { name: /^Recentes/ }));
    expect(props.onOpenRecents).toHaveBeenCalled();

    // O Mapa aparece no atalho da linha Recentes e na secao Visoes.
    fireEvent.click(screen.getAllByRole("button", { name: "Mapa" })[0]);
    expect(props.onOpenView).toHaveBeenCalledWith("map");

    fireEvent.click(screen.getByRole("button", { name: "Lixeira" }));
    expect(props.onOpenTrash).toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole("button", { name: "Configurações" })[0]);
    expect(props.onOpenSettings).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Cofre: Drive/ }));
    expect(props.onOpenVault).toHaveBeenCalled();
  });

  it("seleciona o livro e o projeto no main", () => {
    const props = setup();

    fireEvent.click(screen.getByRole("button", { name: /^O caderno e a cidade,/ }));
    expect(props.onOpenNotebook).toHaveBeenCalledWith("cidade");

    fireEvent.click(screen.getByRole("button", { name: /^Projetos,/ }));
    expect(props.onOpenNotebook).toHaveBeenCalledWith("mcp");
  });

  it("filtra a arvore pela busca", () => {
    setup();
    const busca = screen.getByRole("searchbox", { name: "Buscar no workspace" });
    fireEvent.change(busca, { target: { value: "leitura" } });

    expect(screen.queryByRole("button", { name: /^Ideias,/ })).not.toBeInTheDocument();
    expect(screen.getByText("Nada aqui")).toBeInTheDocument();
  });

  it("marca a linha ativa com aria-current", () => {
    setup();
    expect(screen.getByRole("button", { name: /^Ideias,/ })).toHaveAttribute("aria-current", "page");
  });
});
