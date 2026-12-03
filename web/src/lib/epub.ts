import { unzipSync } from "fflate";

/** Um capitulo do EPUB ja em prosa simples. Nada de HTML na saida. */
export interface EpubChapter {
  title: string;
  text: string;
}

export interface ParsedEpub {
  title: string;
  author: string;
  chapters: EpubChapter[];
}

export type EpubErrorCode = "invalid" | "too_large" | "empty";

export class EpubError extends Error {
  readonly code: EpubErrorCode;

  constructor(code: EpubErrorCode, message: string) {
    super(message);
    this.name = "EpubError";
    this.code = code;
  }
}

/** Limites de defesa: EPUB e um zip de terceiros, nunca confiar no tamanho declarado. */
const MAX_INPUT_BYTES = 64 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;
const MAX_FILES = 2000;
const MAX_CHAPTERS = 300;
const MAX_TEXT_CHARS = 2_000_000;

const READABLE = /\.(xhtml|html|htm|xml|opf|ncx)$/i;

function isSafeName(name: string): boolean {
  if (!name || name.startsWith("/") || name.includes("\\")) return false;
  return !name.split("/").some((part) => part === ".." || part === "");
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) {
    throw new EpubError("invalid", "O EPUB tem um XML invalido.");
  }
  return doc;
}

function textOf(doc: Document, namespace: string, name: string): string {
  const el = doc.getElementsByTagNameNS(namespace, name)[0] ?? doc.getElementsByTagName(`dc:${name}`)[0];
  return el?.textContent?.trim() ?? "";
}

function resolveHref(baseFile: string, href: string): string {
  const baseDir = baseFile.includes("/") ? baseFile.slice(0, baseFile.lastIndexOf("/") + 1) : "";
  const url = new URL(href, `https://epub.invalid/${baseDir}`);
  const path = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!isSafeName(path)) throw new EpubError("invalid", "O EPUB aponta para um caminho invalido.");
  return path;
}

const BLOCK = /^(p|div|h[1-6]|li|blockquote|section|article|tr|figcaption|pre)$/;

/** Extrai prosa de um XHTML: paragrafos viram quebras, scripts e estilos somem. */
export function xhtmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const body = doc.body;
  if (!body) return "";
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      parts.push(node.textContent ?? "");
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.nodeName.toLowerCase();
    if (tag === "script" || tag === "style" || tag === "svg" || tag === "head") return;
    if (tag === "br") {
      parts.push("\n");
      return;
    }
    const block = BLOCK.test(tag);
    if (block) parts.push("\n");
    for (const child of Array.from(el.childNodes)) walk(child);
    if (block) parts.push("\n");
  };
  walk(body);
  return parts
    .join("")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function chapterTitle(doc: Document, fallback: string): string {
  for (const selector of ["h1", "h2", "h3"]) {
    const el = doc.querySelector(selector);
    const title = el?.textContent?.replace(/\s+/g, " ").trim();
    if (title) return title;
  }
  return fallback;
}

/**
 * Le um EPUB 3 ou 2 minimo: container.xml -> OPF -> spine -> XHTML.
 * Nao renderiza HTML, nao baixa recursos e nao aceita caminhos fora do zip.
 */
export function parseEpub(input: Uint8Array, fallbackTitle = "Sem titulo"): ParsedEpub {
  if (input.byteLength === 0) throw new EpubError("empty", "O arquivo do EPUB esta vazio.");
  if (input.byteLength > MAX_INPUT_BYTES) {
    throw new EpubError("too_large", "O EPUB passa do limite de 64 MB.");
  }

  let total = 0;
  let count = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(input, {
      filter: (file) => {
        if (!READABLE.test(file.name) || !isSafeName(file.name)) return false;
        count += 1;
        total += file.originalSize;
        if (count > MAX_FILES || total > MAX_UNCOMPRESSED_BYTES) {
          throw new EpubError("too_large", "O EPUB descomprime alem do limite seguro.");
        }
        return true;
      },
    });
  } catch (err) {
    if (err instanceof EpubError) throw err;
    throw new EpubError("invalid", "O arquivo nao e um EPUB valido.");
  }

  const containerBytes = files["META-INF/container.xml"];
  if (!containerBytes) throw new EpubError("invalid", "O EPUB nao tem container.xml.");

  const container = parseXml(decodeUtf8(containerBytes));
  const rootfile = container.getElementsByTagName("rootfile")[0];
  const opfPath = rootfile?.getAttribute("full-path") ?? "";
  if (!opfPath || !files[opfPath] || !isSafeName(opfPath)) {
    throw new EpubError("invalid", "O EPUB nao aponta para o pacote OPF.");
  }

  const opf = parseXml(decodeUtf8(files[opfPath]));
  const title =
    textOf(opf, "http://purl.org/dc/elements/1.1/", "title") ||
    opf.getElementsByTagName("title")[0]?.textContent?.trim() ||
    fallbackTitle;
  const author = textOf(opf, "http://purl.org/dc/elements/1.1/", "creator");

  const manifest = new Map<string, string>();
  for (const item of Array.from(opf.getElementsByTagName("item"))) {
    const id = item.getAttribute("id");
    const href = item.getAttribute("href");
    if (id && href) manifest.set(id, href);
  }

  const spine: string[] = [];
  for (const ref of Array.from(opf.getElementsByTagName("itemref"))) {
    const idref = ref.getAttribute("idref");
    const href = idref ? manifest.get(idref) : null;
    if (href) spine.push(resolveHref(opfPath, href));
  }

  if (spine.length === 0) throw new EpubError("empty", "O EPUB nao tem capitulos para ler.");

  const chapters: EpubChapter[] = [];
  let chars = 0;
  for (const [index, path] of spine.entries()) {
    if (chapters.length >= MAX_CHAPTERS) break;
    const bytes = files[path];
    if (!bytes) continue;
    const html = decodeUtf8(bytes);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const text = xhtmlToText(html);
    if (!text) continue;
    chars += text.length;
    if (chars > MAX_TEXT_CHARS) throw new EpubError("too_large", "O texto do EPUB passa do limite.");
    chapters.push({ title: chapterTitle(doc, `Capitulo ${index + 1}`), text });
  }

  if (chapters.length === 0) throw new EpubError("empty", "O EPUB nao tem texto legivel.");
  return { title, author, chapters };
}

/** Nome de arquivo seguro para virar titulo de caderno. */
export function epubTitleFromFilename(filename: string): string {
  return filename.replace(/\.epub$/i, "").replace(/[_]+/g, " ").trim() || "Sem titulo";
}
