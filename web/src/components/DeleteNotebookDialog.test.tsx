import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";

import { DeleteNotebookDialog } from "./DeleteNotebookDialog";
import type { Notebook } from "../types";

const caderno: Notebook = {
  id: "nb_viagens",
  name: "Viagens",
  color: "",
  is_default: false,
  kind: "notes",
  subtitle: "",
  author: "",
  synopsis: "",
  language: "",
  goal_words: 0,
  book_status: "drafting",
  entry_count: 3,
  chapter_count: 0,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-02T00:00:00Z",
};

const setup = (over: Partial<ComponentProps<typeof DeleteNotebookDialog>> = {}) => {
  const onClose = vi.fn();
  const onConfirm = vi.fn();
  const { container } = render(
    <DeleteNotebookDialog notebook={caderno} onClose={onClose} onConfirm={onConfirm} {...over} />,
  );
  return { onClose, onConfirm, container };
};

describe("confirmacao de apagar caderno", () => {
  it("diz o que sai e por quanto tempo volta", () => {
    setup();
    expect(screen.getByText("Viagens")).toBeTruthy();
    expect(screen.getByText(/3 notas vão para a lixeira/)).toBeTruthy();
    expect(screen.getByText(/durante 7 dias/)).toBeTruthy();
  });

  it("abre com o foco no cancelar", () => {
    setup();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancelar" }));
  });

  it("confirma uma vez e nao fecha sozinho", () => {
    const { onConfirm, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Apagar" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Esc e o fundo fecham sem apagar", () => {
    const { onConfirm, onClose, container } = setup();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    const backdrop = container.querySelector(".modal-backdrop");
    expect(backdrop).not.toBeNull();
    fireEvent.mouseDown(backdrop as Element);
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("no modo sem lixeira avisa que nao da para desfazer", () => {
    setup({ recoverable: false });
    expect(screen.getByText(/não pode ser desfeita/)).toBeTruthy();
  });
});
