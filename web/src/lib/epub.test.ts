import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";

import { EpubError, epubTitleFromFilename, parseEpub, xhtmlToMarkdown, xhtmlToText } from "./epub";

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
    expect(book.chapters[0].text).toBe("Unica frase.");
    expect(book.chapters[0].text).not.toContain("alert");
  });

  it("preserva enfase, listas e o texto depois delas", () => {
    const bytes = makeEpub({
      "META-INF/container.xml": container,
      "OEBPS/content.opf": opf(["c1"]),
      "OEBPS/c1.xhtml": chapter(
        "A primeira",
        "<p>O <em>chao</em> &amp; <strong>frio</strong>.</p><ul><li>um</li><li>dois</li></ul><p>Fim.</p>",
      ),
    });
    const book = parseEpub(bytes);
    expect(book.chapters[0].text).toContain("O *chao* & **frio**.");
    expect(book.chapters[0].text).toContain("- um\n- dois");
    expect(book.chapters[0].text).toContain("Fim.");
  });

  it("nao perde o fim de um capitulo longo", () => {
    const paragraphs = Array.from({ length: 40 }, (_, i) => `<p>Paragrafo ${i + 1} com frase completa.</p>`).join("");
    const bytes = makeEpub({
      "META-INF/container.xml": container,
      "OEBPS/content.opf": opf(["c1"]),
      "OEBPS/c1.xhtml": chapter("Longo", paragraphs + "<p>ULTIMO PARAGRAFO</p>"),
    });
    const book = parseEpub(bytes);
    expect(book.chapters[0].text).toContain("Paragrafo 40");
    expect(book.chapters[0].text).toContain("ULTIMO PARAGRAFO");
  });

  it("usa o sumario do EPUB e junta capitulo partido em dois arquivos", () => {
    const nav = `<?xml version="1.0" encoding="utf-8"?>
      <html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
      <body><nav epub:type="toc"><ol>
        <li><a href="cover.xhtml">Capa</a></li>
        <li><a href="ch1.xhtml">Capitulo 1</a></li>
        <li><a href="ch2a.xhtml">Capitulo 2</a></li>
        <li><a href="copyright.xhtml">Copyright</a></li>
      </ol></nav></body></html>`;
    const pacote = `<?xml version="1.0"?>
      <package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
      <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Sumario</dc:title></metadata>
      <manifest>
        <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
        <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>
        <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
        <item id="c2a" href="ch2a.xhtml" media-type="application/xhtml+xml"/>
        <item id="c2b" href="ch2b.xhtml" media-type="application/xhtml+xml"/>
        <item id="rights" href="copyright.xhtml" media-type="application/xhtml+xml"/>
      </manifest>
      <spine>
        <itemref idref="cover"/>
        <itemref idref="nav" linear="no"/>
        <itemref idref="c1"/>
        <itemref idref="c2a"/>
        <itemref idref="c2b"/>
        <itemref idref="rights"/>
      </spine></package>`;
    const bytes = makeEpub({
      "META-INF/container.xml": container,
      "OEBPS/content.opf": pacote,
      "OEBPS/nav.xhtml": nav,
      "OEBPS/cover.xhtml": chapter("Capa", "<p>capa</p>"),
      "OEBPS/ch1.xhtml": chapter("Capitulo 1", "<p>primeiro capitulo</p>"),
      "OEBPS/ch2a.xhtml": chapter("Capitulo 2", "<p>primeira parte</p>"),
      "OEBPS/ch2b.xhtml": "<html><body><p>continuacao do capitulo dois</p></body></html>",
      "OEBPS/copyright.xhtml": chapter("Copyright", "<p>todos os direitos</p>"),
    });
    const book = parseEpub(bytes);
    expect(book.chapters.map((item) => item.title)).toEqual(["Capitulo 1", "Capitulo 2"]);
    expect(book.chapters[1].text).toContain("primeira parte");
    expect(book.chapters[1].text).toContain("continuacao do capitulo dois");
    expect(book.chapters.map((item) => item.text).join(" ")).not.toContain("todos os direitos");
  });

  it("le o NCX do EPUB 2", () => {
    const ncx = `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>
      <navPoint id="n1"><navLabel><text>Um</text></navLabel><content src="c1.xhtml"/></navPoint>
      <navPoint id="n2"><navLabel><text>Dois</text></navLabel><content src="c2.xhtml"/></navPoint>
    </navMap></ncx>`;
    const pacote = `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Ncx</dc:title></metadata><manifest>
      <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
      <item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
      <item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/>
    </manifest><spine toc="ncx"><itemref idref="c1"/><itemref idref="c2"/></spine></package>`;
    const bytes = makeEpub({
      "META-INF/container.xml": container,
      "OEBPS/content.opf": pacote,
      "OEBPS/toc.ncx": ncx,
      "OEBPS/c1.xhtml": chapter("Um", "<p>primeiro</p>"),
      "OEBPS/c2.xhtml": chapter("Dois", "<p>segundo</p>"),
    });
    expect(parseEpub(bytes).chapters.map((item) => item.title)).toEqual(["Um", "Dois"]);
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

describe("xhtmlToMarkdown", () => {
  it("converte paragrafos, enfase, listas e citacao", () => {
    const md = xhtmlToMarkdown(
      new DOMParser().parseFromString(
        `<body><h2>Um</h2><p>frase <em>curta</em></p><ul><li>a</li><li>b</li></ul><blockquote><p>cita</p></blockquote></body>`,
        "text/html",
      ),
    );
    expect(md).toContain("## Um");
    expect(md).toContain("frase *curta*");
    expect(md).toContain("- a\n- b");
    expect(md).toContain("> cita");
  });

  it("escapa marcacao do texto do livro", () => {
    const md = xhtmlToMarkdown(
      new DOMParser().parseFromString("<body><p>2 * 3 = 6 e [nao] vira link</p></body>", "text/html"),
    );
    expect(md).toContain(String.raw`2 \* 3 = 6 e \[nao\] vira link`);
  });
});

describe("epubTitleFromFilename", () => {
  it("limpa extensao e sublinhados", () => {
    expect(epubTitleFromFilename("A_cidade.epub")).toBe("A cidade");
    expect(epubTitleFromFilename(".epub")).toBe("Sem titulo");
  });
});
