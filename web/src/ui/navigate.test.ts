import { afterEach, describe, expect, it, vi } from "vitest";
import { navigate } from "./navigate";

afterEach(() => {
  delete document.documentElement.dataset.nav;
  vi.restoreAllMocks();
});

describe("navegacao com transicao de tela", () => {
  it("sem a View Transitions API troca direto", () => {
    const update = vi.fn();
    navigate("forward", update);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("marca a direcao antes de trocar a tela e limpa ao terminar", async () => {
    const update = vi.fn();
    let resolvida: (() => void) | undefined;
    const finished = new Promise<void>((resolve) => {
      resolvida = resolve;
    });
    const start = vi.fn((callback: () => void) => {
      expect(document.documentElement.dataset.nav).toBe("forward");
      callback();
      return { finished };
    });
    document.startViewTransition = start as unknown as Document["startViewTransition"];

    navigate("forward", update);
    expect(start).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.nav).toBe("forward");

    resolvida?.();
    await finished;
    await Promise.resolve();
    expect(document.documentElement.dataset.nav).toBeUndefined();
  });

  it("voltar usa a direcao inversa", () => {
    let direcao = "";
    document.startViewTransition = ((callback: () => void) => {
      direcao = document.documentElement.dataset.nav ?? "";
      callback();
      return { finished: Promise.resolve() };
    }) as unknown as Document["startViewTransition"];

    navigate("back", () => undefined);
    expect(direcao).toBe("back");
  });
});
