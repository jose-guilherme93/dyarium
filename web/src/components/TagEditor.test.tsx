import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TagEditor } from "./TagEditor";
import { api } from "../api";

vi.mock("../api", () => ({
  api: {
    listEntryTags: vi.fn(async () => ({ tags: [] })),
    listTags: vi.fn(async () => ({ tags: [] })),
    setEntryTags: vi.fn(async () => ({ status: "ok" })),
  },
}));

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

afterEach(() => {
  Reflect.deleteProperty(window, "matchMedia");
});

describe("TagEditor", () => {
  it("serializa duas edicoes rapidas e grava a lista mais recente", async () => {
    let release!: () => void;
    vi.mocked(api.setEntryTags).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ status: "ok" });
        }),
    );

    render(<TagEditor entryId="e1" onChanged={() => undefined} />);
    const input = await screen.findByLabelText("Adicionar tag");

    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(api.setEntryTags).toHaveBeenCalledTimes(1));
    expect(api.setEntryTags).toHaveBeenLastCalledWith("e1", ["a"]);

    fireEvent.change(input, { target: { value: "b" } });
    fireEvent.keyDown(input, { key: "Enter" });
    // A segunda lista espera a primeira gravacao terminar, em vez de correr
    // junto e poder ser sobrescrita pela resposta mais lenta.
    expect(api.setEntryTags).toHaveBeenCalledTimes(1);

    await act(async () => {
      release();
    });
    await waitFor(() => expect(api.setEntryTags).toHaveBeenCalledTimes(2));
    expect(api.setEntryTags).toHaveBeenLastCalledWith("e1", ["a", "b"]);
  });

  it("no telefone as sugestoes sobem como folha e o toque ainda grava a tag", async () => {
    mockNarrowScreen(true);
    vi.mocked(api.listTags).mockResolvedValueOnce({
      tags: [{ id: "t1", name: "sonho", color: "", entry_count: 2 }],
    } as never);

    render(<TagEditor entryId="e1" onChanged={() => undefined} />);
    const input = await screen.findByLabelText("Adicionar tag");
    input.focus();

    fireEvent.change(input, { target: { value: "son" } });
    const sheet = await screen.findByRole("dialog", { name: "Tags existentes" });
    const list = within(sheet).getByRole("listbox", { name: "Tags existentes" });
    // O campo continua com o cursor: a folha apenas acompanha o que se digita.
    expect(input).toHaveFocus();

    fireEvent.mouseDown(within(list).getByRole("button", { name: "sonho" }));
    fireEvent.click(within(list).getByRole("button", { name: "sonho" }));

    await waitFor(() => expect(api.setEntryTags).toHaveBeenCalledWith("e1", ["sonho"]));
    expect(api.setEntryTags).toHaveBeenCalledTimes(1);
  });
});
