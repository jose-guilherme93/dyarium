import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prefersReducedMotion, pulse, reveal, stagger } from "./motion";

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");

function setMatchMedia(value: unknown): void {
  Object.defineProperty(window, "matchMedia", { configurable: true, value });
}

describe("motion", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    if (originalMatchMedia) {
      Object.defineProperty(window, "matchMedia", originalMatchMedia);
    } else {
      Reflect.deleteProperty(window, "matchMedia");
    }
    vi.restoreAllMocks();
  });

  it("le a preferencia de movimento reduzido", () => {
    setMatchMedia(vi.fn().mockReturnValue({ matches: true }));
    expect(prefersReducedMotion()).toBe(true);

    setMatchMedia(vi.fn().mockReturnValue({ matches: false }));
    expect(prefersReducedMotion()).toBe(false);
  });

  it("assume movimento normal quando matchMedia nao existe", () => {
    setMatchMedia(undefined);
    expect(prefersReducedMotion()).toBe(false);
  });

  it("revela o elemento com atraso e forca o reflow", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const measure = vi.spyOn(element, "getBoundingClientRect");

    reveal(element, 120);

    expect(element.classList.contains("dy-reveal")).toBe(true);
    expect(element.style.animationDelay).toBe("120ms");
    expect(measure).toHaveBeenCalled();

    element.classList.remove("dy-reveal");
    reveal(element);
    expect(element.classList.contains("dy-reveal")).toBe(true);
    expect(() => reveal(null)).not.toThrow();
  });

  it("numera os filhos diretos no escalonamento", () => {
    const container = document.createElement("ul");
    for (let index = 0; index < 3; index += 1) {
      container.appendChild(document.createElement("li"));
    }
    document.body.appendChild(container);

    stagger(container);

    expect(container.classList.contains("dy-stagger")).toBe(true);
    Array.from(container.children).forEach((child, index) => {
      expect((child as HTMLElement).style.getPropertyValue("--dy-stagger-index")).toBe(String(index));
    });
    expect(() => stagger(null)).not.toThrow();
  });

  it("pulsa e limpa a classe ao fim da animacao", () => {
    const element = document.createElement("span");
    document.body.appendChild(element);

    pulse(element);

    expect(element.classList.contains("dy-pulse")).toBe(true);
    element.dispatchEvent(new Event("animationend"));
    expect(element.classList.contains("dy-pulse")).toBe(false);
    expect(() => pulse(null)).not.toThrow();
  });
});
