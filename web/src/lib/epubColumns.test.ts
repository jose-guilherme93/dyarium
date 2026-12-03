import { afterEach, describe, expect, it, vi } from "vitest";

import { measureColumns } from "./epubColumns";

const box = {
  width: 200,
  height: 300,
  gap: 20,
  fontFamily: "Georgia, serif",
  fontSize: 12,
  lineHeight: 1.6,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("measureColumns", () => {
  it("mede pelo scrollWidth e conta as colunas", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(640);

    expect(measureColumns("<p>Texto</p>", box)).toBe(3);
  });

  it("uma coluna quando o texto cabe na largura", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(200);

    expect(measureColumns("<p>Texto</p>", box)).toBe(1);
  });

  it("sem layout devolve uma coluna", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(0);

    expect(measureColumns("<p>Texto</p>", box)).toBe(1);
  });

  it("remove o elemento de medida do documento", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(420);
    const before = document.body.childElementCount;

    expect(measureColumns("<p>Texto</p>", box)).toBe(2);
    expect(document.body.childElementCount).toBe(before);
  });

  it("saneia medidas invalidas", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(1);

    expect(
      measureColumns("<p>Texto</p>", { ...box, width: 0, height: 0, gap: Number.NaN }),
    ).toBe(1);
  });
});
