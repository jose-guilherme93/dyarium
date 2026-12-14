import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetTextField, restoreFocus, trackTextFields } from "./keyboard";

let stop: () => void;

beforeEach(() => {
  stop = trackTextFields();
  document.body.innerHTML = "";
});

afterEach(() => {
  stop();
  forgetTextField();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("teclado ao fechar um menu", () => {
  it("devolve o cursor ao campo que estava em edicao", () => {
    document.body.innerHTML = '<textarea id="corpo"></textarea><button id="menu">…</button>';
    const campo = document.getElementById("corpo") as HTMLTextAreaElement;
    const botao = document.getElementById("menu") as HTMLButtonElement;

    campo.focus();
    expect(document.activeElement).toBe(campo);

    // A folha roubou o foco e depois fechou: o gatilho e um botao, o campo era
    // o texto — o teclado tem que voltar para o texto.
    botao.focus();
    restoreFocus(botao);

    expect(document.activeElement).toBe(campo);
  });

  it("sem campo recente, o foco volta ao gatilho", () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<input id="busca" /><button id="menu">…</button>';
    const busca = document.getElementById("busca") as HTMLInputElement;
    const botao = document.getElementById("menu") as HTMLButtonElement;

    busca.focus();
    vi.advanceTimersByTime(31_000);
    botao.focus();
    restoreFocus(botao);

    expect(document.activeElement).toBe(botao);
  });

  it("campo de texto como gatilho recebe o foco direto", () => {
    document.body.innerHTML = '<input id="campo" /><button id="outro">…</button>';
    const campo = document.getElementById("campo") as HTMLInputElement;
    restoreFocus(campo);
    expect(document.activeElement).toBe(campo);
  });
});
