import { beforeEach, describe, expect, it } from "vitest";

import {
  clearBodyDraft,
  clearTitleDraft,
  readBodyDraft,
  readTitleDraft,
  saveBodyDraft,
  saveTitleDraft,
} from "./noteDraft";

beforeEach(() => {
  localStorage.clear();
});

describe("rascunho sincrono da nota", () => {
  it("guarda corpo e titulo por nota e le de volta", () => {
    saveBodyDraft("e1", "texto pendente");
    saveTitleDraft("e1", "Titulo novo");
    expect(readBodyDraft("e1")).toBe("texto pendente");
    expect(readTitleDraft("e1")).toBe("Titulo novo");
    expect(readBodyDraft("e2")).toBeNull();
  });

  it("apaga cada campo sem tocar no outro", () => {
    saveBodyDraft("e1", "corpo");
    saveTitleDraft("e1", "titulo");
    clearBodyDraft("e1");
    expect(readBodyDraft("e1")).toBeNull();
    expect(readTitleDraft("e1")).toBe("titulo");
    clearTitleDraft("e1");
    expect(readTitleDraft("e1")).toBeNull();
  });

  it("nao guarda corpo acima do teto (fica com o autosave)", () => {
    const enorme = "x".repeat(1_500_001);
    saveBodyDraft("e1", enorme);
    expect(readBodyDraft("e1")).toBeNull();
  });

  it("sem storage a leitura devolve null e nao quebra", () => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error("quota");
    };
    try {
      saveBodyDraft("e1", "texto");
      expect(readBodyDraft("e1")).toBeNull();
    } finally {
      Storage.prototype.setItem = setItem;
    }
  });
});
