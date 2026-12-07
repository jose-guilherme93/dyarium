import { describe, expect, it } from "vitest";

import { vaultStatus, type VaultStatusInput } from "./vaultStatus";

function entrada(over: Partial<VaultStatusInput> = {}): VaultStatusInput {
  return {
    configured: true,
    marked: true,
    offline: false,
    scopeDenied: false,
    session: "off",
    renewing: false,
    running: false,
    error: "",
    ...over,
  };
}

describe("vaultStatus", () => {
  it("com sessao viva mostra Drive sem pedir nada", () => {
    expect(vaultStatus(entrada({ session: "connected" }))).toEqual({
      label: "Drive",
      state: "ok",
      needsYou: false,
    });
  });

  it("enquanto o Worker renova mostra conectando, nao reconectar", () => {
    expect(vaultStatus(entrada({ renewing: true }))).toEqual({
      label: "conectando",
      state: "busy",
      needsYou: false,
    });
  });

  it("sem sessao viva e sem renovacao pede reconectar", () => {
    expect(vaultStatus(entrada())).toEqual({
      label: "reconectar",
      state: "warn",
      needsYou: true,
    });
  });

  it("offline escolhido fica local mesmo com conta lembrada", () => {
    expect(vaultStatus(entrada({ offline: true }))).toEqual({
      label: "local",
      state: "local",
      needsYou: false,
    });
  });

  it("build sem Google fica local", () => {
    expect(vaultStatus(entrada({ configured: false }))).toEqual({
      label: "local",
      state: "local",
      needsYou: false,
    });
  });

  it("falha de sync vence o estado da sessao", () => {
    expect(vaultStatus(entrada({ session: "connected", error: "Drive 500" }))).toEqual({
      label: "falhou",
      state: "warn",
      needsYou: true,
    });
  });

  it("sync em curso mostra sincronizando", () => {
    expect(vaultStatus(entrada({ running: true }))).toEqual({
      label: "sincronizando",
      state: "busy",
      needsYou: false,
    });
  });

  it("escopo negado pede reconectar mesmo sem marca", () => {
    expect(vaultStatus(entrada({ marked: false, scopeDenied: true }))).toEqual({
      label: "reconectar",
      state: "warn",
      needsYou: true,
    });
  });
});
