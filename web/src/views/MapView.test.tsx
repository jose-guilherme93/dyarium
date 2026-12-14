import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MapView } from "./MapView";
import { api, isLocalMode } from "../api";
import { ToastProvider } from "../components/Toasts";
import type { GraphResponse, Settings } from "../types";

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

afterEach(() => {
  Reflect.deleteProperty(window, "matchMedia");
});

vi.mock("../api", () => ({
  isLocalMode: vi.fn(() => false),
  api: {
    getGraph: vi.fn(),
    listNotebooks: vi.fn(),
    getSettings: vi.fn(),
    putSettings: vi.fn(async () => ({ status: "ok" })),
    getEntity: vi.fn(),
    getEntityMentions: vi.fn(),
    getAnalysis: vi.fn(),
    getMood: vi.fn(),
    setEntityIcon: vi.fn(),
    setEntityLabel: vi.fn(),
    changeEntityKind: vi.fn(),
    deleteEntity: vi.fn(),
    addEntityRejection: vi.fn(),
    removeEntityRejection: vi.fn(),
    renameEntity: vi.fn(),
    claimSelf: vi.fn(),
    undoEntityEdit: vi.fn(),
    listEntities: vi.fn(),
  },
}));

const settings: Settings = {
  owner_name: "José",
  all_notes_mine: true,
  map_mode: "plane",
  trim_silence: false,
  max_whisper_rss_mb: 0,
  whisper_model: "",
  whisper_language: "",
  transcribe_provider: "whisper",
  deepgram_model: "nova-3",
  deepgram_api_key_set: false,
  analyze_enabled: true,
  analyze_provider: "openai",
  analyze_local_runtime: "",
  analyze_base_url: "https://openrouter.ai/api/v1",
  analyze_model: "google/gemini-2.5-flash",
  analyze_api_key_set: true,
  analyze_concurrency: 0,
  analysis_themes: "",
  review_enabled: false,
  literal_transcript: false,
  mcp_paused: false,
  mcp_idle_hours: 12,
  mcp_history_sessions: 3,
  mcp_include_commits: true,
  mcp_include_links: true,
  mcp_store_full_path: false,
  mcp_machine_alias: "",
};

const graph: GraphResponse = {
  center: { id: "user", kind: "user", label: "José", mentions: 0, notes: 20 },
  nodes: [
    {
      id: "person:ana",
      kind: "person",
      label: "Ana",
      mentions: 12,
      notes: 8,
      sentiment: 0.4,
      last_seen: "2026-05-01T00:00:00Z",
    },
    {
      id: "place:recife",
      kind: "place",
      label: "Recife",
      mentions: 4,
      notes: 3,
      sentiment: -0.1,
      last_seen: "2026-04-01T00:00:00Z",
    },
    {
      id: "theme:familia",
      kind: "theme",
      label: "família",
      mentions: 6,
      notes: 5,
      sentiment: 0.2,
      last_seen: "2026-03-01T00:00:00Z",
    },
    {
      id: "decision:viajar",
      kind: "decision",
      label: "viajar em julho",
      mentions: 2,
      notes: 2,
      sentiment: 0.1,
      last_seen: "2026-02-01T00:00:00Z",
    },
  ],
  edges: [],
  total_nodes: 4,
  total_edges: 0,
  truncated: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.getGraph).mockResolvedValue(graph);
  vi.mocked(api.listNotebooks).mockResolvedValue({ notebooks: [] });
  vi.mocked(api.getSettings).mockResolvedValue(settings);
  vi.mocked(api.getEntity).mockResolvedValue({
    kind: "person",
    name: "Ana",
    entries: 8,
    mentions: 12,
    sentiment: 0.4,
    last_seen: "2026-05-01T00:00:00Z",
    entry_list: [{ id: "entry-1", title: "Uma nota", date: "2026-05-01T00:00:00Z", count: 3 }],
  });
  vi.mocked(api.getEntityMentions).mockResolvedValue({
    mentions: [
      {
        entry_id: "entry-1",
        title: "Uma nota",
        date: "2026-05-01T00:00:00Z",
        source: "transcript",
        text: "fui ao recife com maria",
        term: "Maria",
        start_ms: 65000,
        end_ms: 70000,
        comment: "Uma tarde no Recife com Maria.",
      },
    ],
  });
  vi.mocked(api.getAnalysis).mockResolvedValue({ key_moments: [], sections: [] } as never);
  vi.mocked(api.getMood).mockResolvedValue({ mood: [] });
  vi.mocked(api.undoEntityEdit).mockResolvedValue({ status: "ok" });
  vi.mocked(api.listEntities).mockResolvedValue({ entities: [], rejections: [] });
  vi.mocked(api.deleteEntity).mockResolvedValue({
    status: "ok",
    edit_id: "edit-del",
    rejection: { kind: "person", name: "Ana", name_key: "ana" },
  });
  vi.mocked(api.changeEntityKind).mockResolvedValue({
    id: "place:ana",
    kind: "place",
    name: "Ana",
    entries: 8,
    mentions: 12,
    sentiment: 0,
    last_seen: null,
    edit_id: "edit-kind",
  });
  vi.mocked(api.setEntityLabel).mockResolvedValue({
    kind: "person",
    name: "Ana",
    label: "escola",
    entries: 8,
    mentions: 12,
    sentiment: 0.4,
    last_seen: null,
    edit_id: "edit-label",
  });
  vi.mocked(api.addEntityRejection).mockResolvedValue({ status: "ok", edit_id: "edit-rej" });
  vi.mocked(api.removeEntityRejection).mockResolvedValue({ status: "ok", edit_id: "edit-unrej" });
  vi.mocked(api.renameEntity).mockResolvedValue({
    kind: "person",
    name: "Ana",
    entries: 8,
    mentions: 12,
    sentiment: 0.4,
    last_seen: null,
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

function fakeContext() {
  return {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    setLineDash: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    measureText: vi.fn(() => ({ width: 10 })),
    bezierCurveTo: vi.fn(),
    closePath: vi.fn(),
    ellipse: vi.fn(),
    quadraticCurveTo: vi.fn(),
    rect: vi.fn(),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    font: "",
    textAlign: "",
    textBaseline: "",
    lineCap: "",
    lineJoin: "",
  };
}

describe("MapView insights", () => {
  it("esconde as camadas do grafo quando nao ha relacoes", async () => {
    vi.mocked(api.getGraph).mockResolvedValue({ ...graph, nodes: [], edges: [], total_nodes: 0 });
    const { container } = render(<MapView refreshKey={0} onOpen={() => undefined} />);

    await screen.findByText(/relações ainda/);
    expect(container.querySelector(".map-layers")).toHaveClass("map-layers--empty");
  });

  it("lista as entidades no trilho e abre o detalhe ao clicar", async () => {
    render(<MapView refreshKey={0} onOpen={() => undefined} />);

    expect(await screen.findByRole("heading", { name: "Insights" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Pessoas/ }));

    const entity = await screen.findByRole("button", { name: /Ana/ });
    expect(entity).toHaveTextContent("12 menções");
    fireEvent.click(entity);

    await waitFor(() => expect(api.getEntity).toHaveBeenCalledWith("person", "Ana"));
    expect(await screen.findByRole("heading", { name: "Ana" })).toBeInTheDocument();
  });

  it("troca de aba sem perder a lista do mapa", async () => {
    render(<MapView refreshKey={0} onOpen={() => undefined} />);

    fireEvent.click(await screen.findByRole("tab", { name: /Lugares/ }));

    expect(await screen.findByText("Recife")).toBeInTheDocument();
    expect(screen.queryByText("Ana")).not.toBeInTheDocument();
  });

  it("mostra o humor na aba do trilho", async () => {
    vi.mocked(api.getMood).mockResolvedValue({
      mood: [
        { date: "2026-05-01", sentiment: 0.4, entries: 2 },
        { date: "2026-05-02", sentiment: -0.2, entries: 1 },
      ],
    });

    render(<MapView refreshKey={0} onOpen={() => undefined} />);

    fireEvent.click(await screen.findByRole("tab", { name: /Humor/ }));

    expect(await screen.findByText(/Tom médio das 2 análises/)).toBeInTheDocument();
  });

  it("mostra o trecho onde a entidade aparece e a leitura da analise", async () => {
    render(<MapView refreshKey={0} onOpen={() => undefined} />);

    fireEvent.click(await screen.findByRole("tab", { name: /Pessoas/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Ana/ }));

    expect(await screen.findByText("Trechos")).toBeInTheDocument();
    expect(await screen.findByText(/Uma tarde no Recife com Maria/)).toBeInTheDocument();
    expect(await screen.findByText(/fui ao recife com/i)).toBeInTheDocument();
    expect(screen.getByText("1:05")).toBeInTheDocument();
  });

  it("seleciona a entidade que veio de uma nota", async () => {
    const applied = vi.fn();
    render(
      <MapView
        refreshKey={0}
        onOpen={() => undefined}
        focus={{ kind: "place", name: "Recife" }}
        onFocusApplied={applied}
      />,
    );

    await waitFor(() => expect(api.getEntity).toHaveBeenCalledWith("place", "Recife"));
    expect(applied).toHaveBeenCalled();
  });

  it("oferece desfazer depois de renomear", async () => {
    vi.mocked(api.renameEntity).mockResolvedValueOnce({
      id: "person:ana",
      kind: "person",
      name: "Ana Maria",
      icon: "",
      entries: 8,
      mentions: 12,
      sentiment: 0.4,
      last_seen: "2026-05-01T00:00:00Z",
      edit_id: "edit-1",
    });

    render(
      <ToastProvider>
        <MapView refreshKey={0} onOpen={() => undefined} />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole("tab", { name: /Pessoas/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Ana/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Editar entidade" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Nome real/ }));

    const input = screen.getByRole("textbox", { name: "Nome da bola" });
    fireEvent.change(input, { target: { value: "Ana Maria" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Salvo.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(api.undoEntityEdit).toHaveBeenCalledWith("edit-1"));
  });

  it("exclui pelo menu, sem confirmacao, e desfaz pelo toast", async () => {
    render(
      <ToastProvider>
        <MapView refreshKey={0} onOpen={() => undefined} />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole("tab", { name: /Pessoas/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Ana/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Editar entidade" }));

    // Excluir e o primeiro item e vermelho; nao ha confirmacao no caminho.
    const items = await screen.findAllByRole("menuitem");
    expect(items[0]).toHaveTextContent("Excluir");
    fireEvent.click(items[0]);

    await waitFor(() => expect(api.deleteEntity).toHaveBeenCalledWith("person", "Ana"));
    expect(await screen.findByText("Excluído.")).toBeInTheDocument();
    expect(screen.queryByText("Confirmar exclusão")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(api.undoEntityEdit).toHaveBeenCalledWith("edit-del"));
  });

  it("troca o tipo no editor e grava pela rota de tipo", async () => {
    render(
      <ToastProvider>
        <MapView refreshKey={0} onOpen={() => undefined} />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole("tab", { name: /Pessoas/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Ana/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Editar entidade" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Tipo" }));

    fireEvent.click(await screen.findByRole("button", { name: "Lugar" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(api.changeEntityKind).toHaveBeenCalledWith("person", "Ana", "place"));
    expect(await screen.findByText("Salvo.")).toBeInTheDocument();
  });

  it("salva o rotulo livre pelo editor", async () => {
    render(
      <ToastProvider>
        <MapView refreshKey={0} onOpen={() => undefined} />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole("tab", { name: /Pessoas/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Ana/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Editar entidade" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Rótulo" }));

    fireEvent.change(await screen.findByRole("textbox", { name: "Rótulo da entidade" }), {
      target: { value: "escola" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(api.setEntityLabel).toHaveBeenCalledWith("person", "Ana", "escola"));
  });

  it("abre o editor no tipo quando a nota pede 'é outra coisa' (foco)", async () => {
    const applied = vi.fn();
    render(
      <MapView
        refreshKey={0}
        onOpen={() => undefined}
        focus={{ kind: "person", name: "Ana", edit: "kind" }}
        onFocusApplied={applied}
      />,
    );

    // O foco seleciona a bola e abre o editor no mesmo lote. O painel nao pode
    // se fechar na troca de selecao: reconsulta o no depois que os efeitos
    // assentam, senao a assercao cai num elemento desanexado que so existiu
    // por um commit.
    await waitFor(() => expect(applied).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const group = screen.getByRole("group", { name: "Tipo da entidade" });
    expect(within(group).getByRole("button", { name: "Pessoa" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByRole("button", { name: "não é isso?" })).not.toBeInTheDocument();
  });

  it("'não é isso?' no grafo abre o editor no tipo", async () => {
    render(
      <ToastProvider>
        <MapView refreshKey={0} onOpen={() => undefined} />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole("tab", { name: /Pessoas/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Ana/ }));
    fireEvent.click(await screen.findByRole("button", { name: "não é isso?" }));

    const group = await screen.findByRole("group", { name: "Tipo da entidade" });
    expect(within(group).getByRole("button", { name: "Pessoa" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("lista, adiciona e libera rejeicoes na memoria", async () => {
    vi.mocked(api.listEntities).mockResolvedValue({
      entities: [],
      rejections: [{ kind: "person", name: "você", name_key: "voce" }],
    });

    render(
      <ToastProvider>
        <MapView refreshKey={0} onOpen={() => undefined} />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole("tab", { name: /Memória/ }));

    expect(await screen.findByText("você")).toBeInTheDocument();
    expect(screen.getByTitle(/antes de gravar a análise/)).toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox", { name: "Nome para nunca extrair" }), {
      target: { value: "ele" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    await waitFor(() => expect(api.addEntityRejection).toHaveBeenCalledWith("person", "ele"));

    fireEvent.click(screen.getByRole("button", { name: /Liberar você/ }));
    await waitFor(() => expect(api.removeEntityRejection).toHaveBeenCalledWith("person", "você"));
  });

  it("desenha a onda na camada do no selecionado", async () => {
    const contexts = new WeakMap<HTMLCanvasElement, ReturnType<typeof fakeContext>>();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      let ctx = contexts.get(this);
      if (!ctx) {
        ctx = fakeContext();
        contexts.set(this, ctx);
      }
      return ctx as unknown as CanvasRenderingContext2D;
    });

    const { container } = render(<MapView refreshKey={0} onOpen={() => undefined} />);
    fireEvent.click(await screen.findByRole("tab", { name: /Lugares/ }));
    const entity = await screen.findByRole("button", { name: /Recife/ });
    const ripple = container.querySelector(".map-ripple-canvas") as HTMLCanvasElement;

    fireEvent.click(entity);

    await waitFor(
      () => {
        const ctx = contexts.get(ripple);
        expect(ctx?.arc).toHaveBeenCalled();
      },
      { timeout: 3000 },
    );
  });

  it("no cofre esconde a curadoria e mantem leitura, foco e filtros", async () => {
    vi.mocked(isLocalMode).mockReturnValue(true);
    render(<MapView refreshKey={0} onOpen={() => undefined} />);

    // O que e leitura continua: filtros e abas do trilho.
    expect(await screen.findByRole("tab", { name: /Lugares/ })).toBeInTheDocument();
    expect(screen.getByLabelText("Caderno do mapa")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /Memória/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Pessoas/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Ana/ }));

    expect(await screen.findByRole("heading", { name: "Ana" })).toBeInTheDocument();
    // O que depende de servidor de entidades some.
    expect(screen.queryByRole("button", { name: "Editar entidade" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ícone da bola" })).not.toBeInTheDocument();
    expect(screen.queryByText("não é isso?")).not.toBeInTheDocument();
    // Expandir (foco) e o zoom seguem valendo.
    expect(await screen.findByRole("button", { name: "Expandir" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aproximar" })).toBeInTheDocument();

    vi.mocked(isLocalMode).mockReturnValue(false);
  });

  it("no telefone a grade de icones da bola sobe como folha", async () => {
    mockNarrowScreen(true);
    render(
      <MapView
        refreshKey={0}
        onOpen={() => undefined}
        focus={{ kind: "place", name: "Recife" }}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Ícone da bola" }));

    const sheet = await screen.findByRole("dialog", { name: "Escolher ícone" });
    expect(within(sheet).getByRole("button", { name: "Ícone do tipo" })).toBeInTheDocument();

    fireEvent.pointerDown(document.querySelector(".dy-sheet-backdrop") as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Escolher ícone" })).toBeNull());
  });
});

describe("MapView no telefone", () => {
  it("mostra as pilulas e o zoom sobre o desenho, sem a barra de desktop", async () => {
    mockNarrowScreen(true);
    const { container } = render(<MapView refreshKey={0} onOpen={() => undefined} />);

    expect(await screen.findByRole("button", { name: "Memória" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filtros" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ajustar à tela" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aproximar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Afastar" })).toBeInTheDocument();
    // Titulo e seletores de desktop nao existem nesta tela.
    expect(container.querySelector(".map-head")).toBeNull();
    expect(container.querySelector(".map-toolbar")).toBeNull();
  });

  it("abre a bola como folha, com o nome e as mencoes, e fecha limpando a selecao", async () => {
    mockNarrowScreen(true);
    const onOpen = vi.fn();
    render(<MapView refreshKey={0} onOpen={onOpen} focus={{ kind: "person", name: "Ana" }} />);

    // O toque na bola e o foco vindo de uma nota entram pelo mesmo selectNode;
    // o jsdom nao mede o canvas, entao o teste escolhe a bola pelo foco.
    const sheet = await screen.findByRole("dialog", { name: "Detalhe do mapa" });
    expect(within(sheet).getByRole("heading", { name: "Ana" })).toBeInTheDocument();
    expect(within(sheet).getByText("12")).toBeInTheDocument();
    expect(within(sheet).getByText("Trechos")).toBeInTheDocument();
    // A folha cobre o desenho: as pilulas saem de cena.
    expect(screen.queryByRole("button", { name: "Filtros" })).toBeNull();

    const excerpt = await within(sheet).findByText(/fui ao recife com/i);
    fireEvent.click(excerpt);
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("entry-1"));

    fireEvent.click(within(sheet).getByRole("button", { name: "Fechar detalhe" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Detalhe do mapa" })).toBeNull(),
    );
    expect(await screen.findByRole("button", { name: "Filtros" })).toBeInTheDocument();
  });

  it("a pilula Memoria abre a folha do painel de curadoria", async () => {
    mockNarrowScreen(true);
    vi.mocked(api.listEntities).mockResolvedValue({
      entities: [],
      rejections: [{ kind: "person", name: "você", name_key: "voce" }],
    });
    render(<MapView refreshKey={0} onOpen={() => undefined} />);

    fireEvent.click(await screen.findByRole("button", { name: "Memória" }));

    const sheet = await screen.findByRole("dialog", { name: "Memória" });
    expect(await within(sheet).findByText("você")).toBeInTheDocument();
    expect(
      within(sheet).getByRole("textbox", { name: "Nome para nunca extrair" }),
    ).toBeInTheDocument();
  });

  it("a pilula Filtros abre a folha com todos os controles da barra", async () => {
    mockNarrowScreen(true);
    render(<MapView refreshKey={0} onOpen={() => undefined} />);

    fireEvent.click(await screen.findByRole("button", { name: "Filtros" }));

    const sheet = await screen.findByRole("dialog", { name: "Filtros" });
    expect(within(sheet).getByRole("group", { name: "Tipos no mapa" })).toBeInTheDocument();
    expect(within(sheet).getByLabelText("Caderno do mapa")).toBeInTheDocument();
    expect(within(sheet).getByLabelText("Período do mapa")).toBeInTheDocument();
    expect(within(sheet).getByLabelText("Buscar no mapa")).toBeInTheDocument();
    // Enquanto a folha esta aberta as pilulas nao ficam sob o veu.
    expect(screen.queryByRole("button", { name: "Ajustar à tela" })).toBeNull();
  });

  it("no desktop o detalhe continua no trilho e nenhuma folha abre", async () => {
    const { container } = render(
      <MapView refreshKey={0} onOpen={() => undefined} focus={{ kind: "person", name: "Ana" }} />,
    );

    expect(await screen.findByText("Trechos")).toBeInTheDocument();
    expect(screen.getByLabelText("Detalhe do mapa").tagName).toBe("ASIDE");
    expect(screen.queryByRole("dialog", { name: "Detalhe do mapa" })).toBeNull();
    expect(container.querySelector(".map-mobile")).toBeNull();
    // A pilula Memoria nao existe no desktop; "Ajustar a tela" e o zoom pequeno.
    expect(screen.queryByRole("button", { name: "Memória" })).toBeNull();
    expect(screen.getByRole("button", { name: "Ajustar à tela" })).toBeInTheDocument();
  });
});

describe("MapView estilo do mapa", () => {
  it("abre no plano e a config mostra os dois estilos", async () => {
    render(<MapView refreshKey={0} onOpen={() => undefined} />);

    const group = await screen.findByRole("group", { name: "Estilo do mapa" });
    expect(within(group).getByRole("button", { name: "Plano" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(group).getByRole("button", { name: "Esfera" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByLabelText("Mapa de relações das notas")).toBeInTheDocument();
    expect(screen.queryByLabelText("Mapa de relacoes em esfera")).toBeNull();
  });

  it("escolher esfera grava o ajuste e troca o desenho", async () => {
    render(<MapView refreshKey={0} onOpen={() => undefined} />);

    fireEvent.click(await screen.findByRole("button", { name: "Esfera" }));

    await waitFor(() =>
      expect(api.putSettings).toHaveBeenCalledWith({ map_mode: "sphere" }),
    );
    expect(await screen.findByLabelText("Mapa de relacoes em esfera")).toBeInTheDocument();
    expect(screen.queryByLabelText("Mapa de relações das notas")).toBeNull();
  });

  it("map_mode sphere vindo das configs abre direto na esfera", async () => {
    vi.mocked(api.getSettings).mockResolvedValue({ ...settings, map_mode: "sphere" });
    render(<MapView refreshKey={0} onOpen={() => undefined} />);

    expect(await screen.findByLabelText("Mapa de relacoes em esfera")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Esfera" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("falha ao gravar o estilo avisa sem desfazer a troca", async () => {
    vi.mocked(api.putSettings).mockRejectedValueOnce(new Error("fora"));
    render(
      <ToastProvider>
        <MapView refreshKey={0} onOpen={() => undefined} />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Esfera" }));

    expect(await screen.findByLabelText("Mapa de relacoes em esfera")).toBeInTheDocument();
    expect(await screen.findByText("Não foi possível guardar o estilo do mapa.")).toBeInTheDocument();
  });
});
