import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Select } from "./Select";

const OPCOES = [
  { value: "pt", label: "Português" },
  { value: "en", label: "Inglês" },
  { value: "large", label: "large-v3-turbo", meta: "1.6 GB · exige WebGPU", disabled: true },
];

function telaEstreita(estreita: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: estreita && query.includes("max-width"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

afterEach(() => {
  Reflect.deleteProperty(window, "matchMedia");
});

describe("Select", () => {
  it("em tela larga e o select nativo, com meta junto do rotulo", () => {
    const onChange = vi.fn();
    render(<Select label="Idioma" value="pt" options={OPCOES} onChange={onChange} />);
    const select = screen.getByRole("combobox", { name: "Idioma" });
    expect(select.tagName).toBe("SELECT");
    expect(screen.getByRole("option", { name: "large-v3-turbo · 1.6 GB · exige WebGPU" })).toBeDisabled();
    fireEvent.change(select, { target: { value: "en" } });
    expect(onChange).toHaveBeenCalledWith("en");
  });

  it("no telefone abre a folha com a opcao atual marcada e escolhe", () => {
    telaEstreita(true);
    const onChange = vi.fn();
    render(<Select label="Idioma" value="pt" options={OPCOES} onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Idioma" }));
    const dialogo = screen.getByRole("dialog", { name: "Idioma" });
    expect(dialogo).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Português" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /large-v3-turbo/ })).toBeDisabled();

    fireEvent.click(screen.getByRole("radio", { name: "Inglês" }));
    expect(onChange).toHaveBeenCalledWith("en");
  });
});
