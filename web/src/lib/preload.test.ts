import { describe, expect, it, vi } from "vitest";
import { installPreloadRecovery } from "./preload";

function memoryStore(): Pick<Storage, "getItem" | "setItem"> {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

function setup(now: () => number) {
  const target = new EventTarget();
  const store = memoryStore();
  const reload = vi.fn();
  installPreloadRecovery({ target, store, now, reload });
  const fire = () => {
    const event = new Event("vite:preloadError", { cancelable: true });
    target.dispatchEvent(event);
    return event;
  };
  return { fire, reload };
}

describe("installPreloadRecovery", () => {
  it("recarrega uma vez e cancela o erro do Vite", () => {
    const { fire, reload } = setup(() => 1_000);
    const event = fire();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it("nao recarrega de novo dentro da janela", () => {
    let now = 1_000;
    const { fire, reload } = setup(() => now);
    fire();
    now = 1_000 + 5_000;
    fire();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("recarrega de novo depois da janela", () => {
    let now = 1_000;
    const { fire, reload } = setup(() => now);
    fire();
    now = 1_000 + 10_000;
    fire();
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
