import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";

import { EpubError, epubTitleFromFilename, parseEpub, xhtmlToText } from "./epub";

function makeEpub(files: Record<string, string>): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(files)) entries[name] = strToU8(content);
  return zipSync(entries);
}

const container = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;

function opf(spine: string[], extra = ""): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>A cidade</dc:title>
    <dc:creator>Ana</dc:creator>
  </metadata>
  <manifest>
    ${spine.map((id) => `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`).join("\n")}
    ${extra}
  </manifest>
  <spine>${spine.map((id) => `<itemref idref="${id}"/>`).join("")}</spine>
</package>`;
}

function chapter(title: string | null, body: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title ?? "sem titulo"}</title><style>p{color:red}</style></head>
<body>${title ? `<h1>${title}</h1>` : ""}${body}<script>alert(1)</script></body></html>`;
}

describe("parseEpub", () => {
  it("le titulo, autor e capitulos na ordem do spine", () => {
    const bytes = makeEpub({
      "META-INF/container.xml": container,
      "OEBPS/content.opf": opf(["c1", "c2"]),
      "OEBPS/c1.xhtml": chapter("A primeira", "<p>O chao estava molhado &amp; frio.</p>"),
      "OEBPS/c2.xhtml": chapter(null, "<p>Segunda parte.</p>"),
    });

    const book = parseEpub(bytes);
    expect(book.title).toBe("A cidade");
    expect(book.author).toBe("Ana");
    expect(book.chapters).toHaveLength(2);
    expect(book.chapters[0].title).toBe("A primeira");
    expect(book.chapters[0].text).toContain("O chao estava molhado & frio.");
    expect(book.chapters[1].title).toBe("Capitulo 2");
    expect(book.chapters[1].text).toBe("Segunda parte.");
  });

  it("pula capitulo vazio e nao le script nem style", () => {
    const bytes = makeEpub({
      "META-INF/container.xml": container,
      "OEBPS/content.opf": opf(["c1", "c2"]),
      "OEBPS/c1.xhtml": chapter(null, "<style>body{x:y}</style>"),
      "OEBPS/c2.xhtml": chapter("Texto", "<p>Unica frase.</p>"),
    });
    const book = parseEpub(bytes);
    expect(book.chapters).toHaveLength(1);
    expect(book.chapters[0].text).toBe("Texto\n\nUnica frase.");
    expect(book.chapters[0].text).not.toContain("alert");
  });

  it("rejeita zip sem container", () => {
    const bytes = makeEpub({ "leiame.txt": "nada" });
    expect(() => parseEpub(bytes)).toThrow(EpubError);
    try {
      parseEpub(bytes);
    } catch (err) {
      expect((err as EpubError).code).toBe("invalid");
    }
  });

  it("rejeita caminho que sai do pacote", () => {
    const bytes = makeEpub({
      "META-INF/container.xml": container.replace("OEBPS/content.opf", "../evil.opf"),
      "evil.opf": opf(["c1"]),
      "OEBPS/c1.xhtml": chapter("Um", "<p>texto</p>"),
    });
    expect(() => parseEpub(bytes)).toThrow(EpubError);
  });

  it("rejeita arquivo vazio", () => {
    expect(() => parseEpub(new Uint8Array())).toThrow(EpubError);
  });
});

describe("xhtmlToText", () => {
  it("separa paragrafos, ignora head e colapsa espaco", () => {
    const text = xhtmlToText(`<html><head><title>x</title></head><body>
      <h2>Um titulo</h2><p>  frase   longa </p><div>outra<br/>linha</div>
    </body></html>`);
    expect(text).toContain("Um titulo");
    expect(text).toContain("frase longa");
    expect(text).toContain("outra\nlinha");
    expect(text).not.toContain("x");
  });
});

describe("epubTitleFromFilename", () => {
  it("limpa extensao e sublinhados", () => {
    expect(epubTitleFromFilename("A_cidade.epub")).toBe("A cidade");
    expect(epubTitleFromFilename(".epub")).toBe("Sem titulo");
  });
});
