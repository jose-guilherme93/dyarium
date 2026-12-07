import { describe, expect, it, vi } from "vitest";

import { renewWithRetry } from "./renewal";

describe("renewWithRetry", () => {
  it("para na primeira renovacao que der certo", async () => {
    const renovar = vi.fn(async () => true);
    const wait = vi.fn(async () => undefined);

    await expect(renewWithRetry(renovar, { wait })).resolves.toBe(true);
    expect(renovar).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });

  it("tenta de novo depois de uma falha passageira", async () => {
    const renovar = vi
      .fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const wait = vi.fn(async () => undefined);

    await expect(renewWithRetry(renovar, { wait })).resolves.toBe(true);
    expect(renovar).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledWith(1000);
  });

  it("desiste depois do limite e espera em dobro", async () => {
    const renovar = vi.fn(async () => false);
    const wait = vi.fn<(milliseconds: number) => Promise<void>>(async () => undefined);

    await expect(renewWithRetry(renovar, { attempts: 4, wait })).resolves.toBe(false);
    expect(renovar).toHaveBeenCalledTimes(4);
    expect(wait.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000, 4000]);
  });

  it("nao insiste quando o Worker apagou a sessao", async () => {
    const renovar = vi.fn(async () => false);
    const wait = vi.fn(async () => undefined);

    await expect(
      renewWithRetry(renovar, { wait, sessionGone: () => true }),
    ).resolves.toBe(false);
    expect(renovar).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });

  it("nao chama o Worker se outra aba ja conectou", async () => {
    const renovar = vi.fn(async () => false);

    await expect(renewWithRetry(renovar, { connected: () => true })).resolves.toBe(true);
    expect(renovar).not.toHaveBeenCalled();
  });
});
