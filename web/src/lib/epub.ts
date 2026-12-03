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

function resolveTarget(baseFile: string, href: string): { path: string; fragment: string } {
  const baseDir = baseFile.includes("/") ? baseFile.slice(0, baseFile.lastIndexOf("/") + 1) : "";
  const url = new URL(href, `https://epub.invalid/${baseDir}`);
  const path = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!isSafeName(path)) throw new EpubError("invalid", "O EPUB aponta para um caminho invalido.");
  return { path, fragment: decodeURIComponent(url.hash.replace(/^#/, "")) };
}

function resolveHref(baseFile: string, href: string): string {
  return resolveTarget(baseFile, href).path;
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

const SKIP_BLOCK = new Set(["script", "style", "svg", "head", "nav"]);

/** Escapa o texto do livro para ele nao virar marcacao por acidente. */
function escapeMarkdown(value: string): string {
  return value
    .replace(/\u00a0/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/([*_`[\]<>#])/g, "\\$1");
}

function inlineMarkdown(node: Node): string {
  if (node.nodeType === 3) return escapeMarkdown(node.textContent ?? "");
  if (node.nodeType !== 1) return "";
  const el = node as Element;
  const tag = el.nodeName.toLowerCase();
  if (SKIP_BLOCK.has(tag)) return "";
  if (tag === "br") return "  \n";
  if (tag === "img") return "";
  const inner = Array.from(el.childNodes).map(inlineMarkdown).join("");
  if ((tag === "strong" || tag === "b") && inner.trim()) return `**${inner}**`;
  if ((tag === "em" || tag === "i") && inner.trim()) return `*${inner}*`;
  if (tag === "code") return `\`${(el.textContent ?? "").replace(/`/g, "\\`")}\``;
  if (tag === "a") {
    const href = el.getAttribute("href") ?? "";
    return /^(https?:|mailto:)/i.test(href) ? `[${inner}](${href})` : inner;
  }
  return inner;
}

function childrenMarkdown(el: Element): string {
  return Array.from(el.childNodes)
    .map((node) => {
      if (node.nodeType === 3) return escapeMarkdown(node.textContent ?? "");
      if (node.nodeType !== 1) return "";
      return blockMarkdown(node as Element);
    })
    .join("");
}

function blockMarkdown(el: Element): string {
  const tag = el.nodeName.toLowerCase();
  if (SKIP_BLOCK.has(tag)) return "";
  if (/^h[1-6]$/.test(tag)) {
    const text = Array.from(el.childNodes).map(inlineMarkdown).join("").trim();
    return text ? `${"#".repeat(Number(tag[1]))} ${text}\n\n` : "";
  }
  if (tag === "p") {
    const text = Array.from(el.childNodes).map(inlineMarkdown).join("").trim();
    return text ? `${text}\n\n` : "";
  }
  if (tag === "blockquote") {
    const inner = childrenMarkdown(el).trim();
    return inner ? `${inner.split("\n").map((line) => `> ${line}`).join("\n")}\n\n` : "";
  }
  if (tag === "ul" || tag === "ol") {
    const items = Array.from(el.children).filter((child) => child.nodeName.toLowerCase() === "li");
    return (
      items
        .map((item, index) => {
          const text = childrenMarkdown(item).trim().replace(/\n/g, "\n  ");
          return `${tag === "ol" ? `${index + 1}. ` : "- "}${text}\n`;
        })
        .join("") + "\n"
    );
  }
  if (tag === "pre") {
    return `\`\`\`\n${(el.textContent ?? "").replace(/```/g, "``\\`")}\n\`\`\`\n\n`;
  }
  if (tag === "hr") return "---\n\n";
  if (tag === "table") {
    const rows = Array.from(el.querySelectorAll("tr"))
      .map((row) =>
        Array.from(row.children)
          .map((cell) => Array.from(cell.childNodes).map(inlineMarkdown).join("").trim())
          .join(" | "),
      )
      .filter(Boolean);
    if (rows.length === 0) return "";
    const separator = rows[0].split("|").map(() => "---").join("|");
    return `${rows[0]}\n${separator}\n${rows.slice(1).join("\n")}\n\n`;
  }
  if (tag === "figcaption") {
    const text = Array.from(el.childNodes).map(inlineMarkdown).join("").trim();
    return text ? `*${text}*\n\n` : "";
  }
  return childrenMarkdown(el);
}

/** XHTML legivel -> markdown: paragrafos, titulos, enfase, listas e citacoes. */
export function xhtmlToMarkdown(input: Document | Element): string {
  const body = input.nodeType === 9 ? (input as Document).body : (input as Element);
  if (!body) return "";
  return childrenMarkdown(body)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}


interface ManifestItem {
  path: string;
  properties: string;
  mediaType: string;
}

interface SpineItem {
  path: string;
  linear: boolean;
}

interface TocNode {
  title: string;
  path: string;
  fragment: string;
  children: TocNode[];
}

interface TocTarget {
  title: string;
  path: string;
  fragment: string;
}

/** Capa, sumario, ficha e navegacao nao sao capitulos de leitura. */
const FRONT_MATTER =
  /(^|\/)(cover|titlepage|title-page|copyright|colophon|toc|nav|contents|sumario|sumário|frontmatter)\.(x?html?|xml|ncx)$/i;

function sameTitle(left: string | null | undefined, right: string): boolean {
  const norm = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();
  return norm(left ?? "") === norm(right);
}

/** Markdown de um XHTML, tirando o cabecalho que repete o titulo do capitulo. */
function fileMarkdown(bytes: Uint8Array, title: string): string {
  const doc = new DOMParser().parseFromString(decodeUtf8(bytes), "text/html");
  const heading = doc.querySelector("h1, h2, h3");
  if (heading && sameTitle(heading.textContent, title)) heading.remove();
  return xhtmlToMarkdown(doc);
}

function parseNavNodes(bytes: Uint8Array, navPath: string): TocNode[] {
  const doc = new DOMParser().parseFromString(decodeUtf8(bytes), "text/html");
  const navs = Array.from(doc.querySelectorAll("nav"));
  const toc =
    navs.find((nav) => {
      const type = nav.getAttribute("epub:type") ?? "";
      return type.split(/\s+/).includes("toc") || nav.getAttribute("role") === "doc-toc";
    }) ?? navs[0];
  const list = toc?.querySelector("ol, ul") ?? doc.querySelector("ol, ul");
  if (!list) return [];

  const readList = (ol: Element): TocNode[] => {
    const nodes: TocNode[] = [];
    for (const li of Array.from(ol.children).filter((child) => child.tagName.toLowerCase() === "li")) {
      const link = Array.from(li.children).find((child) => {
        const tag = child.tagName.toLowerCase();
        return tag === "a" || tag === "span";
      });
      const title = (link?.textContent ?? "").replace(/\s+/g, " ").trim();
      let path = "";
      let fragment = "";
      if (link?.tagName.toLowerCase() === "a") {
        const href = link.getAttribute("href") ?? "";
        if (href) {
          try {
            const target = resolveTarget(navPath, href);
            path = target.path;
            fragment = target.fragment;
          } catch {
            // link invalido: ignora o alvo, mas mantem os filhos
          }
        }
      }
      const sub = Array.from(li.children).find((child) => {
        const tag = child.tagName.toLowerCase();
        return tag === "ol" || tag === "ul";
      });
      const children = sub ? readList(sub) : [];
      if (path || children.length > 0) {
        nodes.push({ title: title || "Sem título", path, fragment, children });
      }
    }
    return nodes;
  };

  return readList(list);
}

function parseNcxNodes(bytes: Uint8Array, ncxPath: string): TocNode[] {
  const doc = parseXml(decodeUtf8(bytes));
  const navMap = doc.getElementsByTagName("navMap")[0];
  if (!navMap) return [];

  const readPoints = (parent: Element): TocNode[] => {
    const nodes: TocNode[] = [];
    for (const point of Array.from(parent.children).filter(
      (child) => child.tagName.toLowerCase() === "navpoint",
    )) {
      const label = point.getElementsByTagName("navLabel")[0];
      const title =
        label?.getElementsByTagName("text")[0]?.textContent?.replace(/\s+/g, " ").trim() ?? "";
      const src = point.getElementsByTagName("content")[0]?.getAttribute("src") ?? "";
      let path = "";
      let fragment = "";
      if (src) {
        try {
          const target = resolveTarget(ncxPath, src);
          path = target.path;
          fragment = target.fragment;
        } catch {
          // link invalido: mantem os filhos
        }
      }
      const children = readPoints(point);
      if (path || children.length > 0) {
        nodes.push({ title: title || "Sem título", path, fragment, children });
      }
    }
    return nodes;
  };

  return readPoints(navMap);
}

function childPaths(node: TocNode): string[] {
  const paths: string[] = [];
  for (const child of node.children) {
    if (child.path) paths.push(child.path);
    paths.push(...childPaths(child));
  }
  return paths;
}

/**
 * Achata o sumario em capitulos. Uma parte sem link desce para os filhos; um
 * item com filhos em arquivos diferentes tambem e parte. Filhos com links no
 * mesmo arquivo sao subsecoes do capitulo, nao capitulos novos.
 */
function tocTargets(nodes: TocNode[]): TocTarget[] {
  const out: TocTarget[] = [];
  const seen = new Set<string>();

  const walk = (list: TocNode[]) => {
    for (const node of list) {
      if (node.path && !FRONT_MATTER.test(node.path)) {
        const differentFiles = childPaths(node).some((path) => path !== node.path);
        if (differentFiles) {
          walk(node.children);
          continue;
        }
        const key = `${node.path}#${node.fragment}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({ title: node.title, path: node.path, fragment: node.fragment });
        }
        continue;
      }
      if (node.children.length > 0) walk(node.children);
    }
  };

  walk(nodes);
  return out;
}

function readToc(files: Record<string, Uint8Array>, manifest: Map<string, ManifestItem>): TocTarget[] {
  const items = [...manifest.values()];
  const nav = items.find((item) => item.properties.split(/\s+/).includes("nav"));
  const ncx = items.find(
    (item) =>
      item.mediaType === "application/x-dtbncx+xml" || item.properties.split(/\s+/).includes("ncx"),
  );
  try {
    if (nav && files[nav.path]) return tocTargets(parseNavNodes(files[nav.path], nav.path));
    if (ncx && files[ncx.path]) return tocTargets(parseNcxNodes(files[ncx.path], ncx.path));
  } catch {
    return [];
  }
  return [];
}

/** Um arquivo com varios itens do sumario precisa ser dividido pelas ancoras. */
function splitFile(bytes: Uint8Array, targets: TocTarget[]): EpubChapter[] {
  const doc = new DOMParser().parseFromString(decodeUtf8(bytes), "text/html");
  const body = doc.body;
  if (!body) return [];
  const children = Array.from(body.children);
  const marks: Array<{ index: number; target: TocTarget }> = [];

  for (const target of targets) {
    if (!target.fragment) continue;
    const anchor = doc.getElementById(target.fragment);
    if (!anchor) continue;
    let node: Element = anchor;
    while (node.parentElement && node.parentElement !== body) node = node.parentElement;
    const index = children.indexOf(node);
    if (index >= 0) marks.push({ index, target });
  }

  if (marks.length === 0) {
    const text = fileMarkdown(bytes, targets[0].title);
    return text ? [{ title: targets[0].title, text }] : [];
  }

  marks.sort((left, right) => left.index - right.index);
  const out: EpubChapter[] = [];
  const used = new Set<number>();
  for (let i = 0; i < marks.length; i += 1) {
    const mark = marks[i];
    if (used.has(mark.index)) continue;
    used.add(mark.index);
    const end = i + 1 < marks.length ? marks[i + 1].index : children.length;
    const container = doc.createElement("div");
    for (let j = mark.index; j < end; j += 1) {
      container.appendChild(children[j].cloneNode(true));
    }
    const heading = container.querySelector("h1, h2, h3");
    if (heading && sameTitle(heading.textContent, mark.target.title)) heading.remove();
    const text = xhtmlToMarkdown(container);
    if (text) out.push({ title: mark.target.title, text });
  }
  return out;
}

/**
 * Segue a ordem do spine, mas comeca um capitulo apenas nos alvos do sumario.
 * Arquivos sem alvo continuam o capitulo anterior: e o que junta um capitulo
 * que o EPUB partiu em varios XHTML e o que deixa capa/sumario/ficha de fora.
 */
function chaptersFromToc(
  files: Record<string, Uint8Array>,
  spine: SpineItem[],
  targets: TocTarget[],
): EpubChapter[] {
  const byPath = new Map<string, TocTarget[]>();
  for (const target of targets) {
    const list = byPath.get(target.path) ?? [];
    list.push(target);
    byPath.set(target.path, list);
  }

  const chapters: EpubChapter[] = [];
  let current: EpubChapter | null = null;
  for (const item of spine) {
    if (!item.linear) continue;
    const bytes = files[item.path];
    if (!bytes) continue;
    const here = byPath.get(item.path);
    if (here && here.length > 0) {
      const made =
        here.length > 1
          ? splitFile(bytes, here)
          : (() => {
              const text = fileMarkdown(bytes, here[0].title);
              return text ? [{ title: here[0].title, text }] : [];
            })();
      for (const chapter of made) {
        chapters.push(chapter);
        current = chapter;
        if (chapters.length >= MAX_CHAPTERS) return chapters;
      }
      if (made.length === 0) current = null;
    } else if (current) {
      if (FRONT_MATTER.test(item.path)) continue;
      const text = fileMarkdown(bytes, current.title);
      if (text) current.text = current.text ? `${current.text}\n\n${text}` : text;
    }
  }
  return chapters;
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

  const manifest = new Map<string, ManifestItem>();
  for (const item of Array.from(opf.getElementsByTagName("item"))) {
    const id = item.getAttribute("id");
    const href = item.getAttribute("href");
    if (!id || !href) continue;
    manifest.set(id, {
      path: resolveHref(opfPath, href),
      properties: item.getAttribute("properties") ?? "",
      mediaType: item.getAttribute("media-type") ?? "",
    });
  }

  const spine: SpineItem[] = [];
  for (const ref of Array.from(opf.getElementsByTagName("itemref"))) {
    const idref = ref.getAttribute("idref");
    const item = idref ? manifest.get(idref) : null;
    if (item) spine.push({ path: item.path, linear: ref.getAttribute("linear") !== "no" });
  }

  if (spine.length === 0) throw new EpubError("empty", "O EPUB nao tem capitulos para ler.");

  const targets = readToc(files, manifest);
  const chapters = targets.length > 0 ? chaptersFromToc(files, spine, targets) : [];

  if (chapters.length === 0) {
    // Sem sumario utilizavel: um capitulo por documento, sem capa/sumario/ficha.
    for (const [index, item] of spine.entries()) {
      if (chapters.length >= MAX_CHAPTERS) break;
      if (!item.linear || FRONT_MATTER.test(item.path)) continue;
      const bytes = files[item.path];
      if (!bytes) continue;
      const doc = new DOMParser().parseFromString(decodeUtf8(bytes), "text/html");
      const title = chapterTitle(doc, `Capitulo ${index + 1}`);
      const heading = doc.querySelector("h1, h2, h3");
      if (heading && sameTitle(heading.textContent, title)) heading.remove();
      const text = xhtmlToMarkdown(doc);
      if (!text) continue;
      chapters.push({ title, text });
    }
  }

  if (chapters.length === 0) throw new EpubError("empty", "O EPUB nao tem texto legivel.");

  let chars = 0;
  for (const chapter of chapters) {
    chars += chapter.text.length;
    if (chars > MAX_TEXT_CHARS) throw new EpubError("too_large", "O texto do EPUB passa do limite.");
  }
  return { title, author, chapters };
}

/** Nome de arquivo seguro para virar titulo de caderno. */
export function epubTitleFromFilename(filename: string): string {
  return filename.replace(/\.epub$/i, "").replace(/[_]+/g, " ").trim() || "Sem titulo";
}
