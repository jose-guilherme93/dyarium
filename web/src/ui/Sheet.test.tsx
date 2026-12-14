import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Sheet, useNarrowScreen } from "./Sheet";

function NarrowProbe() {
  return <span data-testid="probe">{useNarrowScreen() ? "estreito" : "largo"}</span>;
}

function mockNarrowScreen(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}

afterEach(() => {
  Reflect.deleteProperty(window, "matchMedia");
  vi.useRealTimers();
});

describe("Sheet", () => {
  it("e um dialogo com o rotulo do menu e leva o foco para dentro", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "abrir";
    document.body.appendChild(trigger);
    trigger.focus();

    render(
      <Sheet open label="Ações da nota" onClose={() => undefined}>
        <button type="button">Arquivar</button>
      </Sheet>,
    );

    const dialog = screen.getByRole("dialog", { name: "Ações da nota" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("button", { name: "Arquivar" })).toHaveFocus();

    trigger.remove();
  });

  it("devolve o foco a quem abriu quando desmonta", () => {
    vi.useFakeTimers();
    const trigger = document.createElement("button");
    trigger.textContent = "abrir";
    document.body.appendChild(trigger);
    trigger.focus();

    const sheet = (open: boolean) => (
      <Sheet open={open} label="Tags" onClose={() => undefined}>
        <button type="button">sonho</button>
      </Sheet>
    );
    const { rerender } = render(sheet(true));
    expect(screen.getByRole("button", { name: "sonho" })).toHaveFocus();

    rerender(sheet(false));
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();

    trigger.remove();
  });

  it("nao foca campo de texto ao abrir: teclado so com gesto no input", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "abrir";
    document.body.appendChild(trigger);
    trigger.focus();

    render(
      <Sheet open label="Busca" onClose={() => undefined}>
        <input aria-label="Buscar" />
        <button type="button">Confirmar</button>
      </Sheet>,
    );

    expect(screen.getByLabelText("Buscar")).not.toHaveFocus();
    expect(screen.getByRole("button", { name: "Confirmar" })).toHaveFocus();

    trigger.remove();
  });

  it("Escape e toque no veu fecham; toque dentro nao", () => {
    const onClose = vi.fn();
    render(
      <Sheet open label="Importar" onClose={onClose}>
        <button type="button">Do Notion</button>
      </Sheet>,
    );

    fireEvent.pointerDown(screen.getByRole("button", { name: "Do Notion" }));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(document.querySelector(".dy-sheet-backdrop") as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("marca a saida antes de desmontar e respeita o tempo pedido", () => {
    vi.useFakeTimers();
    const sheet = (open: boolean) => (
      <Sheet open={open} label="Provedor" onClose={() => undefined} exitMs={160}>
        <button type="button">Groq</button>
      </Sheet>
    );
    const { rerender } = render(sheet(true));
    expect(document.querySelector(".dy-sheet--closing")).toBeNull();

    rerender(sheet(false));
    expect(document.querySelector(".dy-sheet--closing")).not.toBeNull();
    expect(screen.getByRole("dialog", { name: "Provedor" })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("mantem o foco onde esta quando a folha acompanha um campo", () => {
    render(
      <Sheet open label="Tags existentes" onClose={() => undefined} initialFocus="none">
        <ul>
          <li>
            <button type="button">sonho</button>
          </li>
        </ul>
      </Sheet>,
    );

    expect(screen.getByRole("button", { name: "sonho" })).not.toHaveFocus();
  });

  it("reconhece a tela estreita pelo matchMedia", () => {
    mockNarrowScreen(true);
    const { unmount } = render(<NarrowProbe />);
    expect(screen.getByTestId("probe")).toHaveTextContent("estreito");
    unmount();

    mockNarrowScreen(false);
    render(<NarrowProbe />);
    expect(screen.getByTestId("probe")).toHaveTextContent("largo");
  });
});
