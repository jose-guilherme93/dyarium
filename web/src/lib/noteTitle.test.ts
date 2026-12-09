import { describe, expect, it } from "vitest";

import type { Entry } from "../types";
import { noteTitle } from "./noteTitle";
import { plainPreview, provisionalTitle } from "./notePreview";

function entry(patch: Partial<Entry>): Entry {
  return {
    id: "nota",
    title: "",
    status: "ready",
    source: "audio",
    notebook_id: "notes",
    original_filename: "",
    content_type: "",
    size_bytes: 0,
    duration_seconds: 0,
    sha256: "",
    recorded_at: "2026-10-10T21:05:00.000Z",
    created_at: "2026-10-10T21:05:00.000Z",
    updated_at: "2026-10-10T21:05:00.000Z",
    tags: [],
    preview: "",
    versions: { title: 1, recorded_at: 1, body: 1 },
    ...patch,
  } as Entry;
}

describe("plainPreview", () => {
  it("remove o marcador de audio e o sufixo de duracao", () => {
    expect(plainPreview("!audio[attachment:att_1]{d=19.81}")).toBe("");
  });

  it("remove imagem e formatacao, mantendo o texto", () => {
    expect(plainPreview("**Oi** ![foto](attachment:att_2){w=50} mundo")).toBe("Oi mundo");
  });
});

describe("noteTitle", () => {
  it("nota so com audio usa data, hora e ano como titulo", () => {
    const d = new Date(2026, 9, 10, 21, 5);
    const titulo = noteTitle(
      entry({ preview: "!audio[attachment:att_1]{d=19.81}", recorded_at: d.toISOString() }),
    );
    expect(titulo).toBe(provisionalTitle(d.toISOString()));
    expect(titulo).toBe("10/10/2026 21:05");
  });

  it("mantem o titulo do usuario", () => {
    expect(noteTitle(entry({ title: "Reuniao", preview: "outra coisa" }))).toBe("Reuniao");
  });

  it("sem titulo usa a previa em texto puro", () => {
    expect(noteTitle(entry({ preview: "**Primeira** linha\nsegunda" }))).toBe("Primeira linha segunda");
  });

  it("titulo automatico antigo cede para a data quando nao ha texto", () => {
    const d = new Date(2026, 0, 3, 9, 7);
    expect(noteTitle(entry({ title: "audio", recorded_at: d.toISOString() }))).toBe(
      "03/01/2026 09:07",
    );
  });

  it("titulo que e o marcador de midia cede para a data", () => {
    const d = new Date(2026, 9, 10, 21, 5);
    expect(
      noteTitle(
        entry({ title: "!audio[attachment:att_1]{d=19.81}", recorded_at: d.toISOString() }),
      ),
    ).toBe("10/10/2026 21:05");
  });

  it("data automatica em ingles vira o formato do produto", () => {
    const d = new Date(2024, 11, 10, 13, 0);
    expect(noteTitle(entry({ title: "Dec 10, 1.00 PM", recorded_at: d.toISOString() }))).toBe(
      "10/12/2024 13:00",
    );
  });

  it("data automatica em portugues e numerica sao idempotentes", () => {
    const d = new Date(2024, 11, 10, 13, 0);
    expect(
      noteTitle(entry({ title: "10 de dezembro de 2024 13:00", recorded_at: d.toISOString() })),
    ).toBe("10/12/2024 13:00");
    expect(noteTitle(entry({ title: "10/12/2024 13:00", recorded_at: d.toISOString() }))).toBe(
      "10/12/2024 13:00",
    );
  });

  it("nota so com imagem usa data, hora e ano como titulo", () => {
    const d = new Date(2026, 9, 10, 21, 5);
    expect(
      noteTitle(
        entry({ preview: "![foto](attachment:att_9){w=50}", recorded_at: d.toISOString() }),
      ),
    ).toBe("10/10/2026 21:05");
  });

  it("sem data legivel cai no rotulo seguro", () => {
    expect(noteTitle(entry({ recorded_at: "", created_at: "" }))).toBe("Sem título");
  });
});
