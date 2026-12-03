import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  ReactNode,
} from "react";

import { api } from "../api";
import { markdownToHtml } from "../lib/bookExport";
import type { BookExportInput, ExportChapter } from "../lib/bookExport";
import {
  BOOK_FONTS,
  BOOK_FONT_ORDER,
  bookFont,
  type BookFontId,
} from "../lib/bookFonts";
import {
  addBookmark,
  readBookmarks,
  type Bookmark,
} from "../lib/bookmarks";
import { chapterNumber } from "../lib/books";
import { measureColumns } from "../lib/epubColumns";
import {
  buildPageIndex,
  globalPage,
  pageForRatio,
  ratioForPage,
  type PageIndex,
} from "../lib/epubPagination";
import {
  addHighlight,
  applyHighlights,
  highlightsForChapter,
  readHighlights,
  textOffset,
  type Highlight,
} from "../lib/highlights";
import { Icon } from "../ui/icons";
import { useToast } from "./Toasts";
import "./EpubReader.css";

interface EpubReaderProps {
  input: BookExportInput;
  onClose: () => void;
  onChanged: () => void;
}

interface StageSize {
  width: number;
  height: number;
}

interface SelectionContext {
  flow: HTMLElement;
  chapterIndex: number;
  page: number;
}

type PageMode = "spread" | "single";

function pageModeKey(bookId: string): string {
  return `dyarium.book.${bookId}.pagemode`;
}

function readPageMode(bookId: string): PageMode {
  try {
    return localStorage.getItem(pageModeKey(bookId)) === "single" ? "single" : "spread";
  } catch {
    return "spread";
  }
}

const MIN_BODY = 14;
const MAX_BODY = 30;
const PAGE_GAP = 20;
const A4_RATIO = 210 / 297;
const EMPTY_HIGHLIGHTS: Highlight[] = [];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readStageSize(): StageSize {
  if (typeof window === "undefined") return { width: 900, height: 700 };
  return {
    width: Math.max(360, window.innerWidth - 300),
    height: Math.max(420, window.innerHeight - 120),
  };
}

function chapterKey(bookId: string): string {
  return `dyarium.book.${bookId}.chapter`;
}

function positionKey(bookId: string, chapterId: string): string {
  return `dyarium.book.${bookId}.position.${chapterId}`;
}

function readText(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function readRatio(bookId: string, chapterId: string): number {
  const value = Number(readText(positionKey(bookId, chapterId)));
  return Number.isFinite(value) ? clamp(value, 0, 1) : 0;
}

/** EPUBs antigos gravaram o titulo do capitulo como primeira linha do corpo. */
function bodyMarkdown(markdown: string, title: string): string {
  const lines = markdown.split("\n");
  const first = (lines[0] ?? "").replace(/^#\s+/, "").trim();
  if (!title.trim() || first !== title.trim()) return markdown;
  let start = 1;
  while (start < lines.length && !lines[start].trim()) start += 1;
  return lines.slice(start).join("\n");
}

/** Texto sem tags, para aproximar a pagina de uma citacao guardada. */
function textOfHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

interface EpubFlowProps {
  html: string;
  highlights: Highlight[];
  style: CSSProperties;
  onMouseUp: (event: ReactMouseEvent<HTMLDivElement>) => void;
}

/**
 * O fluxo de uma folha: o capitulo inteiro em colunas do tamanho da pagina.
 * A folha mostra a coluna certa pelo deslocamento; o HTML e reescrito antes de
 * aplicar os destaques para a operacao ser idempotente.
 */
function EpubFlow({ html, highlights, style, onMouseUp }: EpubFlowProps) {
  const flowRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const node = flowRef.current;
    if (!node) return;
    node.innerHTML = html;
    applyHighlights(node, highlights);
  }, [html, highlights]);

  return (
    <div
      className="epub-flow"
      ref={flowRef}
      style={style}
      onMouseUp={onMouseUp}
    />
  );
}

/**
 * Leitor do EPUB: paginas A4 reais, folha dupla no desktop e uma no estreito.
 * A superficie inteira e a leitura; a casa do livro nao aparece.
 */
export function EpubReader({ input, onClose, onChanged }: EpubReaderProps) {
  const { book } = input;
  const toast = useToast();

  const stageRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef(0);
  const loadedBookRef = useRef("");
  const saveTimer = useRef<number | undefined>(undefined);
  const fontTimer = useRef<number | undefined>(undefined);
  const bodyPxRef = useRef(book.body_px && book.body_px > 0 ? book.body_px : 18);
  const fontIdRef = useRef<BookFontId>((book.body_font as BookFontId) || "newsreader");
  const leadingRef = useRef(
    book.body_leading && book.body_leading > 0 ? book.body_leading : 160,
  );
  const selectionRef = useRef<SelectionContext | null>(null);

  const readable = useMemo(
    () =>
      input.chapters.filter(
        (chapter) =>
          chapter.entry.chapter_kind !== "part" &&
          (chapter.words > 0 || chapter.markdown.trim().length > 0),
      ),
    [input],
  );

  const htmls = useMemo(
    () =>
      readable.map((chapter) =>
        markdownToHtml(bodyMarkdown(chapter.markdown, chapter.entry.title)),
      ),
    [readable],
  );

  const chapterTexts = useMemo(() => htmls.map(textOfHtml), [htmls]);
  const entries = useMemo(() => readable.map((chapter) => chapter.entry), [readable]);
  const initialIndex = useMemo(
    () => buildPageIndex(readable.map(() => 1)),
    [readable],
  );

  const [pageIndex, setPageIndex] = useState<PageIndex>(initialIndex);
  const pageIndexRef = useRef<PageIndex>(initialIndex);
  const [page, setPage] = useState(0);
  const [stageSize, setStageSize] = useState<StageSize>(readStageSize);
  const [bodyPx, setBodyPx] = useState(() =>
    book.body_px && book.body_px > 0 ? book.body_px : 18,
  );
  const [fontId, setFontId] = useState<BookFontId>(
    () => (book.body_font as BookFontId) || "newsreader",
  );
  const [leadingValue, setLeadingValue] = useState(
    () => (book.body_leading && book.body_leading > 0 ? book.body_leading : 160),
  );
  const [pageMode, setPageMode] = useState<PageMode>(() => readPageMode(book.id));
  const [panelOpen, setPanelOpen] = useState(false);
  const [fontVisible, setFontVisible] = useState(false);
  const [tocOpen, setTocOpen] = useState(
    () => typeof window === "undefined" || window.innerWidth > 900,
  );
  const [tocTab, setTocTab] = useState<"toc" | "marks" | "quotes">("toc");
  const [fontOpen, setFontOpen] = useState(false);
  const [marks, setMarks] = useState<Bookmark[]>(() => readBookmarks(book.id));
  const [quotes, setQuotes] = useState<Highlight[]>(() => readHighlights(book.id));
  const [selectionMenu, setSelectionMenu] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const [measured, setMeasured] = useState(false);
  const [compact, setCompact] = useState(
    () => typeof window !== "undefined" && window.innerWidth <= 900,
  );

  const leading = leadingValue / 100;
  const font = bookFont(fontId);

  const pageHeightFromStage = clamp(stageSize.height - 98, 420, 820);
  const heightPageWidth = pageHeightFromStage * A4_RATIO;
  const availableWidth = Math.max(240, stageSize.width - 48);
  const minPageWidth = 340;
  const canSpread = !compact && availableWidth >= minPageWidth * 2 + PAGE_GAP;
  const spread = canSpread && pageMode === "spread";
  const effectivePageMode: PageMode = spread ? "spread" : "single";
  const pageWidth = spread
    ? Math.min(heightPageWidth, (availableWidth - PAGE_GAP) / 2)
    : Math.min(heightPageWidth, availableWidth);
  const pageHeight = pageWidth / A4_RATIO;
  const margin = pageWidth * 0.095;
  const colW = Math.max(80, pageWidth - margin * 2);
  const colH = Math.max(120, pageHeight - margin * 2 - 36);
  const fontSize = clamp(pageWidth * 0.0274 * (bodyPx / 18), 10, 26);

  useEffect(() => {
    setMarks(readBookmarks(book.id));
    setQuotes(readHighlights(book.id));
    const nextBody = book.body_px && book.body_px > 0 ? book.body_px : 18;
    const nextFont = (book.body_font as BookFontId) || "newsreader";
    const nextLeading =
      book.body_leading && book.body_leading > 0 ? book.body_leading : 160;
    bodyPxRef.current = nextBody;
    fontIdRef.current = nextFont;
    leadingRef.current = nextLeading;
    setBodyPx(nextBody);
    setFontId(nextFont);
    setLeadingValue(nextLeading);
    setPageMode(readPageMode(book.id));
    setPanelOpen(false);
    loadedBookRef.current = "";
    pageRef.current = 0;
    setPage(0);
  }, [book.id, book.body_font, book.body_px]);

  useEffect(() => {
    pageRef.current = page;
  }, [page]);

  useEffect(() => {
    const syncCompact = () => setCompact(window.innerWidth <= 900);
    window.addEventListener("resize", syncCompact);
    return () => window.removeEventListener("resize", syncCompact);
  }, []);

  // No estreito o sumario e gaveta: abre pelo cabecalho e nao cobre a leitura
  // por padrao. Ao voltar para o largo, o usuario reabre se quiser.
  useEffect(() => {
    if (compact) setTocOpen(false);
  }, [compact]);

  useEffect(() => {
    const node = stageRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const width = Math.round(entry.contentRect.width);
      const height = Math.round(entry.contentRect.height);
      if (width <= 0 || height <= 0) return;
      setStageSize((current) =>
        current.width === width && current.height === height
          ? current
          : { width, height },
      );
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (readable.length === 0) {
      setMeasured(true);
      return;
    }

    const counts = htmls.map((html) =>
      measureColumns(html, {
        width: colW,
        height: colH,
        gap: 0,
        fontFamily: font.css,
        fontSize,
        lineHeight: leading,
      }),
    );
    const next = buildPageIndex(counts);
    const current = pageIndexRef.current;
    let chapterIndex: number;
    let ratio: number;

    if (loadedBookRef.current !== book.id) {
      loadedBookRef.current = book.id;
      const savedChapterId = readText(chapterKey(book.id));
      const found = readable.findIndex(
        (chapter) => chapter.entry.id === savedChapterId,
      );
      chapterIndex = found >= 0 ? found : 0;
      const savedId = readable[chapterIndex]?.entry.id ?? "";
      ratio = found >= 0 ? readRatio(book.id, savedId) : 0;
    } else {
      const ref = current.refs[pageRef.current] ??
        current.refs[0] ?? { chapterIndex: 0, pageInChapter: 0 };
      chapterIndex = Math.min(ref.chapterIndex, readable.length - 1);
      ratio = ratioForPage(
        current.counts[ref.chapterIndex] ?? 1,
        ref.pageInChapter,
      );
    }

    chapterIndex = clamp(chapterIndex, 0, readable.length - 1);
    const count = next.counts[chapterIndex] ?? 1;
    const pageInChapter = pageForRatio(count, ratio);
    const nextPage = globalPage(next, chapterIndex, pageInChapter);

    pageIndexRef.current = next;
    pageRef.current = nextPage;
    setPageIndex(next);
    setPage(nextPage);
    setMeasured(true);
  }, [book.id, colW, colH, font.css, fontSize, leading, htmls, readable]);

  useEffect(() => {
    return () => {
      window.clearTimeout(saveTimer.current);
      window.clearTimeout(fontTimer.current);
    };
  }, []);

  useEffect(() => {
    if (readable.length === 0) return;
    const ref = pageIndex.refs[page];
    const chapter = ref ? readable[ref.chapterIndex] : null;
    if (!ref || !chapter) return;
    try {
      localStorage.setItem(chapterKey(book.id), chapter.entry.id);
      localStorage.setItem(
        positionKey(book.id, chapter.entry.id),
        String(
          ratioForPage(
            pageIndex.counts[ref.chapterIndex] ?? 1,
            ref.pageInChapter,
          ),
        ),
      );
    } catch {
      // sem armazenamento: a leitura continua, sem lembrar a posicao
    }
  }, [book.id, page, pageIndex, readable]);

  const goToPage = useCallback((target: number) => {
    setPage((current) => {
      const last = Math.max(0, pageIndexRef.current.total - 1);
      const next = clamp(target, 0, last);
      pageRef.current = next;
      return next === current ? current : next;
    });
    setSelectionMenu(null);
  }, []);

  const turn = useCallback(
    (direction: number) => {
      const step = spread ? 2 : 1;
      setPage((current) => {
        const last = Math.max(0, pageIndexRef.current.total - 1);
        const next = clamp(current + direction * step, 0, last);
        pageRef.current = next;
        return next === current ? current : next;
      });
      setSelectionMenu(null);
    },
    [spread],
  );

  // O vazio ao lado das folhas tambem vira pagina: esquerda volta, direita avanca.
  const handleStageClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const middle = rect.left + rect.width / 2;
    turn(event.clientX < middle ? -1 : 1);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "SELECT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        turn(-1);
      } else if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        turn(1);
      } else if (event.key === "Home") {
        event.preventDefault();
        goToPage(0);
      } else if (event.key === "End") {
        event.preventDefault();
        goToPage(pageIndexRef.current.total - 1);
      } else if (event.key === "Escape") {
        setSelectionMenu(null);
        setFontOpen(false);
        setPanelOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goToPage, turn]);

  const goToChapter = (chapterIndex: number, pageInChapter = 0) => {
    const index = pageIndexRef.current;
    const count = index.counts[chapterIndex] ?? 1;
    const target = globalPage(
      index,
      chapterIndex,
      clamp(pageInChapter, 0, count - 1),
    );
    goToPage(target);
    if (compact) setTocOpen(false);
  };

  const bookmarkPage = (mark: Bookmark): number => {
    const chapterIndex = readable.findIndex(
      (chapter) => chapter.entry.id === mark.chapterId,
    );
    if (chapterIndex < 0) return 1;
    const count = pageIndex.counts[chapterIndex] ?? 1;
    return (
      globalPage(pageIndex, chapterIndex, pageForRatio(count, mark.offset)) + 1
    );
  };

  const quotePage = (highlight: Highlight): number => {
    const chapterIndex = readable.findIndex(
      (chapter) => chapter.entry.id === highlight.chapterId,
    );
    if (chapterIndex < 0) return 1;
    const text = chapterTexts[chapterIndex] ?? "";
    const ratio =
      text.length > 0 ? clamp(highlight.start / text.length, 0, 1) : 0;
    const count = pageIndex.counts[chapterIndex] ?? 1;
    return globalPage(pageIndex, chapterIndex, pageForRatio(count, ratio)) + 1;
  };

  const persistSettings = useCallback(
    (size: number, id: BookFontId, nextLeading = leadingRef.current) => {
      bodyPxRef.current = size;
      fontIdRef.current = id;
      leadingRef.current = nextLeading;
      setBodyPx(size);
      setFontId(id);
      setLeadingValue(nextLeading);
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        void api
          .updateNotebook(book.id, {
            body_px: size,
            body_font: id,
            body_leading: nextLeading,
          })
          .then(() => onChanged())
          .catch(() => toast.notify("Não foi possível salvar a leitura.", "error"));
      }, 400);
    },
    [book.id, onChanged, toast],
  );

  const changePageMode = (mode: PageMode) => {
    setPageMode(mode);
    try {
      localStorage.setItem(pageModeKey(book.id), mode);
    } catch {
      // sem armazenamento: a preferencia vale so para esta sessao
    }
  };

  // Ctrl+roda muda o tamanho da letra, nao a escala da folha: a pagina
  // continua A4 e o texto repagina.
  const changeFont = useCallback(
    (delta: number) => {
      const next = clamp(bodyPxRef.current + delta, MIN_BODY, MAX_BODY);
      setFontVisible(true);
      window.clearTimeout(fontTimer.current);
      fontTimer.current = window.setTimeout(() => setFontVisible(false), 2000);
      if (next === bodyPxRef.current) return;
      persistSettings(next, fontIdRef.current);
    },
    [persistSettings],
  );

  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      changeFont(event.deltaY < 0 ? 1 : -1);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [changeFont]);

  const closeSelection = () => {
    setSelectionMenu(null);
  };

  const handleFlowMouseUp = (
    event: ReactMouseEvent<HTMLDivElement>,
    chapterIndex: number,
    pageNumber: number,
  ) => {
    const flow = event.currentTarget;
    const selection = window.getSelection();
    if (
      !selection ||
      selection.isCollapsed ||
      selection.rangeCount === 0
    ) {
      setSelectionMenu(null);
      return;
    }
    const range = selection.getRangeAt(0);
    if (
      !flow.contains(range.startContainer) ||
      !flow.contains(range.endContainer)
    ) {
      setSelectionMenu(null);
      return;
    }
    const rect =
      typeof range.getBoundingClientRect === "function"
        ? range.getBoundingClientRect()
        : { left: 0, top: 0, width: 0, bottom: 0 };
    const menuWidth = 260;
    const left = Math.max(
      8,
      Math.min(
        window.innerWidth - menuWidth - 8,
        rect.left + rect.width / 2 - menuWidth / 2,
      ),
    );
    const top = rect.top > 70 ? rect.top - 44 : rect.bottom + 8;
    selectionRef.current = { flow, chapterIndex, page: pageNumber };
    setSelectionMenu({ left, top });
  };

  const markCitation = () => {
    const context = selectionRef.current;
    const selection = window.getSelection();
    if (
      !context ||
      !selection ||
      selection.isCollapsed ||
      selection.rangeCount === 0
    ) {
      closeSelection();
      return;
    }
    const chapter = readable[context.chapterIndex];
    const range = selection.getRangeAt(0);
    const quote = range.toString();
    if (!chapter || !quote.trim()) {
      closeSelection();
      return;
    }
    const start = textOffset(
      context.flow,
      range.startContainer,
      range.startOffset,
    );
    if (start < 0) {
      closeSelection();
      return;
    }
    setQuotes(
      addHighlight(book.id, {
        chapterId: chapter.entry.id,
        chapterTitle: chapter.entry.title || "Sem título",
        quote,
        start,
        length: quote.length,
      }),
    );
    toast.notify("Citação marcada", "success");
    selection.removeAllRanges();
    closeSelection();
  };

  const copySelection = () => {
    const selection = window.getSelection();
    const text = selection?.toString() ?? "";
    if (!text) {
      closeSelection();
      return;
    }
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      toast.notify("Não foi possível copiar.", "error");
      closeSelection();
      return;
    }
    clipboard.writeText(text).then(
      () => toast.notify("Copiado", "success"),
      () => toast.notify("Não foi possível copiar.", "error"),
    );
    selection?.removeAllRanges();
    closeSelection();
  };

  const markPage = () => {
    const context = selectionRef.current;
    const chapter = context ? readable[context.chapterIndex] : null;
    if (!context || !chapter) {
      closeSelection();
      return;
    }
    const index = pageIndexRef.current;
    const ref =
      index.refs[context.page] ?? index.refs[pageRef.current] ?? index.refs[0];
    const count = index.counts[context.chapterIndex] ?? 1;
    const pageInChapter =
      ref && ref.chapterIndex === context.chapterIndex ? ref.pageInChapter : 0;
    setMarks(
      addBookmark(book.id, {
        chapterId: chapter.entry.id,
        chapterTitle: chapter.entry.title || "Sem título",
        offset: ratioForPage(count, pageInChapter),
      }),
    );
    toast.notify("Marcador adicionado", "success");
    window.getSelection()?.removeAllRanges();
    closeSelection();
  };

  useEffect(() => {
    if (!selectionMenu) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".ep-sel")) return;
      setSelectionMenu(null);
    };
    const onScroll = () => setSelectionMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectionMenu(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    const stage = stageRef.current;
    stage?.addEventListener("scroll", onScroll);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      stage?.removeEventListener("scroll", onScroll);
    };
  }, [selectionMenu]);

  const highlightsByChapter = useMemo(() => {
    const map = new Map<string, Highlight[]>();
    for (const chapter of readable) {
      map.set(
        chapter.entry.id,
        highlightsForChapter(quotes, chapter.entry.id),
      );
    }
    return map;
  }, [quotes, readable]);

  const total = Math.max(1, pageIndex.total);
  const step = spread ? 2 : 1;
  const shownEnd = Math.min(total, page + step);
  const progress = (shownEnd / total) * 100;
  const currentRef = pageIndex.refs[page] ?? pageIndex.refs[0] ?? null;
  const currentChapter: ExportChapter | null = currentRef
    ? (readable[currentRef.chapterIndex] ?? null)
    : null;
  const currentNumber = currentChapter
    ? chapterNumber(entries, currentChapter.entry.id)
    : 0;
  const crumb = currentChapter
    ? currentNumber > 0
      ? `Capítulo ${currentNumber} · ${currentChapter.entry.title || "Sem título"}`
      : currentChapter.entry.title || "Sem título"
    : "Sem texto";

  const bookHead = (
    <div className="ep-book">
      <b>{book.name}</b>
      <span>{book.author || book.subtitle || "EPUB"}</span>
    </div>
  );

  if (readable.length === 0) {
    return (
      <div
        className="epub-reader"
        role="dialog"
        aria-modal="true"
        aria-label={`Ler ${book.name}`}
      >
        <header className="ep-bar">
          <button
            type="button"
            className="ep-icon"
            aria-label="Voltar para a estante"
            onClick={onClose}
          >
            ←
          </button>
          {bookHead}
        </header>
        <div className="ep-reading-state" role="status">
          <i className="ep-state-mark" aria-hidden="true" />
          <b>Sem texto</b>
        </div>
      </div>
    );
  }

  const renderBlank = (side: "left" | "right"): ReactNode => (
    <div
      key={`blank-${side}-${page}`}
      className={`ep-page ep-page--blank ep-page--${side}`}
      style={{ width: pageWidth, height: pageHeight }}
      aria-hidden="true"
    />
  );

  const renderSheet = (
    globalIndex: number,
    side: "left" | "right" | "single",
  ): ReactNode => {
    const ref = pageIndex.refs[globalIndex];
    if (!ref) return renderBlank(side === "right" ? "right" : "left");
    const chapter = readable[ref.chapterIndex];
    if (!chapter) return renderBlank(side === "right" ? "right" : "left");
    const chapterHighlights =
      highlightsByChapter.get(chapter.entry.id) ?? EMPTY_HIGHLIGHTS;
    const flowStyle: CSSProperties = {
      width: colW,
      height: colH,
      columnWidth: colW,
      columnGap: 0,
      columnFill: "auto",
      transform: `translateX(${-ref.pageInChapter * colW}px)`,
      fontFamily: font.css,
      fontSize: `${fontSize}px`,
      lineHeight: String(leading),
      textAlign: "justify",
    };
    return (
      <article
        key={`page-${globalIndex}`}
        className={`ep-page ep-page--${side}`}
        style={{ width: pageWidth, height: pageHeight, padding: margin }}
        aria-label={`Página ${globalIndex + 1} de ${total}`}
      >
        <div className="ep-runhead">
          <span>{book.name}</span>
          <span>{chapter.entry.title || "Sem título"}</span>
        </div>
        <div
          className="ep-viewport"
          style={{ width: colW, height: colH }}
        >
          <EpubFlow
            html={htmls[ref.chapterIndex] ?? ""}
            highlights={chapterHighlights}
            style={flowStyle}
            onMouseUp={(event) =>
              handleFlowMouseUp(event, ref.chapterIndex, globalIndex)
            }
          />
        </div>
        <div className="ep-folio">{globalIndex + 1}</div>
        {side !== "right" ? (
          <button
            type="button"
            className="ep-edge ep-edge--left"
            style={{ width: margin }}
            aria-label="Voltar página (lado esquerdo)"
            title="Página anterior"
            disabled={page <= 0}
            onClick={() => turn(-1)}
          />
        ) : null}
        {side !== "left" ? (
          <button
            type="button"
            className="ep-edge ep-edge--right"
            style={{ width: margin }}
            aria-label="Avançar página (lado direito)"
            title="Próxima página"
            disabled={shownEnd >= total}
            onClick={() => turn(1)}
          />
        ) : null}
      </article>
    );
  };

  const tocTabs: Array<{ id: "toc" | "marks" | "quotes"; label: string }> = [
    { id: "toc", label: "Sumário" },
    { id: "marks", label: marks.length > 0 ? `Marcadores (${marks.length})` : "Marcadores" },
    { id: "quotes", label: quotes.length > 0 ? `Citações (${quotes.length})` : "Citações" },
  ];

  return (
    <div
      className={compact ? "epub-reader is-compact" : "epub-reader"}
      role="dialog"
      aria-modal="true"
      aria-label={`Ler ${book.name}`}
    >
      <header className="ep-bar">
        <div className="ep-progress" aria-hidden="true">
          <i style={{ width: `${progress}%` }} />
        </div>
        <button
          type="button"
          className="ep-icon"
          aria-label="Voltar para a estante"
          onClick={onClose}
        >
          ←
        </button>
        {bookHead}
        <span className="ep-crumb">{crumb}</span>
        <div className="ep-tools">
          <button
            type="button"
            className={tocOpen ? "ep-tool is-on" : "ep-tool"}
            aria-label="Alternar sumário"
            aria-expanded={tocOpen}
            onClick={() => {
              setTocOpen((value) => !value);
              setSelectionMenu(null);
            }}
          >
            <span aria-hidden="true">‹</span>
            <span className="ep-tool-text">Sumário</span>
          </button>
          <button
            type="button"
            className={fontOpen ? "ep-tool ep-aa is-on" : "ep-tool ep-aa"}
            aria-label="Tamanho e fonte"
            aria-expanded={fontOpen}
            onClick={() => {
              setFontOpen((value) => !value);
              setPanelOpen(false);
              setSelectionMenu(null);
            }}
          >
            Aa
          </button>
          <div className="ep-zoom" aria-label="Tamanho da letra">
            <button
              type="button"
              aria-label="Diminuir fonte"
              onClick={() => changeFont(-1)}
            >
              −
            </button>
            <b className="ep-zoom-value">{bodyPx} px</b>
            <button
              type="button"
              aria-label="Aumentar fonte"
              onClick={() => changeFont(1)}
            >
              +
            </button>
          </div>
          <button
            type="button"
            className={panelOpen ? "ep-tool is-on" : "ep-tool"}
            aria-label="Painel do livro"
            aria-expanded={panelOpen}
            onClick={() => {
              setPanelOpen((value) => !value);
              setFontOpen(false);
              setSelectionMenu(null);
            }}
          >
            <Icon name="panel" size={14} />
            <span className="ep-tool-text">Painel</span>
          </button>
        </div>
      </header>

      {fontOpen ? (
        <div className="ep-font" role="group" aria-label="Tamanho e fonte">
          <div className="ep-size">
            <button
              type="button"
              className="ep-button"
              aria-label="Diminuir letra"
              disabled={bodyPx <= MIN_BODY}
              onClick={() => persistSettings(Math.max(MIN_BODY, bodyPx - 1), fontId)}
            >
              A−
            </button>
            <span>{bodyPx}</span>
            <button
              type="button"
              className="ep-button"
              aria-label="Aumentar letra"
              disabled={bodyPx >= MAX_BODY}
              onClick={() => persistSettings(Math.min(MAX_BODY, bodyPx + 1), fontId)}
            >
              A+
            </button>
          </div>
          <label className="ep-font-label">
            <span>Fonte</span>
            <select
              aria-label="Fonte"
              value={fontId}
              onChange={(event) =>
                persistSettings(bodyPx, event.target.value as BookFontId)
              }
            >
              {BOOK_FONT_ORDER.map((id) => (
                <option key={id} value={id}>
                  {BOOK_FONTS[id].label}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      <div className="ep-body">
        {compact && tocOpen ? (
          <button
            type="button"
            className="ep-toc-scrim"
            aria-label="Fechar sumário"
            onClick={() => setTocOpen(false)}
          />
        ) : null}
        <aside
          className={tocOpen ? "ep-toc" : "ep-toc is-closed"}
          aria-label="Sumário do livro"
          aria-hidden={!tocOpen}
        >
          <div className="ep-toc-head">
            <b>Sumário</b>
            <button
              type="button"
              className="ep-icon"
              aria-label="Minimizar sumário"
              onClick={() => setTocOpen(false)}
            >
              ‹
            </button>
          </div>
          <div className="ep-toc-tabs" role="tablist" aria-label="Sumário">
            {tocTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={tocTab === tab.id}
                className={
                  tocTab === tab.id ? "ep-toc-tab is-on" : "ep-toc-tab"
                }
                onClick={() => setTocTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="ep-toc-list">
            {tocTab === "toc"
              ? readable.map((chapter, chapterIndex) => {
                  const start = pageIndex.starts[chapterIndex] ?? 1;
                  const on = currentRef?.chapterIndex === chapterIndex;
                  return (
                    <button
                      key={chapter.entry.id}
                      type="button"
                      className={
                        on ? "ep-toc-item is-current" : "ep-toc-item"
                      }
                      aria-label={`${chapter.entry.title || "Sem título"}, página ${start}`}
                      onClick={() => goToChapter(chapterIndex)}
                    >
                      <span className="ep-toc-name">
                        {chapter.entry.title || "Sem título"}
                      </span>
                      <span className="ep-toc-page">p. {start}</span>
                    </button>
                  );
                })
              : null}
            {tocTab === "marks"
              ? marks.length > 0
                ? marks.map((mark) => {
                    const page = bookmarkPage(mark);
                    return (
                      <button
                        key={mark.id}
                        type="button"
                        className="ep-toc-item"
                        aria-label={`${mark.chapterTitle || "Sem título"}, página ${page}`}
                        onClick={() => {
                          const chapterIndex = readable.findIndex(
                            (chapter) =>
                              chapter.entry.id === mark.chapterId,
                          );
                          if (chapterIndex < 0) return;
                          const count =
                            pageIndex.counts[chapterIndex] ?? 1;
                          goToChapter(
                            chapterIndex,
                            pageForRatio(count, mark.offset),
                          );
                        }}
                      >
                        <span className="ep-toc-name">
                          {mark.chapterTitle || "Sem título"}
                        </span>
                        <span className="ep-toc-page">p. {page}</span>
                      </button>
                    );
                  })
                : <p className="ep-toc-empty">Nenhum marcador</p>
              : null}
            {tocTab === "quotes"
              ? quotes.length > 0
                ? quotes.map((highlight) => {
                    const page = quotePage(highlight);
                    return (
                      <button
                        key={highlight.id}
                        type="button"
                        className="ep-toc-quote"
                        aria-label={`Citação em ${highlight.chapterTitle || "Sem título"}, página ${page}`}
                        onClick={() => {
                          const chapterIndex = readable.findIndex(
                            (chapter) =>
                              chapter.entry.id === highlight.chapterId,
                          );
                          if (chapterIndex < 0) return;
                          const text =
                            chapterTexts[chapterIndex] ?? "";
                          const ratio =
                            text.length > 0
                              ? clamp(highlight.start / text.length, 0, 1)
                              : 0;
                          const count =
                            pageIndex.counts[chapterIndex] ?? 1;
                          goToChapter(
                            chapterIndex,
                            pageForRatio(count, ratio),
                          );
                        }}
                      >
                        <span className="ep-toc-quote-text">
                          {highlight.quote}
                        </span>
                        <span className="ep-toc-page">p. {page}</span>
                      </button>
                    );
                  })
                : <p className="ep-toc-empty">Nenhuma citação</p>
              : null}
          </div>
          <div className="ep-toc-foot">{total} páginas</div>
        </aside>

        <main className="ep-stage" ref={stageRef}>
          <div className="ep-stage-inner" onClick={handleStageClick}>
            <div className="ep-spread">
              {spread ? (
                <>
                  {renderSheet(page, "left")}
                  {page + 1 < pageIndex.total
                    ? renderSheet(page + 1, "right")
                    : renderBlank("right")}
                </>
              ) : (
                renderSheet(page, "single")
              )}
            </div>
          </div>
          {!measured ? (
            <div className="ep-measuring" role="status">
              <i className="ep-state-mark" aria-hidden="true" />
              <b>Carregando</b>
            </div>
          ) : null}
        </main>

      {panelOpen ? (
        <aside className="ep-panel" aria-label="Painel do livro">
          <div className="ep-panel-head">
            <b>Livro</b>
            <button
              type="button"
              className="ep-icon"
              aria-label="Fechar painel"
              onClick={() => setPanelOpen(false)}
            >
              ×
            </button>
          </div>
          <div className="ep-panel-body">
            <section className="ep-panel-section">
              <p className="ep-panel-kicker">EPUB</p>
              <h2 className="ep-panel-title">{book.name}</h2>
              {book.author ? (
                <p className="ep-panel-author">{book.author}</p>
              ) : null}
              {book.synopsis ? (
                <p className="ep-panel-synopsis">{book.synopsis}</p>
              ) : null}
              <p className="ep-panel-meta">
                {readable.length} capítulos · {total} páginas
              </p>
              <p className="ep-panel-progress">
                p. {page + 1}
                {shownEnd > page + 1 ? `–${shownEnd}` : ""} de {total} ·{" "}
                {Math.round(progress)}%
              </p>
            </section>

            <section className="ep-panel-section">
              <p className="ep-panel-label">Páginas</p>
              <div className="ep-seg">
                <button
                  type="button"
                  className={effectivePageMode === "single" ? "is-on" : ""}
                  onClick={() => changePageMode("single")}
                >
                  1 página
                </button>
                <button
                  type="button"
                  className={effectivePageMode === "spread" ? "is-on" : ""}
                  disabled={!canSpread}
                  title={
                    canSpread
                      ? undefined
                      : "Feche o sumário para caber duas páginas"
                  }
                  onClick={() => changePageMode("spread")}
                >
                  2 páginas
                </button>
              </div>
            </section>

            <section className="ep-panel-section">
              <p className="ep-panel-label">Fonte</p>
              <select
                className="ep-panel-select"
                aria-label="Fonte"
                value={fontId}
                onChange={(event) =>
                  persistSettings(bodyPx, event.target.value as BookFontId)
                }
              >
                {BOOK_FONT_ORDER.map((id) => (
                  <option key={id} value={id}>
                    {BOOK_FONTS[id].label}
                  </option>
                ))}
              </select>
              <div className="ep-size">
                <button
                  type="button"
                  className="ep-button"
                  aria-label="Diminuir letra"
                  disabled={bodyPx <= MIN_BODY}
                  onClick={() =>
                    persistSettings(Math.max(MIN_BODY, bodyPx - 1), fontId)
                  }
                >
                  A−
                </button>
                <span>{bodyPx}</span>
                <button
                  type="button"
                  className="ep-button"
                  aria-label="Aumentar letra"
                  disabled={bodyPx >= MAX_BODY}
                  onClick={() =>
                    persistSettings(Math.min(MAX_BODY, bodyPx + 1), fontId)
                  }
                >
                  A+
                </button>
              </div>
            </section>

            <section className="ep-panel-section">
              <p className="ep-panel-label">Entrelinha</p>
              <div className="ep-seg">
                {[140, 160, 180].map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={leadingValue === value ? "is-on" : ""}
                    onClick={() => persistSettings(bodyPx, fontId, value)}
                  >
                    {(value / 100).toFixed(1).replace(".", ",")}
                  </button>
                ))}
              </div>
            </section>
          </div>
        </aside>
      ) : null}
      </div>

      <nav className="ep-pager" aria-label="Navegação de páginas">
        <button
          type="button"
          aria-label="Página anterior"
          disabled={page <= 0}
          onClick={() => turn(-1)}
        >
          ←
        </button>
        <span className="ep-pager-label">
          p. {page + 1}
          {shownEnd > page + 1 ? `–${shownEnd}` : ""} de {total}
        </span>
        <span className="ep-pager-track" aria-hidden="true">
          <i style={{ width: `${progress}%` }} />
        </span>
        <button
          type="button"
          aria-label="Próxima página"
          disabled={shownEnd >= total}
          onClick={() => turn(1)}
        >
          →
        </button>
      </nav>

      {fontVisible ? (
        <div className="ep-zoombar" role="status">
          Fonte · {bodyPx} px
        </div>
      ) : null}

      {selectionMenu ? (
        <div
          className="ep-sel"
          role="menu"
          aria-label="Ações da seleção"
          style={{ left: selectionMenu.left, top: selectionMenu.top }}
        >
          <button
            type="button"
            role="menuitem"
            onMouseDown={(event) => event.preventDefault()}
            onClick={markCitation}
          >
            <span className="ep-sel-swatch" aria-hidden="true" />
            Marcar citação
          </button>
          <button
            type="button"
            role="menuitem"
            onMouseDown={(event) => event.preventDefault()}
            onClick={copySelection}
          >
            Copiar
          </button>
          <span className="ep-sel-sep" aria-hidden="true" />
          <button
            type="button"
            role="menuitem"
            onMouseDown={(event) => event.preventDefault()}
            onClick={markPage}
          >
            Marcar página
          </button>
        </div>
      ) : null}
    </div>
  );
}
