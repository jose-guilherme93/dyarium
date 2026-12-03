import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pasta = { name: "Dyarium" } as never;
const remember = vi.fn();
const plano = vi.fn();
const gravar = vi.fn();
const lerManifest = vi.fn();

vi.mock("./folder", () => ({ rememberFolder: () => remember() }));
vi.mock("./vaultLayout", () => ({
  planVaultLayout: (previous?: unknown) => plano(previous as never),
  writeVaultLayout: () => gravar(),
  readVaultManifest: () => lerManifest(),
}));

import {
  flushVaultSync,
  isVaultDirty,
  lastSyncSummary,
  markVaultDirty,
  runVaultSync,
  setVaultTarget,
  setVaultWriteHook,
  subscribeVaultSync,
  setVaultTargetKind,
  vaultSyncState,
} from "./folderSync";
import { markVaultOpened, resetVaultOpened } from "./vaultOpened";

beforeEach(() => {
  vi.useFakeTimers();
  setVaultTarget(null);
  setVaultWriteHook(null);
  localStorage.clear();
  remember.mockReset();
  plano.mockReset();
  gravar.mockReset();
  lerManifest.mockReset();
  remember.mockResolvedValue(pasta);
  plano.mockResolvedValue({ manifest: {}, writes: [], deletes: [], unchanged: 0 });
  gravar.mockResolvedValue(undefined);
  lerManifest.mockResolvedValue(null);
});afterEach(() => {
  setVaultTarget(null);
  vi.useRealTimers();
});

describe("backup automatico na pasta", () => {
  it("grava quinze segundos depois da primeira mudanca", async () => {
    markVaultDirty();
    markVaultDirty();
    await vi.advanceTimersByTimeAsync(14_900);
    expect(plano).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);
    expect(plano).toHaveBeenCalledTimes(1);
    expect(gravar).not.toHaveBeenCalled();
  });

  it("sem pasta lembrada nao faz nada", async () => {
    remember.mockResolvedValueOnce(null);
    const resultado = await runVaultSync();
    expect(resultado).toBeNull();
    expect(plano).not.toHaveBeenCalled();
  });

  it("flushVaultSync grava na hora o que estava sujo e limpa o timer", async () => {
    plano.mockResolvedValueOnce({
      manifest: {},
      writes: [{ path: "notes/a.md.enc", bytes: new Uint8Array() }],
      deletes: [],
      unchanged: 0,
    } as never);
    markVaultDirty();
    expect(isVaultDirty()).toBe(true);

    const resultado = await flushVaultSync();

    expect(plano).toHaveBeenCalledTimes(1);
    expect(gravar).toHaveBeenCalledTimes(1);
    expect(resultado).toMatchObject({ written: 1 });
    expect(isVaultDirty()).toBe(false);

    // O timer curto foi cancelado: nada roda de novo depois.
    await vi.advanceTimersByTimeAsync(120_000);
    expect(plano).toHaveBeenCalledTimes(1);
    expect(gravar).toHaveBeenCalledTimes(1);
  });

  it("duas chamadas de flush compartilham a mesma escrita", async () => {
    plano.mockResolvedValueOnce({
      manifest: {},
      writes: [{ path: "notes/a.md.enc", bytes: new Uint8Array() }],
      deletes: [],
      unchanged: 0,
    } as never);

    const [primeiro, segundo] = await Promise.all([flushVaultSync(), flushVaultSync()]);

    expect(plano).toHaveBeenCalledTimes(1);
    expect(gravar).toHaveBeenCalledTimes(1);
    expect(primeiro).toBe(segundo);
  });

  it("grava o que mudou e guarda o resumo", async () => {
    plano.mockResolvedValueOnce({
      manifest: {},
      writes: [{ path: "notes/a.md.enc", bytes: new Uint8Array() }],
      deletes: ["notes/velha.md.enc"],
      unchanged: 3,
    } as never);

    const resultado = await runVaultSync(pasta);
    expect(gravar).toHaveBeenCalledTimes(1);
    expect(resultado).toMatchObject({ written: 1, deleted: 1, unchanged: 3 });
    expect(lastSyncSummary()?.written).toBe(1);
  });

  it("erro mantem o cofre sujo e tenta de novo", async () => {
    gravar.mockRejectedValueOnce(new Error("pasta sem permissao"));
    plano.mockResolvedValueOnce({
      manifest: {},
      writes: [{ path: "notes/a.md.enc", bytes: new Uint8Array() }],
      deletes: [],
      unchanged: 0,
    } as never);

    await expect(runVaultSync(pasta)).rejects.toThrow("permissao");
    const chamadas = plano.mock.calls.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(plano.mock.calls.length).toBeGreaterThan(chamadas);
  });

  it("usa o alvo configurado quando nenhuma pasta e passada", async () => {
    const drive = { name: "Dyarium no Drive" };
    setVaultTarget(async () => drive as never);
    plano.mockResolvedValueOnce({
      manifest: {},
      writes: [{ path: "notes/a.md.enc", bytes: new Uint8Array() }],
      deletes: [],
      unchanged: 1,
    } as never);

    const resultado = await runVaultSync();

    expect(resultado).toMatchObject({ written: 1, unchanged: 1 });
    expect(gravar).toHaveBeenCalledTimes(1);
    // Com alvo configurado, a pasta lembrada do File System Access nao entra.
    expect(remember).not.toHaveBeenCalled();
  });

  it("pasta explicita vence o alvo configurado", async () => {
    setVaultTarget(async () => null);

    await runVaultSync(pasta);

    expect(plano).toHaveBeenCalledTimes(1);
  });

  it("alvo nulo devolve null sem sujar o cofre", async () => {
    setVaultTarget(async () => null);

    expect(await runVaultSync()).toBeNull();
    expect(plano).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(plano).not.toHaveBeenCalled();
  });

  it("flush com provider nulo limpa a sujeira e nao repete para sempre", async () => {
    setVaultTarget(async () => null);
    markVaultDirty();
    expect(isVaultDirty()).toBe(true);

    expect(await flushVaultSync()).toBeNull();

    // Sem sessao nao ha destino: a sujeira some para o proximo refresh nao
    // reagendar uma escrita que nunca teria para onde ir.
    expect(isVaultDirty()).toBe(false);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(plano).not.toHaveBeenCalled();
  });

  it("alvo que lanca devolve null sem reagendar", async () => {
    setVaultTarget(async () => {
      throw new Error("Drive nao conectado");
    });

    expect(await runVaultSync()).toBeNull();
    expect(plano).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(plano).not.toHaveBeenCalled();
  });

  it("apos sync que escreve, o gancho e chamado com a mesma pasta", async () => {
    const gancho = vi.fn().mockResolvedValue(undefined);
    setVaultWriteHook(gancho);
    plano.mockResolvedValueOnce({
      manifest: {},
      writes: [{ path: "notes/a.md.enc", bytes: new Uint8Array() }],
      deletes: [],
      unchanged: 0,
    } as never);

    await runVaultSync(pasta);

    expect(gancho).toHaveBeenCalledTimes(1);
    expect(gancho).toHaveBeenCalledWith(pasta);
  });

  it("com zero escritas e sem snapshot pendente, o gancho nao e chamado", async () => {
    const gancho = vi.fn().mockResolvedValue(undefined);
    setVaultWriteHook(gancho);

    await runVaultSync(pasta);

    expect(gancho).not.toHaveBeenCalled();
  });

  it("falha do gancho deixa o cofre sujo e rejeita; proximo run com zero escritas chama o gancho e limpa", async () => {
    const gancho = vi
      .fn()
      .mockRejectedValueOnce(new Error("snapshot quebrou"))
      .mockResolvedValue(undefined);
    setVaultWriteHook(gancho);
    plano.mockResolvedValueOnce({
      manifest: {},
      writes: [{ path: "notes/a.md.enc", bytes: new Uint8Array() }],
      deletes: [],
      unchanged: 0,
    } as never);

    await expect(runVaultSync(pasta)).rejects.toThrow("snapshot quebrou");
    expect(isVaultDirty()).toBe(true);

    plano.mockResolvedValueOnce({
      manifest: {},
      writes: [],
      deletes: [],
      unchanged: 0,
    } as never);

    await runVaultSync(pasta);

    expect(gancho).toHaveBeenCalledTimes(2);
    expect(isVaultDirty()).toBe(false);
  });

  it("o estado do envio acompanha sujo, gravando e concluido", async () => {
    const visto: Array<{ dirty: boolean; running: boolean; error: string }> = [];
    const sair = subscribeVaultSync(() => {
      const estado = vaultSyncState();
      visto.push({ dirty: estado.dirty, running: estado.running, error: estado.error });
    });
    plano.mockResolvedValueOnce({
      manifest: {},
      writes: [{ path: "notes/a.md.enc", bytes: new Uint8Array() }],
      deletes: [],
      unchanged: 0,
    } as never);

    markVaultDirty();
    expect(vaultSyncState().dirty).toBe(true);

    await flushVaultSync();
    sair();

    expect(vaultSyncState().dirty).toBe(false);
    expect(vaultSyncState().running).toBe(false);
    expect(vaultSyncState().last).toMatchObject({ written: 1 });
    expect(visto.some((e) => e.dirty)).toBe(true);
    // "gravando" aparece pelo menos uma vez: a barra da nota nao pode pular
    // direto de "sujo" para "no Drive" sem ter enviado.
    expect(visto.some((e) => e.running)).toBe(true);
  });

  it("falha no envio vira estado de erro, e o proximo sucesso limpa", async () => {
    setVaultTarget(async () => pasta as never);    gravar.mockRejectedValueOnce(new Error("Drive 500"));
    plano.mockResolvedValueOnce({
      manifest: {},
      writes: [{ path: "notes/a.md.enc", bytes: new Uint8Array() }],
      deletes: [],
      unchanged: 0,
    } as never);

    await expect(runVaultSync()).rejects.toThrow("Drive 500");
    expect(vaultSyncState()).toMatchObject({ dirty: true, error: "não foi possível enviar" });

    plano.mockResolvedValueOnce({
      manifest: {},
      writes: [],
      deletes: [],
      unchanged: 0,
    } as never);
    await runVaultSync();

    expect(vaultSyncState()).toMatchObject({ dirty: false, error: "" });
  });

  it("nao grava nem apaga o Drive antes de o cofre ser restaurado", async () => {
    resetVaultOpened();
    setVaultTarget(async () => pasta as never);
    setVaultTargetKind("drive");
    markVaultDirty();

    expect(await runVaultSync()).toBeNull();
    expect(plano).not.toHaveBeenCalled();

    markVaultOpened();
    await runVaultSync();
    expect(plano).toHaveBeenCalledTimes(1);

    setVaultTargetKind("none");
    resetVaultOpened();
  });
});
