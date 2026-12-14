import { afterEach, describe, expect, it, vi } from "vitest";

import { closeTopOverlay, installBackHandler } from "./back";

afterEach(() => {
  delete (window as unknown as { __dyariumBack?: () => boolean }).__dyariumBack;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("voltar do Android", () => {
  it("instala o gancho que o shell chama e o remove na limpeza", () => {
    const uninstall = installBackHandler(() => true);
    const host = window as unknown as { __dyariumBack?: () => boolean };
    expect(host.__dyariumBack?.()).toBe(true);

    uninstall();
    expect(host.__dyariumBack).toBeUndefined();
  });

  it("fecha o overlay aberto com Esc e responde true", () => {
    document.body.innerHTML = '<div role="menu">menu</div>';
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    const onEscape = vi.fn();
    document.addEventListener("keydown", function listener(event) {
      if (event.key === "Escape") onEscape();
    });

    expect(closeTopOverlay()).toBe(true);
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it("sem nada aberto responde false, para o app poder sair", () => {
    expect(closeTopOverlay()).toBe(false);
  });
});
