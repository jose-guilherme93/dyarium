import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { forgetTextField, restoreFocus, trackTextFields } from "./keyboard";

let stop: () => void;

beforeEach(() => {
  stop = trackTextFields();
  document.body.innerHTML = "";
});

afterEach(() => {
  stop();
  forgetTextField();
  document.body.innerHTML = "";
});

describe("teclado ao fechar um menu", () => {
  it("nao devolve foco ao campo de texto usado antes: foca o gatilho botao", () => {
    document.body.innerHTML = '<textarea id="corpo"></textarea><button id="menu">…</button>';
    const campo = document.getElementById("corpo") as HTMLTextAreaElement;
    const botao = document.getElementById("menu") as HTMLButtonElement;

    campo.focus();
    expect(document.activeElement).toBe(campo);

    botao.focus();
    restoreFocus(botao);

    expect(document.activeElement).toBe(botao);
  });

  it("sem gatilho conectado nao foca campo nenhum", () => {
    document.body.innerHTML = '<input id="busca" />';
    const busca = document.getElementById("busca") as HTMLInputElement;
    busca.focus();
    restoreFocus(null);
    // O que estava focado continua, mas nada novo abriu o teclado.
    expect(document.activeElement).toBe(busca);
  });

  it("campo de texto como gatilho recebe o foco direto", () => {
    document.body.innerHTML = '<input id="campo" /><button id="outro">…</button>';
    const campo = document.getElementById("campo") as HTMLInputElement;
    restoreFocus(campo);
    expect(document.activeElement).toBe(campo);
  });
});
