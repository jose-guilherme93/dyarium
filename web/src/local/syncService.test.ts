import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dirty = vi.hoisted(() => ({ cb: null as null | (() => void) }));

vi.mock("./driveMark", () => ({
  driveMarked: vi.fn(() => true),
  rememberDriveVault: vi.fn(),
}));

vi.mock("./authSession", () => ({
  authSessionId: vi.fn(() => "sessao-1"),
}));

vi.mock("./driveSession", () => ({
  driveSessionState: vi.fn(() => "connected"),
  driveVaultRoot: vi.fn(),
  renewDriveSession: vi.fn(async () => true),
}));

vi.mock("./folderSync", () => ({
  isVaultDirty: vi.fn(() => false),
  runVaultSync: vi.fn(async () => null),
  subscribeVaultDirty: vi.fn((cb: () => void) => {
    dirty.cb = cb;
    return () => {
      dirty.cb = null;
    };
  }),
}));

vi.mock("./vaultCloud", () => ({
  openDriveVault: vi.fn(),
  syncVaultToDrive: vi.fn(async () => ({ written: 0, deleted: 0, unchanged: 0, at: "" })),
}));

import { authSessionId } from "./authSession";
import { driveMarked } from "./driveMark";
import { driveSessionState, driveVaultRoot, renewDriveSession } from "./driveSession";
import { isVaultDirty, runVaultSync } from "./folderSync";
import {
  backgroundSyncState,
  requestBackgroundSync,
  resetBackgroundSyncForTests,
  startBackgroundSync,
} from "./syncService";
import { openDriveVault, syncVaultToDrive } from "./vaultCloud";
import type { VaultFolderLike } from "./vaultLayout";

function root(
  meta = { "key.txt": "k0", "state.enc": "m1", "backup.enc": "m2", "manifest.json": "m3" },
) {
  const arquivos: Array<[string, string, number]> = [
    ["key.txt", meta["key.txt"], 5],
    ["state.enc", meta["state.enc"], 10],
    ["backup.enc", meta["backup.enc"], 20],
    ["manifest.json", meta["manifest.json"], 30],
  ];
  const folder: VaultFolderLike = {
    name: "Dyarium",
    getFileHandle: vi.fn() as unknown as VaultFolderLike["getFileHandle"],
    stat: vi.fn(async (nome: string) => {
      const encontrado = arquivos.find(([n]) => n === nome);
      return encontrado ? { modifiedTime: encontrado[1], size: encontrado[2] } : null;
    }),
  };
  return {
    folder,
    assinatura: JSON.stringify({ pasta: "Dyarium", arquivos }),
  };
}

function definirOnline(valor: boolean): void {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: valor });
}

let cleanup: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  definirOnline(true);
  vi.mocked(driveMarked).mockReturnValue(true);
  vi.mocked(authSessionId).mockReturnValue("sessao-1");
  vi.mocked(driveSessionState).mockReturnValue("connected");
  vi.mocked(renewDriveSession).mockResolvedValue(true);
  vi.mocked(isVaultDirty).mockReturnValue(false);
  vi.mocked(runVaultSync).mockResolvedValue(null);
  vi.mocked(openDriveVault).mockResolvedValue({
    restored: { created: 1 },
    synced: null,
    summary: { notes: 1, attachments: 0, bytes: 10 },
    background: null,
  } as never);
  vi.mocked(syncVaultToDrive).mockResolvedValue({
    written: 0,
    deleted: 0,
    unchanged: 0,
    at: "",
  });
  const padrao = root();
  vi.mocked(driveVaultRoot).mockResolvedValue(padrao.folder as never);
});

afterEach(() => {
  cleanup?.();
  cleanup = null;
  resetBackgroundSyncForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("servico de sincronizacao em segundo plano", () => {
  it("nao roda antes de iniciar e o start e idempotente", async () => {
    requestBackgroundSync("manual");
    await vi.advanceTimersByTimeAsync(5000);
    expect(openDriveVault).not.toHaveBeenCalled();

    cleanup = startBackgroundSync({});
    const outro = startBackgroundSync({});
    outro();
    requestBackgroundSync("manual");
    await vi.advanceTimersByTimeAsync(600);
    expect(openDriveVault).toHaveBeenCalledTimes(1);
    expect(backgroundSyncState().lastKind).toBe("pull");
  });

  it("offline nao tenta rede e roda quando a internet volta", async () => {
    cleanup = startBackgroundSync({});
    definirOnline(false);
    requestBackgroundSync("online");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(openDriveVault).not.toHaveBeenCalled();
    expect(backgroundSyncState().pending).toBe(true);

    definirOnline(true);
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(600);
    expect(openDriveVault).toHaveBeenCalledTimes(1);
  });

  it("single-flight: pedidos durante a execucao viram uma proxima rodada", async () => {
    const deferred: { resolver: ((valor: unknown) => void) | null } = { resolver: null };
    let rodada = 0;
    const raiz = root().folder;
    raiz.stat = vi.fn(async (nome: string) => {
      rodada += 1;
      return { modifiedTime: `${nome}-${rodada}`, size: rodada };
    });
    vi.mocked(driveVaultRoot).mockResolvedValue(raiz as never);
    vi.mocked(openDriveVault).mockImplementation(
      () =>
        new Promise((resolve) => {
          deferred.resolver = resolve;
        }) as never,
    );
    cleanup = startBackgroundSync({});
    requestBackgroundSync("manual");
    await vi.advanceTimersByTimeAsync(600);
    expect(openDriveVault).toHaveBeenCalledTimes(1);

    requestBackgroundSync("manual");
    requestBackgroundSync("manual");
    expect(backgroundSyncState().running).toBe(true);
    deferred.resolver?.({
      restored: null,
      synced: null,
      summary: { notes: 0, attachments: 0, bytes: 0 },
      background: null,
    });
    // Esvazia a cadeia de awaits do primeiro ciclo (agenda o pedido pendente).
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(600);
    expect(openDriveVault).toHaveBeenCalledTimes(2);
  });

  it("assinatura igual sem sujeira nao baixa o retrato", async () => {
    const padrao = root();
    localStorage.setItem("dyarium.drive.signature", padrao.assinatura);
    cleanup = startBackgroundSync({});
    requestBackgroundSync("manual");
    await vi.advanceTimersByTimeAsync(600);
    expect(openDriveVault).not.toHaveBeenCalled();
    expect(syncVaultToDrive).not.toHaveBeenCalled();
  });

  it("assinatura mudou baixa, aplica, grava assinatura e avisa onApplied", async () => {
    const padrao = root({
      "key.txt": "k0",
      "state.enc": "novo",
      "backup.enc": "m2",
      "manifest.json": "m3",
    });
    vi.mocked(driveVaultRoot).mockResolvedValue(padrao.folder as never);
    const onApplied = vi.fn();
    cleanup = startBackgroundSync({ onApplied });
    requestBackgroundSync("manual");
    await vi.advanceTimersByTimeAsync(600);
    expect(openDriveVault).toHaveBeenCalledTimes(1);
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("dyarium.drive.signature")).toBe(padrao.assinatura);
    expect(backgroundSyncState().lastKind).toBe("pull");
  });

  it("sujeira local com assinatura igual empurra sem reabrir o cofre", async () => {
    const padrao = root();
    localStorage.setItem("dyarium.drive.signature", padrao.assinatura);
    vi.mocked(isVaultDirty).mockReturnValue(true);
    cleanup = startBackgroundSync({});
    requestBackgroundSync("manual");
    await vi.advanceTimersByTimeAsync(600);
    expect(syncVaultToDrive).toHaveBeenCalledTimes(1);
    expect(openDriveVault).not.toHaveBeenCalled();
    expect(backgroundSyncState().lastKind).toBe("push");
  });

  it("sessao vencida renova antes de sincronizar", async () => {
    vi.mocked(driveSessionState).mockReturnValue("expired");
    cleanup = startBackgroundSync({});
    requestBackgroundSync("manual");
    await vi.advanceTimersByTimeAsync(600);
    expect(renewDriveSession).toHaveBeenCalledTimes(1);
    expect(openDriveVault).toHaveBeenCalledTimes(1);
  });

  it("falha vira retry com backoff, sem lancar erro", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.mocked(openDriveVault).mockRejectedValue(new Error("rede caiu"));
    cleanup = startBackgroundSync({});
    requestBackgroundSync("manual");
    await vi.advanceTimersByTimeAsync(600);
    expect(openDriveVault).toHaveBeenCalledTimes(1);
    expect(backgroundSyncState().lastError).toContain("rede caiu");
    expect(aviso).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(openDriveVault).toHaveBeenCalledTimes(2);
  });

  it("modo offline do site nao toca no Drive", async () => {
    localStorage.setItem("dyarium.mode", "offline");
    cleanup = startBackgroundSync({});
    requestBackgroundSync("manual");
    await vi.advanceTimersByTimeAsync(600);
    expect(openDriveVault).not.toHaveBeenCalled();
    expect(renewDriveSession).not.toHaveBeenCalled();
    expect(syncVaultToDrive).not.toHaveBeenCalled();
  });

  it("sem conta empurra apenas a pasta local quando ha sujeira", async () => {
    vi.mocked(driveMarked).mockReturnValue(false);
    vi.mocked(isVaultDirty).mockReturnValue(true);
    cleanup = startBackgroundSync({});
    requestBackgroundSync("manual");
    await vi.advanceTimersByTimeAsync(600);
    expect(runVaultSync).toHaveBeenCalledTimes(1);
    expect(openDriveVault).not.toHaveBeenCalled();
  });
});
