import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { navigate, resetNavigationTiming } from "./navigate";

let pane: HTMLDivElement;

beforeEach(() => {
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

  it("clique repetido no mesmo destino troca o estado e nao reanima", () => {
    const update = vi.fn();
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
});
