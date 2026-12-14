import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import App from "./App";
import { api } from "./api";
import { registerNodeDatabase } from "./local/__fixtures__/nodeDb";
import { DEFAULT_NOTEBOOK_ID } from "./lib/notebooks";

beforeEach(async () => {
  localStorage.clear();
  await registerNodeDatabase();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function abrirApp(): Promise<HTMLElement> {
  localStorage.setItem("dyarium.mode", "offline");
  render(<App />);
  const sidebar = await screen.findByRole("complementary", { name: /Navegação principal/ });
  await within(sidebar).findByRole("searchbox", { name: "Buscar no workspace" });
  return sidebar;
}

async function criarNota(titulo: string): Promise<string> {
  const entry = await api.createEntry(titulo, null, DEFAULT_NOTEBOOK_ID);
  return entry.id;
}

describe("App casca nova", () => {
  it("o + da sidebar cria a nota vazia direto no editor, sem dialogo", async () => {
    const sidebar = await abrirApp();

    fireEvent.click(within(sidebar).getByRole("button", { name: "Novo" }));
    const menu = await screen.findByRole("menu", { name: "Novo" });
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Nota" }));

    const titulo = await screen.findByLabelText("Título da nota");
    expect((titulo as HTMLTextAreaElement).value).toBe("");
    // Nenhuma folha de composicao no caminho: o editor e a unica parada.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir propriedades" })).toBeInTheDocument();
  });

  it("a barra do app leva as acoes globais e o menu Importar", async () => {
    await abrirApp();
    const barra = await screen.findByLabelText("Ações globais");

    for (const nome of ["Importar", "Buscar", "Atalhos"]) {
      expect(within(barra).getByRole("button", { name: nome })).toBeInTheDocument();
    }
    // As telas continuam na arvore, nao na barra.
    const sidebar = screen.getByRole("complementary", { name: /Navegação principal/ });
    for (const nome of ["Mapa", "Números", "Agenda", "Configurações"]) {
      expect(within(sidebar).getAllByRole("button", { name: nome })[0]).toBeInTheDocument();
    }

    fireEvent.click(within(barra).getByRole("button", { name: "Importar" }));
    const menu = await screen.findByRole("menu", { name: "Importar" });
    expect(within(menu).getByRole("menuitem", { name: "De um servidor" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Do Notion" })).toBeInTheDocument();
  });

  it("no telefone o menu Importar sobe como folha com os mesmos itens", async () => {
    const original = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 490 });
    mockCompactScreen();
    try {
      localStorage.setItem("dyarium.mode", "offline");
      render(<App />);

      const barra = await waitFor(() => {
        const node = document.querySelector(".mobile-bar");
        expect(node).not.toBeNull();
        return node as HTMLElement;
      });
      fireEvent.click(within(barra).getByRole("button", { name: "Você" }));
      const voce = await screen.findByRole("dialog", { name: "Você" });
      fireEvent.click(within(voce).getByRole("button", { name: "Importar" }));

      const sheet = await screen.findByRole("dialog", { name: "Importar" });
      const menu = within(sheet).getByRole("menu", { name: "Importar" });
      for (const nome of ["De um servidor", "Do Notion", "EPUB"]) {
        expect(within(menu).getByRole("menuitem", { name: nome })).toBeInTheDocument();
      }

      fireEvent.pointerDown(document.querySelectorAll(".dy-sheet-backdrop")[1] as HTMLElement);
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Importar" })).toBeNull());
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: original });
    }
  });

  it("o topo do celular mostra o caderno da nota aberta e volta para a lista", async () => {
    await criarNota("Nota móvel");
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 700 });
    mockCompactScreen();
    try {
      localStorage.setItem("dyarium.mode", "offline");
      render(<App />);

      fireEvent.click(await screen.findByRole("button", { name: "Abrir Nota móvel" }));
      await screen.findByLabelText("Título da nota");

      // A barra nomeia onde a nota mora, nao o titulo (o titulo ja esta no corpo).
      const barra = document.querySelector(".mbar-title");
      expect(barra).toBeInTheDocument();
      expect(barra).not.toHaveTextContent("Nota móvel");
      expect(barra?.textContent?.trim()).not.toBe("");
      // A barra do app nao repete o rotulo "Painel" da arvore.
      expect(screen.queryByRole("button", { name: "Painel" })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
      await waitFor(() =>
        expect(document.querySelector(".mbar-place-name")).toHaveTextContent("Recentes"),
      );
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
    }
  });

  it("o painel de propriedades mostra os mesmos dados ao abrir e fechar", async () => {
    await criarNota("Nota com painel");
    await abrirApp();
    fireEvent.click(await screen.findByRole("button", { name: "Abrir Nota com painel" }));

    await screen.findByLabelText("Título da nota");
    fireEvent.click(screen.getByRole("button", { name: "Abrir propriedades" }));

    const painel = await screen.findByRole("complementary", { name: "Propriedades" });
    expect(within(painel).getByRole("heading", { name: "Propriedades" })).toBeInTheDocument();
    for (const bloco of ["Análise", "Organização", "Detalhes", "Histórico"]) {
      expect(within(painel).getByRole("heading", { name: bloco })).toBeInTheDocument();
    }
    expect(within(painel).getByText("sem análise")).toBeInTheDocument();
    expect(within(painel).getByText("Caderno")).toBeInTheDocument();
    expect(within(painel).getByText("Autor")).toBeInTheDocument();

    // Detalhes comeca dobrado e abre com a mesma lista de antes.
    fireEvent.click(within(painel).getByRole("button", { name: "Detalhes" }));
    for (const rotulo of ["Criada", "Origem", "Áudios", "Caracteres", "Tamanho", "Status"]) {
      expect(within(painel).getByText(rotulo)).toBeInTheDocument();
    }

    // Fechar e reabrir nao perde nada: o painel e o mesmo.
    fireEvent.click(within(painel).getByRole("button", { name: "Fechar propriedades" }));
    await waitFor(() =>
      expect(screen.queryByRole("complementary", { name: "Propriedades" })).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText("Título da nota")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Abrir propriedades" }));
    const reaberto = await screen.findByRole("complementary", { name: "Propriedades" });
    expect(within(reaberto).getByText("sem análise")).toBeInTheDocument();
    expect(within(reaberto).getByText("Caderno")).toBeInTheDocument();
  });

  it("voltar do Android desempilha nota e tela ate a home e so entao sai", async () => {
    await criarNota("Nota pilha");
    await abrirApp();
    fireEvent.click(await screen.findByRole("button", { name: "Abrir Nota pilha" }));
    await screen.findByLabelText("Título da nota");

    const sidebar = screen.getByRole("complementary", { name: /Navegação principal/ });
    fireEvent.click(within(sidebar).getAllByRole("button", { name: "Mapa" })[0]);
    await waitFor(() =>
      expect(screen.queryByLabelText("Título da nota")).not.toBeInTheDocument(),
    );

    const voltar = () => (window as unknown as { __dyariumBack?: () => boolean }).__dyariumBack?.();

    // Mapa -> nota -> lista -> home: cada back volta uma sessao anterior.
    expect(voltar()).toBe(true);
    await waitFor(() => expect(screen.getByLabelText("Título da nota")).toBeInTheDocument());
    expect(voltar()).toBe(true);
    await waitFor(() =>
      expect(screen.queryByLabelText("Título da nota")).not.toBeInTheDocument(),
    );
    expect(voltar()).toBe(false);
  });

  it("o app nativo abre direto no cofre local com notas e logo de abertura", async () => {
    const { Capacitor } = await import("@capacitor/core");
    const nativo = vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);
    try {
      await criarNota("Nota offline");
      localStorage.removeItem("dyarium.token");
      render(<App />);

      expect(document.querySelector(".boot-splash")).not.toBeNull();
      expect(await screen.findByRole("button", { name: "Abrir Nota offline" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Continuar offline/ })).not.toBeInTheDocument();
      await waitFor(() => expect(document.querySelector(".boot-splash")).toBeNull(), {
        timeout: 1500,
      });
    } finally {
      nativo.mockRestore();
    }
  });

  it("Ctrl+K foca a busca da sidebar", async () => {
    await abrirApp();

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    await waitFor(() =>
      expect(screen.getByRole("searchbox", { name: "Buscar no workspace" })).toHaveFocus(),
    );
  });

  it("recolher no desktop esconde a navegacao e deixa o abridor na barra", async () => {
    const sidebar = await abrirApp();

    fireEvent.click(within(sidebar).getByRole("button", { name: "Recolher menu" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("complementary", { name: /Navegação principal/ }),
      ).not.toBeInTheDocument(),
    );

    const barra = screen.getByLabelText("Ações globais");
    fireEvent.click(within(barra).getByRole("button", { name: "Abrir menu" }));

    expect(
      await screen.findByRole("complementary", { name: /Navegação principal/ }),
    ).toBeInTheDocument();
  });

  it("no estreito nao existe gaveta, hamburguer nem botao de nova nota", async () => {
    const original = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 490 });
    mockCompactScreen();
    try {
      localStorage.setItem("dyarium.mode", "offline");
      render(<App />);

      const barra = await waitFor(() => {
        const node = document.querySelector(".mobile-bar");
        expect(node).not.toBeNull();
        return node as HTMLElement;
      });
      // A gaveta deixou de existir: nenhum complemento e nenhum hamburguer.
      expect(
        screen.queryByRole("complementary", { name: /Navegação principal/ }),
      ).not.toBeInTheDocument();
      expect(within(barra).queryByRole("button", { name: "Abrir menu" })).not.toBeInTheDocument();
      expect(within(barra).queryByRole("button", { name: "Nova nota" })).not.toBeInTheDocument();
      expect(document.querySelector(".sidebar-backdrop")).toBeNull();

      // Duas linhas: escopo (abre cadernos) e acoes.
      expect(barra.querySelectorAll(".mbar-row")).toHaveLength(2);
      expect(within(barra).getByRole("button", { name: "Cadernos" })).toBeInTheDocument();
      expect(within(barra).getByRole("button", { name: "Filtros" })).toBeInTheDocument();
      // Nada de menu extra na barra: as telas ficam na folha do avatar.
      expect(within(barra).queryByRole("button", { name: "Ir para" })).not.toBeInTheDocument();
      expect(within(barra).queryByRole("button", { name: "Configurações" })).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: original });
    }
  });

  it("o avatar abre a folha Você com cofre, envio, tema e configurações", async () => {
    const original = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 490 });
    mockCompactScreen();
    try {
      localStorage.setItem("dyarium.mode", "offline");
      render(<App />);

      const barra = await waitFor(() => {
        const node = document.querySelector(".mobile-bar");
        expect(node).not.toBeNull();
        return node as HTMLElement;
      });
      fireEvent.click(within(barra).getByRole("button", { name: "Você" }));

      const folha = await screen.findByRole("dialog", { name: "Você" });
      for (const rotulo of ["Cofre", "Envio", "Tema", "Backup", "Importar", "Configurações"]) {
        expect(within(folha).getByText(rotulo)).toBeInTheDocument();
      }
      // O tema troca a paleta gerada, sem valor solto no componente. "Preto"
      // e o AMOLED de superficie #000, separado do escuro do sistema.
      fireEvent.click(within(folha).getByRole("button", { name: "Preto" }));
      expect(document.documentElement.dataset.dyTheme).toBe("amoled");
      fireEvent.click(within(folha).getByRole("button", { name: "Escuro" }));
      expect(document.documentElement.dataset.dyTheme).toBe("dark");

      fireEvent.click(within(folha).getByRole("button", { name: "Configurações" }));
      expect(await screen.findByRole("heading", { name: "Configurações" })).toBeInTheDocument();
    } finally {
      delete document.documentElement.dataset.dyTheme;
      Object.defineProperty(window, "innerWidth", { configurable: true, value: original });
    }
  });

  it("a pilula de captura so aparece na home", async () => {
    await criarNota("Nota com dock");
    const original = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 490 });
    mockCompactScreen();
    try {
      localStorage.setItem("dyarium.mode", "offline");
      render(<App />);

      expect(await screen.findByRole("group", { name: "Nova captura" })).toBeInTheDocument();

      fireEvent.click(await screen.findByRole("button", { name: "Abrir Nota com dock" }));
      await screen.findByLabelText("Título da nota");
      expect(screen.queryByRole("group", { name: "Nova captura" })).not.toBeInTheDocument();
      // Sem abas no rodape dentro da nota: a tela e cheia.
      expect(document.querySelector(".mobile-tabs")).toBeNull();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: original });
    }
  });
});

/** O telefone e reconhecido por innerWidth e matchMedia (<= 900px). */
function mockCompactScreen() {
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
}
