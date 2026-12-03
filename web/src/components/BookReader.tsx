import { useEffect, useMemo, useRef, useState } from "react";

import { api } from "../api";
import { markdownToHtml } from "../lib/bookExport";
import { chapterGroups, orderedChapters } from "../lib/books";
import {
  BOOK_FONTS,
  BOOK_FONT_ORDER,
  bookFont,
  type BookFontId,
} from "../lib/bookFonts";
import {
  addBookmark,
  bookmarksForChapter,
  readBookmarks,
  removeBookmark,
  type Bookmark,
} from "../lib/bookmarks";
import { useEscape } from "../lib/useEscape";
import type { BookExportInput } from "../lib/bookExport";
import { useToast } from "./Toasts";
import "./BookReader.css";

interface BookReaderProps {
  open: boolean;
  input: BookExportInput | null;
  onClose: () => void;
  onEditChapter: (id: string) => void;
  /** Rele o caderno depois de mudar tamanho ou fonte. */
  onChanged: () => void;
}

const MIN_SIZE = 14;
const MAX_SIZE = 30;

function positionKey(bookId: string, chapterId: string): string {
  return `dyarium.book.${bookId}.position.${chapterId}`;
}

function lastChapterKey(bookId: string): string {
  return `dyarium.book.${bookId}.chapter`;
}

function readNumber(key: string): number {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  } catch {
    return 0;
  }
}

function writeValue(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // sem armazenamento: a leitura continua, sem lembrar a posicao
  }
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

/**
 * Leitor do livro: capitulo inteiro em uma coluna rolavel, sem paginar.
 * O texto vem do markdown do capitulo (o mesmo que o editor grava); a fonte e
 * o tamanho sao as preferencias do livro e ficam salvas nele.
 */
export function BookReader({ open, input, onClose, onEditChapter, onChanged }: BookReaderProps) {
  const toast = useToast();
  const book = input?.book;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const jumpTarget = useRef<number | null>(null);

  const readable = useMemo(
    () =>
      (input?.chapters ?? []).filter(
        (chapter) =>
          chapter.entry.chapter_kind !== "part" &&
          (chapter.words > 0 || chapter.markdown.trim().length > 0),
      ),
    [input],
  );
  const entries = useMemo(() => readable.map((chapter) => chapter.entry), [readable]);
  const tocGroups = useMemo(
    () => (entries.length > 0 ? chapterGroups(entries) : []),
    [entries],
  );

  const [chapterId, setChapterId] = useState("");
  const [fontSize, setFontSize] = useState(18);
  const [fontId, setFontId] = useState<BookFontId>("newsreader");
  const [leading, setLeading] = useState(1.7);
  const [ratio, setRatio] = useState(0);
  const [marks, setMarks] = useState<Bookmark[]>([]);
  const [tocOpen, setTocOpen] = useState(false);
  const [marksOpen, setMarksOpen] = useState(false);
  const [fontOpen, setFontOpen] = useState(false);

  useEscape(open, onClose);

  useEffect(() => {
    if (!open || !input) return;
    const stored = (() => {
      try {
        return localStorage.getItem(lastChapterKey(input.book.id)) ?? "";
      } catch {
        return "";
      }
    })();
    const first = readable[0]?.entry.id ?? "";
    const chosen = readable.some((chapter) => chapter.entry.id === stored) ? stored : first;
    setChapterId(chosen);
    setFontSize(input.book.body_px && input.book.body_px > 0 ? input.book.body_px : 18);
    setFontId((input.book.body_font as BookFontId) || "newsreader");
    setLeading(input.book.body_leading && input.book.body_leading > 0 ? input.book.body_leading / 100 : 1.7);
    setMarks(readBookmarks(input.book.id));
    setTocOpen(false);
    setMarksOpen(false);
    setFontOpen(false);
    jumpTarget.current = null;
  }, [open, input, readable]);

  const chapter = useMemo(
    () => readable.find((item) => item.entry.id === chapterId) ?? readable[0] ?? null,
    [readable, chapterId],
  );
  const index = chapter ? readable.findIndex((item) => item.entry.id === chapter.entry.id) : -1;
  const number = chapter ? orderedChapters(entries).filter((entry) => entry.chapter_kind === "chapter").findIndex((entry) => entry.id === chapter.entry.id) + 1 : 0;
  const font = bookFont(fontId);
  const chapterMarks = chapter ? bookmarksForChapter(marks, chapter.entry.id) : [];

  const savePosition = (value = ratio) => {
    if (!book || !chapter) return;
    writeValue(positionKey(book.id, chapter.entry.id), String(value));
  };

  useEffect(() => {
    if (!open || !book || !chapter) return;
    const element = scrollRef.current;
    if (!element) return;
    const target = jumpTarget.current ?? readNumber(positionKey(book.id, chapter.entry.id));
    jumpTarget.current = null;
    const frame = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const node = scrollRef.current;
        if (!node) return;
        const max = Math.max(0, node.scrollHeight - node.clientHeight);
        node.scrollTop = target * max;
        setRatio(target);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, book, chapter]);

  const changeChapter = (id: string) => {
    if (!book || id === chapterId) {
      setTocOpen(false);
      return;
    }
    savePosition();
    setChapterId(id);
    writeValue(lastChapterKey(book.id), id);
    setTocOpen(false);
    setMarksOpen(false);
    setFontOpen(false);
  };

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const max = Math.max(0, element.scrollHeight - element.clientHeight);
    const next = max > 0 ? element.scrollTop / max : 0;
    setRatio(next);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => savePosition(next), 300);
  };

  const persistSettings = (size: number, id: BookFontId) => {
    if (!book) return;
    setFontSize(size);
    setFontId(id);
    void api
      .updateNotebook(book.id, { body_px: size, body_font: id })
      .then(() => onChanged())
      .catch(() => toast.notify("Não foi possível salvar a leitura.", "error"));
  };

  const addMark = () => {
    if (!book || !chapter) return;
    setMarks(
      addBookmark(book.id, {
        chapterId: chapter.entry.id,
        chapterTitle: chapter.entry.title || "Sem título",
        offset: ratio,
      }),
    );
    toast.notify("Marcador adicionado", "success");
  };

  const jumpTo = (mark: Bookmark) => {
    if (!readable.some((item) => item.entry.id === mark.chapterId)) return;
    jumpTarget.current = mark.offset;
    if (mark.chapterId === chapterId) {
      const node = scrollRef.current;
      if (node) {
        node.scrollTop = mark.offset * Math.max(0, node.scrollHeight - node.clientHeight);
        setRatio(mark.offset);
      }
    } else {
      savePosition();
      setChapterId(mark.chapterId);
      if (book) writeValue(lastChapterKey(book.id), mark.chapterId);
    }
    setMarksOpen(false);
  };

  const removeMark = (id: string) => {
    if (!book) return;
    setMarks(removeBookmark(book.id, id));
  };

  if (!open || !input || !book) return null;

  if (!chapter) {
    return (
      <div className="book-reader" role="dialog" aria-modal="true" aria-label="Leitura">
        <header className="br-bar">
          <button type="button" className="br-icon" onClick={onClose} aria-label="Fechar leitura">
            ←
          </button>
          <div className="br-head">
            <b>{book.name}</b>
            <span>Sem texto</span>
          </div>
        </header>
        <div className="br-empty">Este livro não tem capítulos com texto.</div>
      </div>
    );
  }

  return (
    <div className="book-reader" role="dialog" aria-modal="true" aria-label={`Ler ${book.name}`}>
      <header className="br-bar">
        <button type="button" className="br-icon" onClick={onClose} aria-label="Fechar leitura">
          ←
        </button>
        <div className="br-head">
          <b>{book.name}</b>
          <span>{chapter.entry.title || "Sem título"}</span>
        </div>
        <div className="br-actions">
          <button
            type="button"
            className="br-button"
            onClick={() => {
              setTocOpen((value) => !value);
              setMarksOpen(false);
              setFontOpen(false);
            }}
          >
            Sumário
          </button>
          <button type="button" className="br-button" onClick={addMark}>
            Marcar
          </button>
          <button
            type="button"
            className="br-button"
            onClick={() => {
              setMarksOpen((value) => !value);
              setTocOpen(false);
              setFontOpen(false);
            }}
            aria-expanded={marksOpen}
          >
            Marcadores{marks.length > 0 ? ` (${marks.length})` : ""}
          </button>
          <button
            type="button"
            className="br-button br-aa"
            onClick={() => {
              setFontOpen((value) => !value);
              setTocOpen(false);
              setMarksOpen(false);
            }}
            aria-label="Tamanho e fonte"
            aria-expanded={fontOpen}
          >
            Aa
          </button>
          <button
            type="button"
            className="br-button br-button--primary"
            onClick={() => {
              savePosition();
              onEditChapter(chapter.entry.id);
            }}
          >
            Editar
          </button>
          <button type="button" className="br-icon" onClick={onClose} aria-label="Fechar leitura">
            ×
          </button>
        </div>
      </header>

      <div className="br-scroll" ref={scrollRef} onScroll={handleScroll}>
        <article className="br-paper">
          <p className="br-overline">
            Capítulo {number} de {readable.length}
          </p>
          <h1 className="br-title">{chapter.entry.title || "Sem título"}</h1>
          <div
            className="br-text"
            style={{ fontFamily: font.css, fontSize: `${fontSize}px`, lineHeight: leading }}
            // markdownToHtml escapa o texto antes de montar as tags.
            dangerouslySetInnerHTML={{
              __html: markdownToHtml(bodyMarkdown(chapter.markdown, chapter.entry.title)),
            }}
          />
          <div className="br-turn">
            <button
              type="button"
              className="br-button"
              onClick={() => index > 0 && changeChapter(readable[index - 1].entry.id)}
              disabled={index <= 0}
            >
              ← Anterior
            </button>
            <span className="br-pos">
              {chapter.entry.title} · {Math.round(ratio * 100)}%
            </span>
            <button
              type="button"
              className="br-button"
              onClick={() => index < readable.length - 1 && changeChapter(readable[index + 1].entry.id)}
              disabled={index >= readable.length - 1}
            >
              Próximo →
            </button>
          </div>
        </article>
      </div>

      {tocOpen || marksOpen || fontOpen ? (
        <button
          type="button"
          className="br-scrim"
          onClick={() => {
            setTocOpen(false);
            setMarksOpen(false);
            setFontOpen(false);
          }}
          aria-label="Fechar painel"
        />
      ) : null}

      {tocOpen ? (
        <aside className="br-panel br-panel--left" aria-label="Sumário">
          <div className="br-panel-head">
            <b>Sumário</b>
            <button type="button" className="br-icon" onClick={() => setTocOpen(false)} aria-label="Fechar sumário">
              ×
            </button>
          </div>
          {tocGroups.map((group, groupIndex) => (
            <div key={group.part?.id ?? `group-${groupIndex}`} className="br-group">
              <p className="br-part">{group.part?.title ?? "Capítulos"}</p>
              {group.items.map((item) => {
                const marked = bookmarksForChapter(marks, item.id).length > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={item.id === chapter.entry.id ? "br-toc-item is-on" : "br-toc-item"}
                    onClick={() => changeChapter(item.id)}
                  >
                    <span>{item.title || "Sem título"}</span>
                    {marked ? <i className="br-toc-mark" aria-label="Tem marcador" /> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </aside>
      ) : null}

      {marksOpen ? (
        <aside className="br-panel br-panel--right" aria-label="Marcadores">
          <div className="br-panel-head">
            <b>Marcadores</b>
            <button type="button" className="br-icon" onClick={() => setMarksOpen(false)} aria-label="Fechar marcadores">
              ×
            </button>
          </div>
          {marks.length === 0 ? (
            <p className="br-empty">Nenhum marcador</p>
          ) : (
            <ul className="br-marks">
              {marks.map((mark) => (
                <li key={mark.id}>
                  <button type="button" className="br-mark" onClick={() => jumpTo(mark)}>
                    <b>{mark.chapterTitle}</b>
                    <span>{Math.round(mark.offset * 100)}%</span>
                  </button>
                  <button
                    type="button"
                    className="br-icon"
                    onClick={() => removeMark(mark.id)}
                    aria-label={`Remover marcador de ${mark.chapterTitle}`}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      ) : null}

      {fontOpen ? (
        <div className="br-panel br-font" aria-label="Tamanho e fonte">
          <div className="br-size">
            <button
              type="button"
              className="br-button"
              onClick={() => persistSettings(Math.max(MIN_SIZE, fontSize - 1), fontId)}
              aria-label="Diminuir letra"
            >
              A−
            </button>
            <span>{fontSize}</span>
            <button
              type="button"
              className="br-button"
              onClick={() => persistSettings(Math.min(MAX_SIZE, fontSize + 1), fontId)}
              aria-label="Aumentar letra"
            >
              A+
            </button>
          </div>
          <label className="br-font-label">
            <span>Fonte</span>
            <select
              value={fontId}
              onChange={(event) => persistSettings(fontSize, event.target.value as BookFontId)}
            >
              {BOOK_FONT_ORDER.map((id) => (
                <option key={id} value={id}>
                  {BOOK_FONTS[id].label}
                </option>
              ))}
            </select>
          </label>
          <p className="br-font-preview" style={{ fontFamily: font.css }}>
            {font.label}
          </p>
        </div>
      ) : null}

      {chapterMarks.length > 0 ? (
        <div className="br-ribbon" aria-label={`${chapterMarks.length} marcador(es) neste capítulo`}>
          <span />
        </div>
      ) : null}
    </div>
  );
}
