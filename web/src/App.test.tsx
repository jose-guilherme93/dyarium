import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import App from "./App";
import { api } from "./api";
import type { ImportResult } from "./local/import";
import { registerNodeDatabase } from "./local/__fixtures__/nodeDb";
import {
  connectDrive,
  disconnectDrive,
  driveVaultRoot,
  takeDriveLoginReturn,
} from "./local/driveSession";
import * as local from "./local/notes";
import { openDriveVault } from "./local/vaultCloud";

// O cofre no Drive nunca vai a rede: a sessao do Google e a abertura do cofre
// sao dubladas. O resto do modulo fica como esta (driveConfigured ainda
// responde ao VITE_GOOGLE_CLIENT_ID, que os testes ligam e desligam).
vi.mock("./local/driveSession", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./local/driveSession")>();
  return {
    ...actual,
    connectDrive: vi.fn(async () => undefined),
    driveVaultRoot: vi.fn(async () => undefined),
    signOutAccount: vi.fn(async () => undefined),
    takeDriveLoginReturn: vi.fn(async () => null),
  };
});

vi.mock("./local/vaultCloud", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./local/vaultCloud")>();
  return {
    ...actual,
    openDriveVault: vi.fn(),
  };
});

// A saida recarrega o documento de verdade no navegador; no teste ela e um
// duble para provar que o fluxo terminou sem navegar no jsdom.
vi.mock("./lib/page", () => ({ reloadPage: vi.fn() }));

// A tarefa de importacao vive fora do React; no teste do App ela e um duble
// para o fim poder ser entregue na hora certa, sem rede nem banco.
const jobDuble = vi.hoisted(() => {
  const ouvintes = new Set<() => void>();
  let estado:
    | { status: "idle" }
    | { status: "running"; done: number; total: number }
    | { status: "done"; result: ImportResult }
    | { status: "error"; message: string } = { status: "idle" };
  return {
    estado: () => estado,
    assinar: (ouvinte: () => void) => {
      ouvintes.add(ouvinte);
      return () => {
        ouvintes.delete(ouvinte);
      };
    },
    definir: (novo: typeof estado) => {
      estado = novo;
      for (const ouvinte of [...ouvintes]) ouvinte();
    },
    limpar: () => {
      estado = { status: "idle" };
      ouvintes.clear();
    },
  };
});

vi.mock("./local/importJob", () => ({
  importJobState: () => jobDuble.estado(),
  subscribeImportJob: (ouvinte: () => void) => jobDuble.assinar(ouvinte),
  dismissImportJob: () => jobDuble.definir({ status: "idle" }),
  startServerImport: () => undefined,
}));

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  // A sessao do Drive vive fora do React: sem limpar, um teste conectado
  // atravessa para o proximo.
  disconnectDrive();
  jobDuble.limpar();
  // Sem token o app usa o cofre do navegador; no teste ele e em memoria.
  await registerNodeDatabase();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("App", () => {
  it("primeira visita oferece Google ou offline, sem pasta", async () => {
    // Sem client id o botao do Google aparece desligado, como no protótipo.
    vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "");
    render(<App />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Continuar com Google/ })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Continuar com Google/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Continuar offline/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /pasta/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/token/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Nenhuma nota")).not.toBeInTheDocument();
  });

  it("modo offline abre o banco local sem pedir nada", async () => {
    localStorage.setItem("dyarium.mode", "offline");
    render(<App />);
    // Site estatico: nenhuma tela de token, o banco do navegador assume.
    await waitFor(() => expect(screen.getByText("Nenhuma nota")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Entrar" })).not.toBeInTheDocument();
  });

  it("sem drive.file abre o cofre local com a nuvem cortada, sem texto", async () => {
    vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "client-de-teste");
    vi.mocked(connectDrive).mockRejectedValueOnce(new Error("drive_nao_autorizado"));
    const { unmount } = render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: /Continuar com Google/ }));

    await waitFor(() => expect(screen.getByLabelText("Ações globais")).toBeInTheDocument());
    expect(screen.queryByText(/Falta autorizar o Drive/)).not.toBeInTheDocument();
    expect(localStorage.getItem("dyarium.driveScopeDenied")).toBe("1");
    expect(document.querySelector(".appbar-cloud--off")).not.toBeNull();

    // O F5 (nova montagem) continua mostrando o sync quebrado, sem travar a conta.
    unmount();
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("Ações globais")).toBeInTheDocument());
    expect(document.querySelector(".appbar-cloud--off")).not.toBeNull();
    expect(screen.queryByRole("main", { name: "Conta Google" })).not.toBeInTheDocument();
  });

  it("VITE_LOCAL_ONLY ignora o token guardado e nem pergunta pelo servidor", async () => {
    // Dev com a API de pe: a flag prende o app ao cofre do navegador, senao o
    // portao do token esconde o caminho que se quer testar.
    vi.stubEnv("VITE_LOCAL_ONLY", "1");
    localStorage.setItem("dyarium.onboarded", "1");
    localStorage.setItem("dyarium.token", "token-de-teste");
    const fetchSpy = vi.fn(async (url: string) => {
      void url;
      return {
        ok: true,
        status: 200,
        json: async () => ({ entries: [] }),
        text: async () => JSON.stringify({ entries: [] }),
        headers: { get: () => "application/json" },
      };
    });
    vi.stubGlobal("fetch", fetchSpy);
    render(<App />);
    await waitFor(() => expect(screen.getByText("Nenhuma nota")).toBeInTheDocument());
    expect(screen.queryByLabelText("Token de acesso")).not.toBeInTheDocument();
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes("/setup/state"))).toBe(false);
  });

  it("mostra o estado vazio da lista quando autenticado", async () => {
    localStorage.setItem("dyarium.token", "token-de-teste");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ entries: [] }),
      })),
    );
    render(<App />);
    await waitFor(() => expect(screen.getByText("Nenhuma nota")).toBeInTheDocument());
    expect(screen.getByLabelText("Ações globais")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("nao oferece mais a tela de insights; ela vive no mapa", async () => {
    localStorage.setItem("dyarium.token", "token-de-teste");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify(String(url).includes("/api/v1/version") ? { version: "test" } : { entries: [] }),
      })),
    );
    render(<App />);

    await waitFor(() => expect(screen.getByLabelText("Ações globais")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Insights" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Mapa" }).length).toBeGreaterThan(0);
    vi.unstubAllGlobals();
  });

  it("a barra do app fica de pe com a sidebar aberta e sozinha quando ela recolhe", async () => {
    localStorage.setItem("dyarium.token", "token-de-teste");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify(String(url).includes("/api/v1/version") ? { version: "test" } : { entries: [] }),
      })),
    );
    render(<App />);

    const barra = await screen.findByLabelText("Ações globais");

    for (const nome of ["Importar", "Buscar", "Atalhos"]) {
      expect(within(barra).getByRole("button", { name: nome })).toBeInTheDocument();
    }
    const sidebar = screen.getByRole("complementary", { name: /Navegação principal/ });
    for (const nome of ["Mapa", "Estatísticas", "Calendário"]) {
      expect(within(sidebar).getAllByRole("button", { name: nome })[0]).toBeInTheDocument();
    }

    // Recolher deixa a arvore no trilho; o mesmo icone expande de volta.
    fireEvent.click(within(sidebar).getByRole("button", { name: "Recolher menu" }));
    await waitFor(() =>
      expect(within(sidebar).getByRole("button", { name: "Expandir menu" })).toBeInTheDocument(),
    );
    expect(within(sidebar).queryByRole("button", { name: /^Recentes,/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Ações globais")).toBeInTheDocument();

    fireEvent.click(within(sidebar).getByRole("button", { name: "Expandir menu" }));
    expect(
      await within(sidebar).findByRole("button", { name: /^Recentes,/ }),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("o icone de nuvem abre o cofre e a busca vive na sidebar", async () => {
    vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "");
    localStorage.setItem("dyarium.mode", "offline");
    render(<App />);
    await waitFor(() => expect(screen.getByText("Nenhuma nota")).toBeInTheDocument());

    // A busca vive na arvore; a barra do app tem a lupa que a foca.
    expect(screen.getByRole("searchbox", { name: "Buscar no workspace" })).toBeInTheDocument();

    // O cofre fica no estado de sincronizacao do pe da arvore.
    fireEvent.click(screen.getByRole("button", { name: /Cofre:/ }));
    expect(await screen.findByRole("heading", { name: "Google Drive" })).toBeInTheDocument();
    expect(screen.getByText("Google não configurado")).toBeInTheDocument();
  });

  it("rejeita token invalido e permanece na tela de acesso", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/api/v1/version")) {
          return { ok: false, status: 401, text: async () => JSON.stringify({ error: { message: "unauthorized" } }) };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ entries: [] }) };
      }),
    );
    render(<App />);
    const campo = await waitFor(() => screen.getByLabelText("Token de acesso"));
    fireEvent.change(campo, { target: { value: "errado" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Token invalido"));
    expect(screen.queryByLabelText("Ações globais")).not.toBeInTheDocument();
    expect(localStorage.getItem("dyarium.token")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("limpa o token invalido ja salvo ao carregar", async () => {
    localStorage.setItem("dyarium.token", "errado");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/api/v1/version")) {
          return { ok: false, status: 401, text: async () => JSON.stringify({ error: { message: "unauthorized" } }) };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ entries: [] }) };
      }),
    );
    render(<App />);

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Token invalido"));
    expect(localStorage.getItem("dyarium.token")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("entra quando o token e valido", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify(String(url).includes("/api/v1/version") ? { version: "test" } : { entries: [] }),
      })),
    );
    render(<App />);
    const campo = await waitFor(() => screen.getByLabelText("Token de acesso"));
    fireEvent.change(campo, { target: { value: "bom" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

    await waitFor(() => expect(screen.getByLabelText("Ações globais")).toBeInTheDocument());
    expect(localStorage.getItem("dyarium.token")).toBe("bom");
    vi.unstubAllGlobals();
  });
});

describe("App entrada: Google ou offline", () => {
  const aberto = {
    restored: null,
    synced: null,
    summary: { notes: 1, attachments: 0, bytes: 10 },
    background: null,
  };
  const perfil = { name: "Ada Lovelace", email: "ada@example.com", picture: "https://exemplo/foto.png" };

  beforeEach(() => {
    vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "client-id-de-teste");
    vi.mocked(openDriveVault).mockResolvedValue(aberto);
    vi.mocked(driveVaultRoot).mockResolvedValue(undefined as never);
    vi.mocked(connectDrive).mockResolvedValue(undefined as never);
    localStorage.setItem("dyarium.drive", "1");
    localStorage.setItem("dyarium.account", JSON.stringify(perfil));
  });

  afterEach(() => {
    vi.mocked(openDriveVault).mockReset();
    vi.mocked(driveVaultRoot).mockReset();
    vi.mocked(connectDrive).mockReset();
  });

  it("sem perfil em cache, a tela pede Google ou offline e não mostra nota", async () => {
    localStorage.removeItem("dyarium.account");
    render(<App />);

    expect(await screen.findByRole("button", { name: "Continuar com Google" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Continuar offline/ })).toBeInTheDocument();
    expect(screen.queryByText("Nenhuma nota")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Ações globais")).not.toBeInTheDocument();
  });

  it("com perfil em cache abre sem pedir login e sem tentar o Google sozinho", async () => {
    render(<App />);

    await waitFor(() => expect(screen.getByLabelText("Ações globais")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Continuar com Google" })).not.toBeInTheDocument();
    // Nada de janela do Google em segundo plano: nenhuma renovacao automatica.
    expect(connectDrive).not.toHaveBeenCalled();
    expect(openDriveVault).not.toHaveBeenCalled();
  });

  it("Continuar offline mostra o banco local e não trava no F5", async () => {
    localStorage.removeItem("dyarium.account");
    const { unmount } = render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /Continuar offline/ }));

    await waitFor(() => expect(screen.getByText("Nenhuma nota")).toBeInTheDocument());
    expect(localStorage.getItem("dyarium.mode")).toBe("offline");
    // Sem pasta e sem Drive: o alvo do sync fica vazio.
    expect(driveVaultRoot).not.toHaveBeenCalled();

    unmount();
    render(<App />);
    await waitFor(() => expect(screen.getByText("Nenhuma nota")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /Continuar offline/ })).not.toBeInTheDocument();
  });
});

describe("App abre o cofre que a conta ja tem", () => {
  const aberto = {
    restored: null,
    synced: null,
    summary: { notes: 1, attachments: 0, bytes: 10 },
    background: null,
  };

  beforeEach(() => {
    vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "client-de-teste");
    vi.mocked(driveVaultRoot).mockResolvedValue(undefined as never);
    vi.mocked(connectDrive).mockResolvedValue(undefined as never);
  });

  afterEach(() => {
    vi.mocked(openDriveVault).mockReset();
  });

  it("login pela tela do Drive mostra as notas que vieram do cofre, sem reload", async () => {
    localStorage.setItem("dyarium.mode", "offline");
    vi.mocked(openDriveVault).mockImplementationOnce(async () => {
      await local.createEntry({ title: "Veio do cofre", recordedAt: "2026-11-18" });
      return aberto;
    });

    render(<App />);
    await waitFor(() => expect(screen.getByText("Nenhuma nota")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /Cofre:/ }));
    fireEvent.click(await screen.findByRole("button", { name: /entrar com Google/i }));

    // A arvore conta a nota nova; a pagina de Recentes mostra o titulo.
    fireEvent.click(await screen.findByRole("button", { name: /^Recentes,/ }));
    await waitFor(() => expect(screen.getByText("Veio do cofre")).toBeInTheDocument());
  });

  it("a volta do login por redirect abre o cofre e marca a conta", async () => {
    localStorage.setItem("dyarium.mode", "offline");
    vi.mocked(takeDriveLoginReturn).mockResolvedValueOnce({ ok: true });
    vi.mocked(openDriveVault).mockResolvedValueOnce(aberto);

    render(<App />);

    // Antes do conserto o redirect voltava e o app entrava sem abrir o cofre:
    // so a primeira tela consumia o sinal.
    await waitFor(() => expect(openDriveVault).toHaveBeenCalledTimes(1));
    expect(openDriveVault).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ attachments: "skip", sync: "background" }),
    );
    await waitFor(() => expect(screen.getByLabelText("Ações globais")).toBeInTheDocument());
    expect(localStorage.getItem("dyarium.drive")).toBe("1");
  });
});

describe("App importacao do servidor", () => {
  it("quando a tarefa termina, a lista recarrega", async () => {
    localStorage.setItem("dyarium.token", "token-de-teste");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify(String(url).includes("/api/v1/version") ? { version: "test" } : { entries: [] }),
      })),
    );
    const listar = vi.spyOn(api, "listEntriesCached");

    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("Ações globais")).toBeInTheDocument());
    await waitFor(() => expect(listar.mock.calls.length).toBeGreaterThan(0));
    const antes = listar.mock.calls.length;

    // A tarefa terminou (o dialogo ja fechou ha tempo): o App ouve a assinatura
    // e recarrega a lista, como o antigo `onImported` fazia.
    act(() => {
      jobDuble.definir({
        status: "done",
        result: {
          created: 419,
          updated: 0,
          trashed: 0,
          failed: 0,
          total: 419,
          notebooks: 0,
          covers: 0,
          coversFailed: 0,
          audios: 12,
          audiosFailed: 0,
          transcripts: 0,
          transcriptsFailed: 0,
          analyses: 0,
          analysesFailed: 0,
        },
      });
    });

    await waitFor(() => expect(listar.mock.calls.length).toBeGreaterThan(antes));
    listar.mockRestore();
    vi.unstubAllGlobals();
  });
});
