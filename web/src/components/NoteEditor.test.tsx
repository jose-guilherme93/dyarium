import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NoteEditor } from "./NoteEditor";
import { api } from "../api";

// O worker do navegador fica desligado por padrao; um teste liga o "preparando"
// para ver o botao Analisar bloqueado durante o download dos modelos.
const workerState = vi.hoisted(() => ({
  current: null as null | { phase: string },
}));

vi.mock("../lib/browserWorker", () => ({
  getWorkerState: () => workerState.current,
  subscribeWorker: (listener: (state: unknown) => void) => {
    listener(workerState.current);
    return () => undefined;
  },
  beginWorkerEntry: async () => false,
  cancelWorkerEntry: async () => undefined,
  replaceWorkerEntry: () => undefined,
  handOffWorker: async () => undefined,
  startWorker: async () => undefined,
  stopWorker: async () => undefined,
}));

// The rich editor is replaced by a button that reports a body change in
// markdown (the format the note speaks), so the test exercises the note's save
// orchestration without rendering BlockNote.
vi.mock("../editor/NotesEditor", () => ({
  NotesEditor: ({
    initialContent,
    onChange,
  }: {
    initialContent?: { content?: string }[];
    onChange?: (markdown: string) => void;
  }) => {
    const content = (initialContent ?? []).map((block) => block.content ?? "").join(" ");
    return (
      <div>
        <span data-testid="editor-body">{content}</span>
        <button type="button" onClick={() => onChange?.(`${content} editado`.trim())}>
          editar corpo
        </button>
      </div>
    );
  },
  mediaRefs: () => [],
}));

// Markdown <-> blocks without BlockNote: one block per body, enough to see which
// text the editor was mounted with.
vi.mock("../editor/markdownBlocks", () => ({
  markdownToNoteBlocks: (markdown: string) => [{ type: "paragraph", content: markdown }],
  resetMarkdownCache: () => {},
}));

vi.mock("./TagEditor", () => ({ TagEditor: () => null }));

// O motor do aparelho tem testes proprios; aqui ele vira duble para o menu da
// nota escolher entre transcrever aqui e devolver a nota ao servidor.
const device = vi.hoisted(() => ({
  available: false,
  local: false,
  transcribe: vi.fn(async () => ({ text: "pronto" })),
  fallback: vi.fn(async () => undefined),
  listeners: new Set<(entryId: string, state: { status: string; progress?: unknown }) => void>(),
}));

vi.mock("../local/deviceTranscribe", () => ({
  deviceTranscriptionAvailable: () => device.available,
  deviceTranscribeState: () => ({ status: "idle" }),
  transcribeEntryOnDevice: device.transcribe,
  transcribeFallback: device.fallback,
  subscribeDeviceTranscribe: (
    listener: (entryId: string, state: { status: string; progress?: unknown }) => void,
  ) => {
    device.listeners.add(listener);
    return () => {
      device.listeners.delete(listener);
    };
  },
}));

vi.mock("../api", () => ({
  attachmentUrl: (id: string) => `/api/v1/attachments/${id}`,
  isLocalMode: () => device.local,
  api: {
    getSettings: vi.fn(async () => ({ owner_name: "", all_notes_mine: true })),
    getEntry: vi.fn(async () => ({
      id: "e1",
      title: "Nota escrita",
      status: "ready",
      source: "text",
      parent_id: "",
      notebook_id: "notas-ao-acaso",
      content_type: "",
      original_filename: "",
      duration_seconds: 0,
      recorded_at: null,
      created_at: "2026-10-15T12:00:00Z",
      updated_at: "2026-10-15T12:00:00Z",
    })),
    getAnalysis: vi.fn(async () => {
      throw new Error("sem analise");
    }),
    getEntryCached: vi.fn(async () => undefined),
    getAnalysisCached: vi.fn(async () => undefined),
    listNotesCached: vi.fn(async () => undefined),
    listAttachmentsCached: vi.fn(async () => undefined),
    listNotes: vi.fn(async () => ({ notes: [] })),
    listAttachments: vi.fn(async () => ({ attachments: [] })),
    listRevisions: vi.fn(async () => ({ revisions: [] })),
    createNote: vi.fn(async () => ({ id: "n1" })),
    updateNote: vi.fn(async () => ({ status: "ok" })),
    patchEntry: vi.fn(async () => ({ status: "ok" })),
    retranscribe: vi.fn(async () => ({ status: "ok" })),
    analyze: vi.fn(async () => ({ status: "ok" })),
    deleteEntry: vi.fn(async () => undefined),
    deleteAttachment: vi.fn(async () => undefined),
  },
}));

const noop = () => {};

function entry(overrides: Record<string, unknown> = {}) {
  return {
    id: "e1",
    title: "Nota escrita",
    status: "ready",
    source: "text",
    parent_id: "",
    notebook_id: "notas-ao-acaso",
    content_type: "",
    original_filename: "",
    duration_seconds: 0,
    recorded_at: null,
    created_at: "2026-10-15T12:00:00Z",
    updated_at: "2026-10-15T12:00:00Z",
    ...overrides,
  };
}

function note(overrides: Record<string, unknown> = {}) {
  return {
    id: "n1",
    entry_id: "e1",
    title: "",
    content_markdown: "antigo",
    body_version: "v1",
    created_at: "2026-10-15T12:00:00Z",
    updated_at: "2026-10-15T12:00:00Z",
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  device.available = false;
  device.local = false;
  device.listeners.clear();
});

afterEach(() => {
  vi.useRealTimers();
  workerState.current = null;
  document.querySelector(".confirm-backdrop")?.remove();
});

describe("NoteEditor autosave", () => {
  it("grava ao sair da nota sem esperar o debounce (nao perde a digitacao)", async () => {
    const { unmount } = render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={noop}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );
    const edit = await screen.findByRole("button", { name: "editar corpo" });

    vi.useFakeTimers();
    fireEvent.click(edit);
    expect(api.createNote).not.toHaveBeenCalled();

    unmount();
    // Sem avancar o relogio: a gravacao precisa sair do flush de saida, nao do
    // debounce pendente (que seria perdido ao fechar a pagina).
    await vi.advanceTimersByTimeAsync(0);

    expect(api.createNote).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.createNote).mock.calls[0][0]).toBe("e1");
  });

  it("avisa o App depois de gravar o corpo, para o cofre enviar", async () => {
    const onChanged = vi.fn();
    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={onChanged}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );
    const edit = await screen.findByRole("button", { name: "editar corpo" });

    vi.useFakeTimers();
    fireEvent.click(edit);
    await vi.advanceTimersByTimeAsync(900);

    expect(api.createNote).toHaveBeenCalledTimes(1);
    expect(onChanged).toHaveBeenCalled();
  });

  it("editar no markdown cru e voltar nao descarta a edicao crua", async () => {
    vi.mocked(api.listNotes).mockResolvedValueOnce({
      notes: [
        {
          id: "n1",
          entry_id: "e1",
          title: "",
          content_markdown: "antigo",
          body_version: "v1",
          created_at: "2026-10-15T12:00:00Z",
          updated_at: "2026-10-15T12:00:00Z",
        },
      ],
    });

    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={noop}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );
    await screen.findByRole("button", { name: "editar corpo" });

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Ver markdown" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Markdown da nota" }), {
      target: { value: "novo texto" },
    });
    // Voltando ao formatado, o editor remonta: ele precisa receber "novo texto",
    // nao o corpo que a nota tinha quando foi aberta.
    fireEvent.click(screen.getByRole("button", { name: "Ver nota formatada" }));
    fireEvent.click(screen.getByRole("button", { name: "editar corpo" }));
    await vi.advanceTimersByTimeAsync(900);

    expect(vi.mocked(api.updateNote).mock.calls.at(-1)?.[0]).toBe("n1");
    expect(vi.mocked(api.updateNote).mock.calls.at(-1)?.[1]).toBe("novo texto editado");
  });

  it("nao anuncia salvando nem salvo: so a falha aparece", async () => {
    vi.mocked(api.listNotes).mockResolvedValueOnce({ notes: [note()] });
    const pendente = deferred<{ status: string; versions?: { body?: string } }>();
    vi.mocked(api.updateNote).mockImplementationOnce(() => pendente.promise as never);

    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={noop}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );
    const edit = await screen.findByRole("button", { name: "editar corpo" });
    vi.useFakeTimers();
    fireEvent.click(edit);

    // Salvar nao vira aviso: nem durante, nem depois que o banco confirma.
    expect(document.querySelector(".note-save")).toBeNull();

    await vi.advanceTimersByTimeAsync(800);
    expect(api.updateNote).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".note-save")).toBeNull();

    pendente.resolve({ status: "ok", versions: { body: "v2" } });
    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();
    expect(document.querySelector(".note-save")).toBeNull();
    // A ficha tambem nao anuncia "Pronto": a nota ja esta salva.
    expect(document.querySelector(".note-byline")?.textContent).not.toMatch(/Pronto/);
  });

  it("abre com o rascunho sincrono que nao chegou ao banco", async () => {
    vi.mocked(api.listNotes).mockResolvedValueOnce({ notes: [note()] });
    localStorage.setItem("dyarium.noteDraft.body.e1", "texto que ficou pendente");

    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={noop}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );

    expect(await screen.findByTestId("editor-body")).toHaveTextContent(
      "texto que ficou pendente",
    );
  });

  it("avisa antes de fechar enquanto ha gravacao em voo", async () => {
    vi.mocked(api.listNotes).mockResolvedValueOnce({ notes: [note()] });
    const pendente = deferred<{ status: string; versions?: { body?: string } }>();
    vi.mocked(api.updateNote).mockImplementationOnce(() => pendente.promise as never);

    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={noop}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );
    const edit = await screen.findByRole("button", { name: "editar corpo" });
    vi.useFakeTimers();
    fireEvent.click(edit);

    const fechando = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(fechando);
    expect(fechando.defaultPrevented).toBe(true);

    await vi.advanceTimersByTimeAsync(800);
    pendente.resolve({ status: "ok", versions: { body: "v2" } });
    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();

    const depois = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(depois);
    expect(depois.defaultPrevented).toBe(false);
  });
});

describe("NoteEditor apagar audio", () => {
  it("apaga o anexo no servidor quando o menu do player pede", async () => {
    const base = await vi.mocked(api.getEntry)("e1");
    vi.mocked(api.getEntry).mockResolvedValueOnce({
      ...base,
      duration_seconds: 3,
      audios: [
        {
          id: "a1",
          content_type: "audio/aac",
          size_bytes: 1234,
          duration_seconds: 3,
          created_at: "2026-10-15T12:00:00Z",
          transcript: null,
        },
      ],
    });
    const onChanged = vi.fn();

    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={onChanged}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );

    fireEvent.click(await screen.findByLabelText("Opções do áudio"));
    fireEvent.click(await screen.findByText("Apagar áudio"));
    const dialogo = await screen.findByRole("dialog", { name: "Apagar áudio" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Apagar áudio" }));

    await waitFor(() => expect(api.deleteAttachment).toHaveBeenCalledWith("a1"));
    expect(onChanged).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByLabelText("Opções do áudio")).toBeNull());
  });

  it("nao apaga nada quando a confirmacao e cancelada", async () => {
    const base = await vi.mocked(api.getEntry)("e1");
    vi.mocked(api.getEntry).mockResolvedValueOnce({
      ...base,
      audios: [
        {
          id: "a1",
          content_type: "audio/aac",
          size_bytes: 1234,
          duration_seconds: 3,
          created_at: "2026-10-15T12:00:00Z",
          transcript: null,
        },
      ],
    });
    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={noop}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );

    fireEvent.click(await screen.findByLabelText("Opções do áudio"));
    fireEvent.click(await screen.findByText("Apagar áudio"));
    const dialogo = await screen.findByRole("dialog", { name: "Apagar áudio" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Cancelar" }));

    expect(api.deleteAttachment).not.toHaveBeenCalled();
  });
});

describe("Origem da analise", () => {
  it("mostra que a analise veio do aparelho", async () => {
    vi.mocked(api.getAnalysis).mockResolvedValue({
      origin: "app",
      model: "gemma-3-270m",
      sentiment: 0.2,
      sentiment_label: "positivo",
      emotions: null,
      people: null,
      places: null,
      summary: "Um dia bom.",
      comprehension: 80,
      comprehension_source: "review",
    });

    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={noop}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );

    await screen.findByLabelText("Ver markdown");
    const open = screen.queryByLabelText("Abrir propriedades");
    if (open) fireEvent.click(open);
    expect(await screen.findByText("aparelho")).toBeInTheDocument();
  });

  it("nao apaga a analise quando um refresh falha", async () => {
    vi.mocked(api.getAnalysis)
      .mockResolvedValueOnce({
        origin: "app",
        model: "gemma-3-270m",
        sentiment: 0.2,
        sentiment_label: "positivo",
        emotions: null,
        people: null,
        places: null,
        summary: "Um dia bom.",
      })
      .mockRejectedValueOnce(new Error("rede"));

    const props = {
      entryId: "e1",
      onChanged: noop,
      onDeleted: noop,
      onOpenEntity: noop,
      onOpenEntry: noop,
      notebooks: [],
    };
    const { rerender } = render(<NoteEditor {...props} refreshKey={0} />);
    await screen.findByLabelText("Ver markdown");
    const open = screen.queryByLabelText("Abrir propriedades");
    if (open) fireEvent.click(open);
    expect(await screen.findByText("aparelho")).toBeInTheDocument();

    rerender(<NoteEditor {...props} refreshKey={1} />);
    await waitFor(() => expect(api.getAnalysis).toHaveBeenCalledTimes(2));
    expect(screen.getByText("aparelho")).toBeInTheDocument();
  });

  it("bloqueia Analisar enquanto os modelos do PC estao carregando", async () => {
    workerState.current = { phase: "preparing" };
    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={noop}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );

    await screen.findByLabelText("Ver markdown");
    const open = screen.queryByLabelText("Abrir propriedades");
    if (open) fireEvent.click(open);
    expect(await screen.findByRole("button", { name: /Analisar/ })).toBeDisabled();
  });

  it("mostra o aparelho que processou a analise no navegador", async () => {
    vi.mocked(api.getAnalysis).mockResolvedValue({
      origin: "browser",
      model: "lfm2.5-230m-q5",
      device_name: "Edge 156 · Windows · Intel HD Graphics 620",
      sentiment: 0.1,
      sentiment_label: "neutro",
      emotions: null,
      people: null,
      places: null,
      summary: "Resumo.",
    });

    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={noop}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );

    await screen.findByLabelText("Ver markdown");
    const open = screen.queryByLabelText("Abrir propriedades");
    if (open) fireEvent.click(open);
    // O aparelho e o modelo ficam no bloco completo, atras do "ver análise completa".
    fireEvent.click(await screen.findByRole("button", { name: "ver análise completa" }));
    expect(
      await screen.findByText("Edge 156 · Windows · Intel HD Graphics 620 · LFM2.5 230M"),
    ).toBeInTheDocument();
  });

  it("libera o botao Analisar depois de enfileirar a nota", async () => {
    vi.mocked(api.getAnalysis).mockRejectedValue(new Error("sem analise"));
    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={noop}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );

    await screen.findByLabelText("Ver markdown");
    const open = screen.queryByLabelText("Abrir propriedades");
    if (open) fireEvent.click(open);
    const analyze = await screen.findByRole("button", { name: /Analisar/ });
    fireEvent.click(analyze);

    await waitFor(() => expect(api.analyze).toHaveBeenCalledWith("e1"));
    // O trabalho continua no servidor (ou neste PC); o botao precisa voltar ao
    // normal em vez de girar para sempre.
    await waitFor(() => expect(screen.getByRole("button", { name: /Analisar/ })).not.toBeDisabled());
    expect(screen.queryByText(/Analisando/)).not.toBeInTheDocument();
  });

  it("marca a analise de provedor de terceiro como API", async () => {
    vi.mocked(api.getAnalysis).mockResolvedValue({
      origin: "api",
      model: "qwen",
      sentiment: 0.1,
      sentiment_label: "neutro",
      emotions: null,
      people: null,
      places: null,
      summary: "Resumo.",
    });

    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={noop}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );

    await screen.findByLabelText("Ver markdown");
    const open = screen.queryByLabelText("Abrir propriedades");
    if (open) fireEvent.click(open);
    expect(await screen.findByText("API")).toBeInTheDocument();
  });
});

function renderEditor() {
  return render(
    <NoteEditor
      entryId="e1"
      refreshKey={0}
      onChanged={noop}
      onDeleted={noop}
      onOpenEntity={noop}
      onOpenEntry={noop}
      notebooks={[]}
    />,
  );
}

describe("NoteEditor integridade do corpo", () => {
  it("remonta com o corpo da rede quando o cache estava velho", async () => {
    const cachedEntry = entry();
    const freshEntry = deferred<ReturnType<typeof entry>>();
    const freshNotes = deferred<{ notes: ReturnType<typeof note>[] }>();
    vi.mocked(api.getEntryCached).mockResolvedValueOnce(cachedEntry as never);
    vi.mocked(api.listNotesCached).mockResolvedValueOnce({ notes: [note()] } as never);
    vi.mocked(api.getEntry).mockReturnValueOnce(freshEntry.promise as never);
    vi.mocked(api.listNotes).mockReturnValueOnce(freshNotes.promise as never);

    renderEditor();
    const before = await screen.findByTestId("editor-body");
    expect(before).toHaveTextContent("antigo");

    freshEntry.resolve(cachedEntry);
    freshNotes.resolve({ notes: [note({ content_markdown: "novo", body_version: "v2" })] });

    await waitFor(() => expect(screen.getByTestId("editor-body")).toHaveTextContent("novo"));
    // Um texto novo por cima do editor montado nao basta: o BlockNote so le o
    // initialContent na criacao, entao o editor precisa ter remontado.
    expect(screen.getByTestId("editor-body")).not.toBe(before);
  });

  it("nao cria nota duplicada quando o corpo nao carrega", async () => {
    vi.mocked(api.listNotes).mockRejectedValueOnce(new Error("falha"));

    renderEditor();

    expect(
      await screen.findByText("Não foi possível carregar o corpo da nota."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "editar corpo" })).toBeNull();
    expect(api.createNote).not.toHaveBeenCalled();
  });

  it("mantem a nota em cache quando a rede falha, sem criar duplicata", async () => {
    const cachedEntry = entry();
    vi.mocked(api.getEntryCached).mockResolvedValueOnce(cachedEntry as never);
    vi.mocked(api.listNotesCached).mockResolvedValueOnce({ notes: [note()] } as never);
    vi.mocked(api.listNotes).mockRejectedValueOnce(new Error("falha"));

    const { unmount } = renderEditor();
    expect(await screen.findByTestId("editor-body")).toHaveTextContent("antigo");

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "editar corpo" }));
    unmount();
    await vi.advanceTimersByTimeAsync(0);

    expect(api.updateNote).toHaveBeenCalled();
    expect(api.createNote).not.toHaveBeenCalled();
  });

  it("nao renomeia com o nome do arquivo ao abrir e fechar", async () => {
    vi.mocked(api.getEntry).mockResolvedValueOnce(
      entry({ title: "", original_filename: "gravacao.m4a" }) as never,
    );

    const { unmount } = renderEditor();
    await screen.findByTestId("editor-body");
    expect(screen.getByLabelText("Título da nota")).toHaveValue("");

    unmount();
    expect(api.patchEntry).not.toHaveBeenCalled();
  });

  it("reenvia a criacao da nota com o mesmo id depois de uma falha", async () => {
    vi.mocked(api.listNotes).mockResolvedValueOnce({ notes: [] } as never);
    vi.mocked(api.createNote).mockRejectedValueOnce(new Error("rede"));

    renderEditor();
    const edit = await screen.findByRole("button", { name: "editar corpo" });

    vi.useFakeTimers();
    fireEvent.click(edit);
    await vi.advanceTimersByTimeAsync(900);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.createNote).toHaveBeenCalledTimes(1);
    const firstId = vi.mocked(api.createNote).mock.calls[0][3];
    expect(firstId).toMatch(/^note_/);

    fireEvent.click(screen.getByRole("button", { name: "Ver markdown" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Markdown da nota" }), {
      target: { value: "outro texto" },
    });
    await vi.advanceTimersByTimeAsync(900);

    expect(api.createNote).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.createNote).mock.calls[1][3]).toBe(firstId);
  });
});

describe("NoteEditor transcricao no aparelho", () => {
  function audio() {
    return {
      id: "a1",
      content_type: "audio/mp4",
      size_bytes: 3,
      duration_seconds: 2,
      created_at: "2026-10-15T12:00:00Z",
      transcript: null,
    };
  }

  /**
   * A transcricao agora mora no menu do card de audio (o botao de tres
   * pontinhos do proprio audio), nao no menu da nota.
   */
  async function pedirTranscricao() {
    await screen.findByLabelText("Opções do áudio");
    fireEvent.click(screen.getByLabelText("Opções do áudio"));
    fireEvent.click(screen.getByRole("menuitem", { name: /Transcrever/ }));
  }

  it("com o motor do aparelho transcreve aqui e nao enfileira no servidor", async () => {
    device.available = true;
    vi.mocked(api.getEntry).mockResolvedValueOnce(entry({ audios: [audio()] }) as never);

    renderEditor();
    await screen.findByLabelText("Mais opções da nota");
    await pedirTranscricao();

    await waitFor(() => expect(device.transcribe).toHaveBeenCalledWith("e1"));
    expect(api.retranscribe).not.toHaveBeenCalled();
    expect(device.fallback).not.toHaveBeenCalled();
  });

  it("quando o aparelho falha, a nota volta para a fila do servidor", async () => {
    device.available = true;
    device.transcribe.mockRejectedValueOnce(new Error("sem memoria"));
    vi.mocked(api.getEntry).mockResolvedValueOnce(entry({ audios: [audio()] }) as never);

    renderEditor();
    await screen.findByLabelText("Mais opções da nota");
    await pedirTranscricao();

    await waitFor(() => expect(device.fallback).toHaveBeenCalledWith("e1"));
  });

  it("no cofre local a falha do aparelho aparece e nao troca para o provedor", async () => {
    device.available = true;
    device.local = true;
    device.transcribe.mockRejectedValueOnce(new Error("modelo nao carregou"));
    vi.mocked(api.getEntry).mockResolvedValueOnce(entry({ audios: [audio()] }) as never);

    renderEditor();
    await screen.findByLabelText("Mais opções da nota");
    await pedirTranscricao();

    expect(await screen.findByText("modelo nao carregou")).toBeInTheDocument();
    expect(device.fallback).not.toHaveBeenCalled();
    expect(api.retranscribe).not.toHaveBeenCalled();
  });

  it("sem o motor do aparelho o caminho continua o de sempre", async () => {
    device.available = false;
    vi.mocked(api.getEntry).mockResolvedValueOnce(entry({ audios: [audio()] }) as never);

    renderEditor();
    await screen.findByLabelText("Mais opções da nota");
    await pedirTranscricao();

    await waitFor(() => expect(api.retranscribe).toHaveBeenCalledWith("e1"));
    expect(device.transcribe).not.toHaveBeenCalled();
  });

  it("o texto que ficou pronto no aparelho aparece sem sair da nota", async () => {
    const onChanged = vi.fn();
    render(
      <NoteEditor
        entryId="e1"
        refreshKey={0}
        onChanged={onChanged}
        onDeleted={noop}
        onOpenEntity={noop}
        onOpenEntry={noop}
        notebooks={[]}
      />,
    );
    await screen.findByLabelText("Título da nota");

    // A transcricao terminou em outra tela (a gravacao enviada antes de abrir).
    act(() => {
      for (const listener of device.listeners) listener("e1", { status: "done" });
    });

    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("mostra a transcricao em voo mesmo quando ela comecou na gravacao", async () => {
    renderEditor();
    await screen.findByLabelText("Título da nota");

    act(() => {
      for (const listener of device.listeners) {
        listener("e1", { status: "running", progress: { stage: "transcribing" } });
      }
    });

    expect(screen.getByText("Transcrevendo no aparelho")).toBeInTheDocument();
  });
});

describe("NoteEditor no telefone", () => {
  it("as propriedades sobem como folha, com o mesmo conteudo", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes("max-width: 900px"),
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      }),
    });
    try {
      renderEditor();
      await screen.findByLabelText("Título da nota");
      // O estado da ficha e por nota e vive no modulo: outro teste pode ter
      // deixado a ficha aberta. Fecha antes de abrir pela folha.
      const fecharAntes = screen.queryAllByLabelText("Fechar propriedades")[0];
      if (fecharAntes) fireEvent.click(fecharAntes);
      // No telefone o tres pontinhos abre a ficha da nota direto.
      fireEvent.click(await screen.findByLabelText("Propriedades da nota"));

      const folha = await screen.findByRole("dialog", { name: "Propriedades" });
      expect(within(folha).getByRole("heading", { name: "Propriedades" })).toBeInTheDocument();
      for (const bloco of ["Análise", "Organização", "Detalhes", "Histórico"]) {
        expect(within(folha).getByRole("heading", { name: bloco })).toBeInTheDocument();
      }

      fireEvent.click(within(folha).getByLabelText("Fechar propriedades"));
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Propriedades" })).not.toBeInTheDocument(),
      );
    } finally {
      Reflect.deleteProperty(window, "matchMedia");
    }
  });
});
