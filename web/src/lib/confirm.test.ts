import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import { confirmAction } from "./confirm";

afterEach(() => {
  document.querySelector(".confirm-backdrop")?.remove();
});

describe("confirmAction", () => {
  it("abre o dialogo do sistema com o foco em cancelar", async () => {
    const resposta = confirmAction({
      title: "Apagar nota",
      message: "A nota vai para a Lixeira.",
      detail: "Dá para restaurar em Configurações > Lixeira.",
      confirmLabel: "Apagar nota",
      danger: true,
    });

    const dialogo = await screen.findByRole("dialog", { name: "Apagar nota" });
    expect(within(dialogo).getByText("A nota vai para a Lixeira.")).toBeInTheDocument();
    expect(within(dialogo).getByText(/restaurar/)).toBeInTheDocument();
    expect(document.activeElement).toBe(
      within(dialogo).getByRole("button", { name: "Cancelar" }),
    );

    fireEvent.click(within(dialogo).getByRole("button", { name: "Cancelar" }));
    await expect(resposta).resolves.toBe(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("confirma com o rotulo proprio e devolve true", async () => {
    const resposta = confirmAction({
      title: "Excluir tag",
      message: "Ela sai de 2 notas.",
      confirmLabel: "Excluir",
      danger: true,
    });

    const dialogo = await screen.findByRole("dialog", { name: "Excluir tag" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Excluir" }));

    await expect(resposta).resolves.toBe(true);
    expect(document.querySelector(".confirm-backdrop")).toBeNull();
  });

  it("Esc e o fundo fecham sem confirmar", async () => {
    const fora = vi.fn();
    document.addEventListener("keydown", fora);
    const primeiro = confirmAction({ title: "Primeiro", message: "Esc." });
    await screen.findByRole("dialog", { name: "Primeiro" });
    fireEvent.keyDown(document, { key: "Escape" });
    await expect(primeiro).resolves.toBe(false);
    expect(fora).not.toHaveBeenCalled();
    document.removeEventListener("keydown", fora);

    const segundo = confirmAction({ title: "Segundo", message: "Fundo." });
    await screen.findByRole("dialog", { name: "Segundo" });
    fireEvent.mouseDown(document.querySelector(".confirm-backdrop") as Element);
    await expect(segundo).resolves.toBe(false);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("nunca chama o confirm nativo do navegador", async () => {
    const nativo = vi.spyOn(window, "confirm").mockReturnValue(true);
    const resposta = confirmAction({ title: "Sem janela nativa", message: "Texto." });
    const dialogo = await screen.findByRole("dialog", { name: "Sem janela nativa" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Cancelar" }));

    await expect(resposta).resolves.toBe(false);
    expect(nativo).not.toHaveBeenCalled();
    nativo.mockRestore();
  });
});
