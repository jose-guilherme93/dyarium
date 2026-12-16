import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installTapFeedback, TAP_MS } from "./tap";

let button: HTMLButtonElement;
let off: () => void;

function tap(): void {
  button.dispatchEvent(
    new MouseEvent("pointerdown", { bubbles: true, clientX: 30, clientY: 20 }),
  );
}

beforeEach(() => {
  button = document.createElement("button");
  button.textContent = "Nova nota";
  button.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width: 100,
      height: 40,
      right: 100,
      bottom: 40,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  document.body.appendChild(button);
  off = installTapFeedback();
});

afterEach(() => {
  off();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "matchMedia");
});

describe("toque de botao", () => {
  it("cria a onda no ponto tocado e tira no fim da animacao", () => {
    tap();

    const camada = button.querySelector(".dy-tap");
    expect(camada).not.toBeNull();
    const disco = camada?.querySelector("i") as HTMLElement;
    expect(disco.style.left).toBe("30px");
    expect(disco.style.top).toBe("20px");
    // Raio ate o canto mais distante (100, 40) a partir de (30, 20).
    expect(parseFloat(disco.style.width)).toBeCloseTo(2 * Math.hypot(70, 20), 1);

    disco.dispatchEvent(new Event("animationend"));
    expect(button.querySelector(".dy-tap")).toBeNull();
    expect(button.style.position).toBe("");
  });

  it("nao anima botao desabilitado", () => {
    button.disabled = true;
    tap();
    expect(button.querySelector(".dy-tap")).toBeNull();
  });

  it("nao anima quando o sistema pediu menos movimento", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({ matches: query.includes("reduce"), media: query }),
    });

    tap();

    expect(button.querySelector(".dy-tap")).toBeNull();
  });

  it("sai sozinha mesmo sem o evento de animacao", () => {
    vi.useFakeTimers();
    try {
      tap();
      expect(button.querySelector(".dy-tap")).not.toBeNull();
      vi.advanceTimersByTime(TAP_MS + 200);
      expect(button.querySelector(".dy-tap")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
