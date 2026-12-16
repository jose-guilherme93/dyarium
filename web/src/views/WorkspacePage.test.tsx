import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { WorkspacePage } from "../views/WorkspacePage";
import { api } from "../api";
import type { Entry, Notebook, Tag } from "../types";

vi.mock("../api", () => ({
  api: {
    patchEntry: vi.fn(async () => ({ status: "ok", versions: {} })),
    deleteEntry: vi.fn(async () => undefined),
  },
}));

const NOTEBOOK: Notebook = {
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
};

const OUTRO: Notebook = {
  ...NOTEBOOK,
  id: "leitura",
  name: "Leitura",
  entry_count: 1,
};

function entry(
  id: string,
  title: string,
  date: string,
  extra: Partial<Entry> = {},
): Entry {
  return {
    id,
    title,
    status: "ready",
    source: "text",
    notebook_id: "ideias",
    original_filename: "",
    content_type: "",
    size_bytes: 0,
    duration_seconds: 0,
    sha256: "",
    recorded_at: date,
    created_at: date,
    updated_at: date,
    tags: [],
    preview: "",
    archived: false,
    ...extra,
  };
}

const ENTRIES: Entry[] = [
  entry("n1", "Por que o caderno vira livro", "2026-12-03T10:00:00Z", {
    tags: ["escrita", "produto"],
    preview: "A coleção deixa de ser pasta.",
    word_count: 420,
  }),
  entry("n2", "O que o caderno resolve", "2026-12-02T10:00:00Z", {
    tags: ["escrita"],
    word_count: 310,
  }),
  entry("n3", "Mapa de entidades", "2026-11-30T10:00:00Z", {
    word_count: 680,
    archived: true,
  }),
  entry("n4", "Sobre a atenção", "2026-11-29T10:00:00Z", {
    notebook_id: "leitura",
    word_count: 340,
  }),
];

const TAGS: Tag[] = [
  { id: "escrita", name: "escrita", color: "", entry_count: 2 },
  { id: "produto", name: "produto", color: "", entry_count: 1 },
];

function setup(overrides: Partial<Parameters<typeof WorkspacePage>[0]> = {}) {
  const props = {
    scope: { kind: "notebook" as const, notebook: NOTEBOOK },
    entries: ENTRIES,
    tags: TAGS,
    notebooks: [NOTEBOOK, OUTRO],
    loading: false,
    onOpenNote: vi.fn(),
    onNewNote: vi.fn(),
    onChanged: vi.fn(),
    onOpenTag: vi.fn(),
    onOpenTagManager: vi.fn(),
    onRenameNotebook: vi.fn(async () => undefined),
    onConvertToBook: vi.fn(),
    onDeleteNotebook: vi.fn(),
    ...overrides,
  };
  const view = render(<WorkspacePage {...props} />);
  return { ...props, ...view };
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.patchEntry).mockClear();
  vi.mocked(api.deleteEntry).mockClear();
});

afterEach(() => {
  vi.clearAllMocks();
  Reflect.deleteProperty(window, "matchMedia");
});

/** A tela do telefone e reconhecida por matchMedia; no jsdom ele nao existe. */
function mockNarrowScreen(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}

describe("WorkspacePage", () => {
  it("abre na lista com titulo editavel, chips e contagens reais", () => {
    setup();

    const titulo = screen.getByRole("textbox", { name: "Título do caderno" });
    expect(titulo).toHaveValue("Ideias");
    expect(screen.getByText("Caderno")).toBeInTheDocument();
    const chip = screen.getByText("notas").closest(".ws-chip");
    expect(chip).toHaveTextContent("2 notas");
    expect(screen.getByText("última 03 dez")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lista" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Abrir Por que o caderno vira livro" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Abrir Mapa de entidades" })).not.toBeInTheDocument();
  });

  it("renomeia o caderno de verdade ao sair do campo", async () => {
    const props = setup();
    const titulo = screen.getByRole("textbox", { name: "Título do caderno" });

    fireEvent.change(titulo, { target: { value: "Caderno novo" } });
    fireEvent.blur(titulo);

    await waitFor(() => expect(props.onRenameNotebook).toHaveBeenCalledWith(NOTEBOOK, "Caderno novo"));
  });

  it("conta so as notas que a tela mostra", () => {
    setup();
    expect(screen.getByText("notas").closest(".ws-chip")).toHaveTextContent("2 notas");

    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar no caderno" }), {
      target: { value: "entidades" },
    });
    expect(screen.getByText("Nada aqui")).toBeInTheDocument();
    expect(screen.getByText("notas").closest(".ws-chip")).toHaveTextContent("0 notas");
  });

  it("mostra esqueleto no formato da lista enquanto carrega", () => {
    setup({ entries: [], loading: true });

    expect(screen.getByRole("status", { name: "Carregando" })).toBeInTheDocument();
    expect(screen.queryByText("Carregando…")).not.toBeInTheDocument();
  });

  it("filtra pela busca e pelas tags", () => {
    setup();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar no caderno" }), {
      target: { value: "entidades" },
    });
    expect(screen.getByText("Nada aqui")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar no caderno" }), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Tags" }));
    const painel = screen.getByRole("dialog", { name: "Filtrar por tags" });
    fireEvent.click(within(painel).getByRole("button", { name: /produto/ }));

    expect(screen.getByRole("button", { name: "Abrir Por que o caderno vira livro" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Abrir O que o caderno resolve" })).not.toBeInTheDocument();
  });

  it("no telefone o filtro de tags sobe como folha e filtra igual", () => {
    mockNarrowScreen(true);
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Tags" }));
    const painel = screen.getByRole("dialog", { name: "Filtrar por tags" });
    fireEvent.click(within(painel).getByRole("button", { name: /produto/ }));

    expect(screen.getByRole("button", { name: "Abrir Por que o caderno vira livro" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Abrir O que o caderno resolve" })).not.toBeInTheDocument();
  });

  it("alterna arquivadas e ordena", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Arquivadas" }));
    expect(screen.getByRole("button", { name: "Abrir Mapa de entidades" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Arquivadas" }));
    fireEvent.click(screen.getByRole("button", { name: "Recentes" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "A-Z" }));

    const titulos = screen.getAllByRole("button", { name: /^Abrir / }).map((node) => node.getAttribute("aria-label"));
    expect(titulos[0]).toBe("Abrir O que o caderno resolve");
  });

  it("seleciona notas e mostra a barra de acoes", async () => {
    const props = setup();
    fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar Por que o caderno vira livro" }));

    expect(screen.getByText("1 nota")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Arquivar" }));
    await waitFor(() =>
      expect(api.patchEntry).toHaveBeenCalledWith("n1", { archived: true }),
    );
    expect(props.onChanged).toHaveBeenCalled();
  });

  it("troca para a tabela com cabecalho ordenavel", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Tabela" }));

    for (const coluna of ["Nome", "Estado", "Tags", "Data", "Palavras"]) {
      expect(screen.getByRole("columnheader", { name: new RegExp(coluna) })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("columnheader", { name: /Nome/ }));
    const linhas = screen.getAllByRole("row").slice(1);
    expect(within(linhas[0]).getByText("O que o caderno resolve")).toBeInTheDocument();
  });

  it("quadro move o cartao entre as colunas", async () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Quadro" }));

    expect(screen.getByRole("heading", { name: "Rascunho" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pronta" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Arquivada" })).toBeInTheDocument();

    const cartao = screen.getByRole("button", { name: "Abrir Por que o caderno vira livro" });
    fireEvent.dragStart(cartao, { dataTransfer: { setData: vi.fn() } });
    fireEvent.drop(screen.getByTestId("ws-col-arquivada"), { dataTransfer: { getData: () => "n1" } });

    await waitFor(() =>
      expect(api.patchEntry).toHaveBeenCalledWith("n1", { archived: true }),
    );
    expect(props.onChanged).toHaveBeenCalled();
  });

  it("calendario mostra o mes real e lista as notas do dia", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Calendário" }));

    expect(screen.getByRole("heading", { name: /dezembro.*2026/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "3 de dezembro" }));
    expect(screen.getByRole("button", { name: "Abrir Por que o caderno vira livro" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Abrir O que o caderno resolve" })).not.toBeInTheDocument();
  });

  it("pagina de tag usa o mesmo corpo filtrado e titulo #tag", () => {
    setup({ scope: { kind: "tag", tag: "escrita" } });

    expect(screen.getByRole("textbox", { name: "Título da tag" })).toHaveValue("#escrita");
    expect(screen.getByRole("button", { name: "Abrir Por que o caderno vira livro" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir O que o caderno resolve" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Abrir Mapa de entidades" })).not.toBeInTheDocument();
  });

  it("recentes mostra todas as notas com o caderno na linha", () => {
    setup({ scope: { kind: "recents" } });

    expect(screen.getByRole("textbox", { name: "Recentes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir Sobre a atenção" })).toBeInTheDocument();
    expect(screen.getAllByText("Leitura").length).toBeGreaterThan(0);
  });

  it("menu da pagina suporta renomear, converter e apagar", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Ações da página" }));

    const menu = screen.getByRole("menu", { name: "Ações da página" });
    expect(within(menu).getByRole("menuitem", { name: "Renomear" })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Converter em livro" }));
    expect(props.onConvertToBook).toHaveBeenCalledWith(NOTEBOOK);
  });

  it("lembra a ultima visao do caderno no navegador", () => {
    const primeiro = setup();
    fireEvent.click(screen.getByRole("button", { name: "Tabela" }));
    primeiro.unmount();

    setup();
    expect(screen.getByRole("button", { name: "Tabela" })).toHaveAttribute("aria-pressed", "true");
  });

  it("cria a nota do caderno aberto", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Nova nota" }));
    expect(props.onNewNote).toHaveBeenCalled();
  });

  it("o caderno de audios lista so as notas que tem audio", () => {
    setup({
      scope: { kind: "audios" },
      entries: [
        entry("n1", "Com áudio", "2026-12-14T10:29:00", { duration_seconds: 8 }),
        entry("n2", "Só texto", "2026-12-13T09:42:00"),
        entry("n3", "Outro áudio", "2026-12-12T18:00:00", { duration_seconds: 63 }),
      ],
    });

    expect(screen.getByRole("button", { name: /Abrir .*Com áudio/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Abrir .*Outro áudio/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Abrir Só texto/ })).not.toBeInTheDocument();
  });

  it("no telefone a nota nao tem os tres pontinhos e o toque longo abre o menu", async () => {
    setup({
      compact: true,
      entries: [entry("n1", "Gravação da manhã", "2026-12-13T07:41:00")],
    });

    const cartao = screen.getByRole("button", { name: "Abrir Gravação da manhã" }).closest(".ws-lrow")!;
    expect(within(cartao as HTMLElement).queryByRole("button", { name: /Ações de/ })).toBeNull();

    fireEvent.pointerDown(cartao as HTMLElement, { pointerType: "touch", clientX: 30, clientY: 60 });
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Abrir" })).toBeInTheDocument();
  });

  it("toque longo no telefone nao abre a nota por baixo do menu", async () => {
    const props = setup({
      compact: true,
      entries: [entry("n1", "Gravação da manhã", "2026-12-13T07:41:00")],
    });

    const cartao = screen.getByRole("button", { name: "Abrir Gravação da manhã" }).closest(".ws-lrow")!;
    fireEvent.pointerDown(cartao as HTMLElement, { pointerType: "touch", clientX: 30, clientY: 60 });
    await screen.findByRole("menu");
    fireEvent.click(screen.getByRole("button", { name: "Abrir Gravação da manhã" }));

    expect(props.onOpenNote).not.toHaveBeenCalled();
  });

  it("no desktop a acao de tres pontinhos continua visivel", () => {
    setup({ entries: [entry("n1", "Gravação da manhã", "2026-12-13T07:41:00")] });
    expect(screen.getByRole("button", { name: "Ações de Gravação da manhã" })).toBeInTheDocument();
  });

  it("no telefone o cartao mostra data, duracao, estado e progresso", () => {
    setup({
      compact: true,
      entries: [
        entry("n1", "Gravação da manhã", "2026-12-13T07:41:00", {
          duration_seconds: 252,
          tags: ["mudança", "orçamento"],
          preview: "Fechei com a Marina.",
        }),
        entry("n2", "Call com a imobiliária", "2026-12-12T19:02:00", {
          duration_seconds: 65,
        }),
      ],
      failures: { n2: "falhou" },
      progress: { n1: { stage: "transcribing", done: 64, total: 100 } },
    });

    // Sem o cabecalho da pagina: a barra do app diz o escopo.
    expect(screen.queryByRole("textbox", { name: "Título do caderno" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tabela" })).not.toBeInTheDocument();

    const cartao = screen.getByRole("button", { name: "Abrir Gravação da manhã" }).closest(".ws-lrow")!;
    // Data, duracao e progresso no mesmo compasso: sem linha extra no cartao.
    const quando = cartao.querySelector(".ws-row-when")!;
    expect(quando).toHaveTextContent("07:41");
    expect(quando).toHaveTextContent("4:12");
    expect(quando).toHaveTextContent("64%");
    expect(cartao.querySelector(".ws-row-foot")).toBeNull();

    // Falha vira um ponto vermelho ao lado do titulo, nao uma faixa.
    const falhou = screen.getByRole("button", { name: "Abrir Call com a imobiliária" }).closest(".ws-lrow")!;
    expect(falhou.querySelector(".ws-row-fail")).not.toBeNull();
  });

  it("a folha de filtros ordena, alterna arquivadas e troca a visao", async () => {
    const props = setup({ compact: true, mobileSheet: "filters", onMobileState: vi.fn() });

    const folha = await screen.findByRole("dialog", { name: "Filtrar" });
    fireEvent.click(within(folha).getByRole("button", { name: "Maior duração" }));
    await waitFor(() =>
      expect(props.onMobileState).toHaveBeenLastCalledWith(
        expect.objectContaining({ order: "duracao" }),
      ),
    );

    fireEvent.click(within(folha).getByRole("switch", { name: "Arquivadas" }));
    await waitFor(() =>
      expect(within(folha).getByRole("switch", { name: "Arquivadas" })).toHaveAttribute(
        "aria-checked",
        "true",
      ),
    );
  });

  it("a folha de tags filtra pelo toque", async () => {
    const props = setup({ compact: true, mobileSheet: "tags", onMobileState: vi.fn() });
    const folha = await screen.findByRole("dialog", { name: "Tags" });
    fireEvent.click(within(folha).getByRole("button", { name: /produto/ }));
    await waitFor(() =>
      expect(props.onMobileState).toHaveBeenLastCalledWith(
        expect.objectContaining({ tags: 1 }),
      ),
    );
  });

  it("desenha a lista em paginas, nao o acervo inteiro de uma vez", () => {
    const muitos = Array.from({ length: 200 }, (_, index) =>
      entry(
        `p${index}`,
        `Pagina ${index}`,
        new Date(Date.UTC(2026, 0, 1) - index * 86400000).toISOString(),
      ),
    );
    setup({ entries: muitos });

    expect(screen.getAllByRole("button", { name: /^Abrir Pagina/ })).toHaveLength(40);

    fireEvent.click(screen.getByRole("button", { name: "Mais" }));

    expect(screen.getAllByRole("button", { name: /^Abrir Pagina/ })).toHaveLength(80);
  });
});
