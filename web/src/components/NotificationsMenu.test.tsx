import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NotificationsMenu } from "./NotificationsMenu";
import { api } from "../api";
import type { Activity } from "../types";

vi.mock("../api", () => ({
  api: {
    listActivities: vi.fn(),
  },
}));

const SEEN_KEY = "dyarium.notifications.seenAt";

const worker = vi.hoisted(() => ({ state: null as unknown }));

vi.mock("../lib/browserWorker", () => ({
  getWorkerState: () => worker.state,
  subscribeWorker: () => () => {},
}));

function activity(overrides: Partial<Activity> = {}): Activity {
  return {
    id: "a1",
    entry_id: "e1",
    kind: "analysis",
    title: "Nota analisada",
    finished_at: new Date().toISOString(),
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  worker.state = null;
  document.title = "";
});

afterEach(() => {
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

describe("NotificationsMenu", () => {
  it("conta o que terminou depois da ultima leitura e abre a nota ao clicar", async () => {
    const seen = Date.now() - 30 * 60 * 1000;
    localStorage.setItem(SEEN_KEY, String(seen));
    vi.mocked(api.listActivities).mockResolvedValue({
      activities: [
        activity({ id: "a1", entry_id: "e1", kind: "analysis", title: "Nota nova" }),
        activity({
          id: "a2",
          entry_id: "e2",
          kind: "transcription",
          title: "Nota antiga",
          finished_at: new Date(seen - 60_000).toISOString(),
        }),
      ],
    });
    const onOpen = vi.fn();

    render(<NotificationsMenu refreshKey={0} onOpen={onOpen} />);

    const bell = await screen.findByLabelText("Notificações, 1 não lida");
    fireEvent.click(bell);

    expect(screen.getByText("Nota nova")).toBeInTheDocument();
    expect(screen.getByText("Nota antiga")).toBeInTheDocument();
    expect(screen.getByText("Análise", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("Transcrição", { exact: false })).toBeInTheDocument();

    fireEvent.click(screen.getByText("Nota nova"));

    expect(onOpen).toHaveBeenCalledWith("e1");
    expect(Number(localStorage.getItem(SEEN_KEY))).toBeGreaterThan(seen);
  });

  it("avisa na aba quantos processos terminaram", async () => {
    const seen = Date.now() - 30 * 60 * 1000;
    localStorage.setItem(SEEN_KEY, String(seen));
    vi.mocked(api.listActivities).mockResolvedValue({
      activities: [
        activity({ id: "a1", finished_at: new Date().toISOString() }),
        activity({ id: "a2", finished_at: new Date().toISOString() }),
      ],
    });

    render(<NotificationsMenu refreshKey={0} onOpen={() => {}} />);

    await screen.findByLabelText("Notificações, 2 não lidas");
    await waitFor(() => expect(document.title).toBe("(2) dyarium"));
  });

  it("nao acumula o numero na aba ao remontar", async () => {
    const seen = Date.now() - 30 * 60 * 1000;
    localStorage.setItem(SEEN_KEY, String(seen));
    vi.mocked(api.listActivities).mockResolvedValue({
      activities: [
        activity({ id: "a1", finished_at: new Date().toISOString() }),
        activity({ id: "a2", finished_at: new Date().toISOString() }),
      ],
    });

    const first = render(<NotificationsMenu refreshKey={0} onOpen={() => {}} />);
    await screen.findByLabelText("Notificações, 2 não lidas");
    await waitFor(() => expect(document.title).toBe("(2) dyarium"));
    first.unmount();

    render(<NotificationsMenu refreshKey={0} onOpen={() => {}} />);
    await screen.findByLabelText("Notificações, 2 não lidas");
    await waitFor(() => expect(document.title).toBe("(2) dyarium"));
  });

  it("na primeira visita nao transforma o historico inteiro em nao lido", async () => {
    vi.mocked(api.listActivities).mockResolvedValue({
      activities: [
        activity({
          id: "a1",
          title: "Transcrição pronta",
          finished_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
        }),
      ],
    });

    render(<NotificationsMenu refreshKey={0} onOpen={() => {}} />);

    const bell = await screen.findByLabelText("Notificações");
    fireEvent.click(bell);
    expect(screen.getByText("Transcrição pronta")).toBeInTheDocument();
    expect(localStorage.getItem(SEEN_KEY)).not.toBeNull();
  });

  it("mostra a nota, a etapa e o progresso do worker da aba", async () => {
    worker.state = {
      phase: "working",
      engine: null,
      job: {
        id: "job-1",
        type: "analyze",
        entryId: "e1",
        title: "Minha nota",
        stage: "reading",
        read: 2,
        total: 5,
        blockIndex: 1,
        tokensPerSecond: 12,
        startedAt: Date.now(),
      },
    };
    vi.mocked(api.listActivities).mockResolvedValue({ activities: [] });

    render(<NotificationsMenu refreshKey={0} onOpen={() => {}} />);

    fireEvent.click(await screen.findByLabelText(/Processando Minha nota/));
    expect(screen.getByText("Minha nota")).toBeInTheDocument();
    expect(screen.getByText(/lendo bloco 3 de 5/)).toBeInTheDocument();
    expect(screen.getByText(/2\/5/)).toBeInTheDocument();
  });

  it("mostra o vazio quando nunca terminou nada", async () => {
    vi.mocked(api.listActivities).mockResolvedValue({ activities: [] });

    render(<NotificationsMenu refreshKey={0} onOpen={() => {}} />);

    fireEvent.click(await screen.findByLabelText("Notificações"));
    expect(screen.getByText("Nenhum processo concluído.")).toBeInTheDocument();
  });

  it("no telefone a mesma lista sobe como folha e o item abre a nota", async () => {
    mockNarrowScreen(true);
    const seen = Date.now() - 60 * 60 * 1000;
    localStorage.setItem(SEEN_KEY, String(seen));
    vi.mocked(api.listActivities).mockResolvedValue({
      activities: [activity({ id: "a1", entry_id: "e1", title: "Nota nova" })],
    });
    const onOpen = vi.fn();

    render(<NotificationsMenu refreshKey={0} onOpen={onOpen} />);

    fireEvent.click(await screen.findByLabelText("Notificações, 1 não lida"));
    const sheet = screen.getByRole("dialog", {
      name: "Atividade e processos concluídos",
    });
    expect(within(sheet).getByText("Concluídos")).toBeInTheDocument();

    fireEvent.click(within(sheet).getByText("Nota nova"));
    expect(onOpen).toHaveBeenCalledWith("e1");
  });

  it("no telefone Escape e o veu fecham a folha e marcam como lidas", async () => {
    mockNarrowScreen(true);
    const seen = Date.now() - 60 * 60 * 1000;
    localStorage.setItem(SEEN_KEY, String(seen));
    vi.mocked(api.listActivities).mockResolvedValue({
      activities: [activity({ id: "a1", title: "Nota nova" })],
    });

    render(<NotificationsMenu refreshKey={0} onOpen={() => {}} />);

    fireEvent.click(await screen.findByLabelText("Notificações, 1 não lida"));
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Atividade e processos concluídos" }),
      ).toBeNull(),
    );
    expect(Number(localStorage.getItem(SEEN_KEY))).toBeGreaterThan(seen);

    fireEvent.click(screen.getByLabelText("Notificações"));
    fireEvent.pointerDown(document.querySelector(".dy-sheet-backdrop") as HTMLElement);
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Atividade e processos concluídos" }),
      ).toBeNull(),
    );
  });
});
