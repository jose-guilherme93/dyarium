import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { navigate, resetNavigationTiming } from "./navigate";

let pane: HTMLDivElement;
let compact = true;

beforeEach(() => {
  compact = true;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("max-width") ? compact : false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
  pane = document.createElement("div");
  pane.setAttribute("data-nav-pane", "");
  document.body.appendChild(pane);
});

afterEach(() => {
  document.body.innerHTML = "";
  resetNavigationTiming();
  vi.restoreAllMocks();
});

describe("navegacao", () => {
  it("anima o painel para a direita quando abre e para a esquerda quando volta", () => {
    navigate("forward", () => undefined, "view:map");
    expect(pane.dataset.navIn).toBe("forward");

    navigate("back", () => undefined, "view:notes");
    expect(pane.dataset.navIn).toBe("back");
  });

  it("no desktop a troca e um fade curto, sem deslizar a tela", () => {
    compact = false;
    navigate("forward", () => undefined, "view:map");
    expect(pane.dataset.navIn).toBe("fade");
  });

  it("clique repetido no mesmo destino troca o estado e nao reanima", () => {    const update = vi.fn();
    navigate("forward", update, "view:map");
    // A animacao ja terminou (o timer limpou o atributo).
    pane.removeAttribute("data-nav-in");

    navigate("forward", update, "view:map");
    expect(update).toHaveBeenCalledTimes(2);
    expect(pane.dataset.navIn).toBeUndefined();
  });

  it("sem o painel na pagina, troca direto", () => {
    pane.remove();
    const update = vi.fn();
    navigate("forward", update, "view:calendar");
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("usa View Transitions quando existe e limpa a direcao no fim", async () => {
    const update = vi.fn();
    const fim: { resolver: (() => void) | null } = { resolver: null };
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: (cb: () => void) => {
        cb();
        return {
          finished: new Promise<void>((resolve) => {
            fim.resolver = resolve;
          }),
        };
      },
    });
    try {
      navigate("forward", update, "view:map");
      expect(update).toHaveBeenCalledTimes(1);
      expect(document.documentElement.dataset.dyNav).toBe("forward");
      // Fallback nao roda junto com o View Transition.
      expect(pane.dataset.navIn).toBeUndefined();
      fim.resolver?.();
      await Promise.resolve();
      await Promise.resolve();
      expect(document.documentElement.dataset.dyNav).toBeUndefined();
    } finally {
      Reflect.deleteProperty(document, "startViewTransition");
    }
  });
});
