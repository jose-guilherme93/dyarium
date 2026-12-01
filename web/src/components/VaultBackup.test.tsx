import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// O cofre carrega no efeito de montagem; a pasta local sai da tela, entao so o
// codigo do cofre precisa responder.
vi.mock("../local/vault", () => ({
  ensureVaultCode: vi.fn(async () => "abc"),
  setVaultCode: vi.fn(async (codigo: string) => codigo),
  vaultKeyFromCode: vi.fn(async () => ({})),
}));

import { VaultBackup } from "./VaultBackup";

describe("VaultBackup", () => {
  it("nao oferece mais a pasta local, so o arquivo .zip", async () => {
    render(<VaultBackup />);
    expect(await screen.findByText("Arquivo .zip")).toBeInTheDocument();
    expect(screen.queryByText("Pasta")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "enviar" })).not.toBeInTheDocument();
  });
});
