import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";

/** A tela do telefone e reconhecida por matchMedia; no jsdom ele nao existe. */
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

function items(onSelect = vi.fn()): ContextMenuItem[] {
  return [
    { key: "pin", label: "Fixar", onSelect },
    { key: "archive", label: "Arquivar", onSelect },
    { key: "delete", label: "Apagar", danger: true, onSelect },
  ];
}

afterEach(() => {
  Reflect.deleteProperty(window, "matchMedia");
  vi.useRealTimers();
});

describe("ContextMenu", () => {
  it("no desktop continua ancorado no ponto do clique", () => {
    render(
      <ContextMenu x={40} y={60} label="Ações da nota" items={items()} onClose={() => undefined} />,
    );

    const menu = screen.getByRole("menu", { name: "Ações da nota" });
    expect(menu).toHaveStyle({ left: "40px", top: "60px" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(within(menu).getAllByRole("menuitem")).toHaveLength(3);
  });

  it("no telefone as mesmas acoes sobem como folha", () => {
    mockNarrowScreen(true);
    const deliver = vi.fn();
    const onClose = vi.fn();

    render(
      <ContextMenu x={40} y={60} label="Ações da nota" items={items(deliver)} onClose={onClose} />,
    );

    const dialog = screen.getByRole("dialog", { name: "Ações da nota" });
    const menu = within(dialog).getByRole("menu", { name: "Ações da nota" });
    expect(within(menu).getAllByRole("menuitem")).toHaveLength(3);

    fireEvent.click(within(menu).getByRole("menuitem", { name: "Arquivar" }));
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it("no telefone o veu fecha a folha e o toque dentro nao", () => {
    mockNarrowScreen(true);
    vi.useFakeTimers();
    const onClose = vi.fn();

    render(
      <ContextMenu x={40} y={60} label="Ações da nota" items={items()} onClose={onClose} />,
    );

    fireEvent.pointerDown(screen.getByRole("menuitem", { name: "Fixar" }));
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(document.querySelector(".dy-sheet-backdrop") as HTMLElement);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
