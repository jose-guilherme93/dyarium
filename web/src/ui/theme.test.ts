import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyTheme, readStoredTheme, resolveTheme, storeTheme, THEME_EVENT } from "./theme";

beforeEach(() => {
  localStorage.clear();
  const root = document.documentElement;
  root.removeAttribute("data-dy-theme");
  root.style.colorScheme = "";
  document.querySelector('meta[name="theme-color"]')?.remove();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("escolha do tema", () => {
  it("guarda e devolve a escolha; valor estranho nao vale", () => {
    storeTheme("amoled");
    expect(readStoredTheme()).toBe("amoled");
    localStorage.setItem("dyarium.theme", "roxo");
    expect(readStoredTheme()).toBeNull();
    storeTheme(null);
    expect(readStoredTheme()).toBeNull();
  });

  it("sem escolha, o sistema decide", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })),
    );
    expect(resolveTheme(null)).toBe("dark");
    expect(resolveTheme("light")).toBe("light");
    vi.unstubAllGlobals();
  });
});

describe("tema aplicado", () => {
  it("liga a paleta, avisa o navegador e a barra do navegador", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      getPropertyValue: () => "#171a18",
    } as unknown as CSSStyleDeclaration);
    const seen = vi.fn();
    window.addEventListener(THEME_EVENT, seen);

    applyTheme(document.documentElement, "amoled");

    expect(document.documentElement.dataset.dyTheme).toBe("amoled");
    // Preto tambem e escuro para os controles nativos (caret, scrollbar).
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(
      "#171a18",
    );
    expect(seen).toHaveBeenCalledTimes(1);
    window.removeEventListener(THEME_EVENT, seen);
  });

  it("tema claro deixa o color-scheme claro", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      getPropertyValue: () => "#eceee9",
    } as unknown as CSSStyleDeclaration);
    applyTheme(document.documentElement, "light");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });
});
