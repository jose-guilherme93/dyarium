import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import type { PartialBlock } from "@blocknote/core";
import { pt } from "@blocknote/core/locales";
import {
  SuggestionMenuController,
  getDefaultReactSlashMenuItems,
  useCreateBlockNote,
  type DefaultReactSuggestionItem,
} from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import "@blocknote/mantine/style.css";
import { api, uploadAttachment, uploadFile } from "../api";
import { CloseIcon } from "../components/icons";
import { useEscape } from "../lib/useEscape";
import { normalizeSearch } from "../lib/search";
import { Sheet, useNarrowScreen } from "../ui/Sheet";
import { useResolvedTheme } from "../ui/theme";
import { removeAudioBlocks } from "./audioBlocks";
import { blocksToNoteMarkdown } from "./blocknoteMarkdown";
import { createEditorSchema, MediaContext } from "./editorSchema";
import { pageGapExtension, pageGapKey } from "./paginationGaps";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { PageBreak } from "../lib/pagination";
import type { Audio, Entry, Segment } from "../types";

interface NotesEditorProps {
  entryId: string;
  initialContent?: PartialBlock[];
  audios?: Map<string, Audio>;
  /**
   * Mudanca no corpo. Entrega o **markdown** (o formato canonico dos dois
   * lados), não os blocos: quem salva não precisa conhecer o BlockNote.
   */
  onChange?: (markdown: string) => void;
  onMediaAdded?: () => void;
  onOpenEntry?: (id: string) => void;
  /** Apaga o audio (corpo + servidor); o menu do player chama isto. */
  onDeleteAudio?: (attachmentId: string) => void;
  /** Pede a transcricao do audio; o item do menu do card chama isto. */
  onTranscribeAudio?: () => void;
  /** Transcricao da nota em andamento: o card mostra o trabalho. */
  transcribing?: boolean;
  /** Trechos chegando em streaming (`transcript.partial`). */
  liveSegments?: Segment[];
  /** Padrao de cor das imagens: o livro usa preto e branco. */
  imageDefault?: "bw" | "color";
  /** O livro esconde as alcas de bloco; a barra flutuante de selecao fica. */
  hideSideMenu?: boolean;
}

/** Acoes da barra do modo escritor, aplicadas ao bloco ou a selecao atual. */
export type EditorFormat =
  | "undo"
  | "redo"
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "body"
  | "section"
  | "subtitle"
  | "quote"
  | "bullet"
  | "numbered"
  | "align-left"
  | "align-center"
  | "align-right"
  | "align-justify"
  | "scene";

// NotesEditorHandle lets the note header trigger the media/link inserters that
// live inside the editor (which owns the file inputs and the picker).
export interface NotesEditorHandle {
  addImage: () => void;
  addAudio: () => void;
  openLink: () => void;
  format: (action: EditorFormat) => void;
  /** Troca as quebras de pagina por widgets de folha no documento. */
  setPageBreaks: (breaks: PageBreak[], textHeight: number) => void;
  /**
   * Remove o bloco de audio do documento e devolve o markdown resultante.
   * `undefined` quando nao havia bloco (audio so na pilha ou modo cru).
   */
  removeAudio: (attachmentId: string) => string | undefined;
}

const schema = createEditorSchema();

// NotesEditor is the written body of a note (markdown): text, images and audio,
// plus the /link command. Audio and image are media blocks with the same markers
// the app reads and writes.
export const NotesEditor = forwardRef<NotesEditorHandle, NotesEditorProps>(function NotesEditor(
  {
    entryId,
    initialContent,
    audios = new Map(),
    onChange,
    onMediaAdded,
    onOpenEntry,
    onDeleteAudio,
    onTranscribeAudio,
    transcribing = false,
    liveSegments,
    imageDefault = "color",
    hideSideMenu = false,
  },
  ref,
) {
  const editor = useCreateBlockNote({
    schema,
    initialContent,
    dictionary: pt,
    extensions: [pageGapExtension],
  });
  const audioInput = useRef<HTMLInputElement | null>(null);
  const imageInput = useRef<HTMLInputElement | null>(null);
  const [picker, setPicker] = useState(false);
  const [pickerEntries, setPickerEntries] = useState<Entry[]>([]);
  const [term, setTerm] = useState("");
  // No telefone o seletor de nota sobe como folha.
  const narrow = useNarrowScreen();
  // O editor segue o tema aplicado (escolha do usuario ou sistema), nao o
  // `prefers-color-scheme` cru.
  const resolvedTheme = useResolvedTheme();

  useEffect(() => {
    if (!picker) {
      return;
    }
    let active = true;
    api
      .listAllEntries({ exclude_books: true })
      .then((result) => {
        if (active) {
          setPickerEntries(result.entries ?? []);
        }
      })
      .catch(() => {
        if (active) {
          setPickerEntries([]);
        }
      });
    return () => {
      active = false;
    };
  }, [picker]);

  /** Markdown do documento atual, como o app e o servidor falam. */
  const markdownOf = () => blocksToNoteMarkdown(editor, editor.document as never[]);
  const emit = () => onChange?.(markdownOf());

  /** Tira o bloco de audio do documento; o anexo e apagado por quem chama. */
  const removeAudio = (attachmentId: string) => {
    if (!removeAudioBlocks(editor, attachmentId)) {
      return undefined;
    }
    const markdown = markdownOf();
    onChange?.(markdown);
    return markdown;
  };

  /**
   * Aplica a acao da barra do livro no bloco do cursor. Sem selecao, negrito e
   * italico nao tem onde agir e a acao e ignorada em vez de criar texto solto.
   */
  const format = (action: EditorFormat) => {
    try {
      if (action === "undo") {
        editor.undo();
        return;
      }
      if (action === "redo") {
        editor.redo();
        return;
      }
      if (action === "bold") {
        editor.toggleStyles({ bold: true });
        return;
      }
      if (action === "italic") {
        editor.toggleStyles({ italic: true });
        return;
      }
      if (action === "underline") {
        editor.toggleStyles({ underline: true });
        return;
      }
      if (action === "strike") {
        editor.toggleStyles({ strike: true });
        return;
      }
      const block = editor.getTextCursorPosition().block;
      if (action === "scene") {
        const inserted = editor.insertBlocks(
          [{ type: "paragraph", props: { textAlignment: "center" }, content: "* * *" } as never],
          block,
          "after",
        );
        if (inserted[0]) editor.setTextCursorPosition(inserted[0], "end");
        emit();
        return;
      }
      if (action === "section") {
        editor.updateBlock(block, { type: "heading", props: { level: 2 } });
      } else if (action === "subtitle") {
        editor.updateBlock(block, { type: "heading", props: { level: 3 } });
      } else if (action === "quote") {
        editor.updateBlock(block, { type: "quote" });
      } else if (action === "bullet") {
        editor.updateBlock(block, { type: "bulletListItem" });
      } else if (action === "numbered") {
        editor.updateBlock(block, { type: "numberedListItem" });
      } else if (action.startsWith("align-")) {
        const textAlignment = action.replace("align-", "") as "left" | "center" | "right" | "justify";
        editor.updateBlock(block, {
          props: { ...block.props, textAlignment },
        } as never);
      } else {
        editor.updateBlock(block, { type: "paragraph" });
      }
      emit();
    } catch {
      // O cursor esta num bloco sem texto (imagem/audio): nao ha estilo a aplicar.
    }
  };

  const setPageBreaks = (breaks: PageBreak[], textHeight: number) => {
    const view = editor.prosemirrorView;
    if (!view) return;
    const rect = view.dom.getBoundingClientRect();
    const seen = new Set<number>();
    const widgets: Decoration[] = [];
    for (const mark of breaks) {
      const coords = view.posAtCoords({ left: rect.left + 2, top: mark.top + 4 });
      if (!coords || seen.has(coords.pos)) continue;
      seen.add(coords.pos);
      const offset = Math.max(0, Math.min(textHeight, mark.pageStart + textHeight - mark.top));
      const node = document.createElement("span");
      node.className = "chapter-page-gap";
      node.dataset.page = String(mark.page);
      node.style.marginTop = `${offset}px`;
      node.setAttribute("contenteditable", "false");
      node.setAttribute("aria-hidden", "true");
      widgets.push(
        Decoration.widget(coords.pos, node, {
          key: `page-gap-${mark.page}`,
          side: 1,
        }),
      );
    }
    view.dispatch(
      view.state.tr
        .setMeta(pageGapKey, DecorationSet.create(view.state.doc, widgets))
        .setMeta("addToHistory", false),
    );
  };

  useImperativeHandle(ref, () => ({
    addImage: () => imageInput.current?.click(),
    addAudio: () => audioInput.current?.click(),
    openLink: () => setPicker(true),
    removeAudio,
    format,
    setPageBreaks,
  }));

  const addMedia = () => {
    try {
      return editor.getTextCursorPosition()?.block ?? editor.document[editor.document.length - 1];
    } catch {
      return editor.document[editor.document.length - 1];
    }
  };

  /** Insere midia no corpo, logo depois do bloco em que o cursor esta. */
  const insertBlockAfterCursor = (
    block: Record<string, unknown>,
    options?: { commit?: boolean },
  ) => {
    const target = addMedia();
    type InsertedBlock = Parameters<typeof editor.insertBlocks>[0][number];
    const inserted = editor.insertBlocks([block as unknown as InsertedBlock], target, "after");
    if (options?.commit !== false) {
      emit();
      onMediaAdded?.();
    }
    return inserted[0];
  };

  /** Dimensoes naturais da foto, para o esqueleto ja nascer com o tamanho certo. */
  const readImageDimensions = (file: File) =>
    new Promise<{ width: number; height: number } | null>((resolve) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        const size =
          image.naturalWidth > 0 && image.naturalHeight > 0
            ? { width: image.naturalWidth, height: image.naturalHeight }
            : null;
        URL.revokeObjectURL(url);
        resolve(size);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      image.src = url;
    });

  /** Duracao do arquivo local, em milissegundos (0 quando nao da para ler). */
  const readDuration = (file: File) =>
    new Promise<number>((resolve) => {
      const url = URL.createObjectURL(file);
      const audio = new Audio();
      const done = (value: number) => {
        URL.revokeObjectURL(url);
        resolve(Number.isFinite(value) && value > 0 ? Math.round(value * 1000) : 0);
      };
      audio.preload = "metadata";
      audio.onloadedmetadata = () => done(audio.duration);
      audio.onerror = () => done(0);
      audio.src = url;
    });

  /** Segundos no mesmo formato que o app grava no marcador (`{d=12.5}`). */
  const markedSeconds = (milliseconds: number) => {
    if (milliseconds <= 0) return "";
    return (milliseconds / 1000).toFixed(3).replace(/\.?0+$/, "");
  };

  const insertAudio = (id: string, milliseconds: number) => {
    insertBlockAfterCursor({
      type: "audio",
      props: { attachmentId: id, duration: markedSeconds(milliseconds) },
    });
  };

  const onAudioFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    try {
      // O audio sobe como anexo e entra no corpo no ponto do cursor: o mesmo
      // marcador que o app le, na mesma posicao em que ele vai mostrar.
      const [uploaded, duration] = await Promise.all([
        uploadFile(file, undefined, entryId),
        readDuration(file),
      ]);
      insertAudio(uploaded.attachment_id, duration);
    } catch {
      // The pending block already communicates failure; keep the editor calm.
    }
  };

  const onImageFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    // A foto entra no documento ainda sem anexo, com a miniatura local borrada
    // e um giro no centro. O upload/recompressao continua atras; so quando ele
    // termina o bloco ganha o `attachment:<id>` e passa a valer no markdown.
    const preview = URL.createObjectURL(file);
    const block = insertBlockAfterCursor(
      {
        type: "image",
        props: {
          attachmentId: "",
          caption: "",
          width: "",
          color: "",
          preview,
          pending: true,
          error: false,
          aspect: "",
        },
      },
      { commit: false },
    );
    if (!block) {
      URL.revokeObjectURL(preview);
      return;
    }

    /** Atualiza so as props pedidas, sem reverter o que outra etapa ja mudou. */
    const patchBlock = (props: Record<string, unknown>) => {
      const current = editor.getBlock(block.id);
      if (!current) return;
      editor.updateBlock(current, {
        props: { ...current.props, ...props } as typeof current.props,
      });
    };

    // Medir a foto e barato e paralelo ao upload; o esqueleto comeca em 4/3 e
    // logo assume a proporcao real, sem esperar a imagem do servidor.
    void readImageDimensions(file).then((size) => {
      if (!size) return;
      patchBlock({ aspect: `${size.width}/${size.height}` });
    });

    try {
      const attachment = await uploadAttachment(entryId, file);
      patchBlock({
        attachmentId: attachment.id,
        preview: "",
        pending: false,
        error: false,
      });
      URL.revokeObjectURL(preview);
      emit();
      onMediaAdded?.();
    } catch {
      // O bloco fica no lugar com a mensagem e o botao de remover: a foto nao
      // some em silencio, como acontecia quando o upload falhava.
      patchBlock({ preview: "", pending: false, error: true });
      URL.revokeObjectURL(preview);
    }
  };

  const insertMention = (entry: Entry) => {
    const label = entry.title || entry.original_filename || "Nota";
    type Content = Parameters<typeof editor.insertInlineContent>[0];
    try {
      editor.insertInlineContent([
        { type: "noteMention", props: { entryId: entry.id, title: label } },
        " ",
      ] as unknown as Content);
      emit();
    } catch {
      // Ignore; the mention simply is not inserted.
    }
    if (entryId) {
      void api.createLink(entryId, { to_entry_id: entry.id, label }).catch(() => {});
    }
    setPicker(false);
    setTerm("");
  };

  const getItems = async (query: string): Promise<DefaultReactSuggestionItem[]> => {
    // Drop the built-in media items ("Midia"): we replace image/audio with our
    // upload-based blocks.
    const items = getDefaultReactSlashMenuItems(editor).filter((item) => item.group !== "Mídia");
    const extra: DefaultReactSuggestionItem[] = [
      {
        title: "Áudio",
        subtext: "Enviar um áudio aqui",
        aliases: ["audio", "gravar", "voz", "enviar"],
        group: "Midia",
        onItemClick: () => audioInput.current?.click(),
      },
      {
        title: "Foto",
        subtext: "Enviar uma imagem para o documento",
        aliases: ["foto", "imagem", "image", "print"],
        group: "Midia",
        onItemClick: () => imageInput.current?.click(),
      },
      {
        title: "Link para nota",
        subtext: "Referenciar outra nota do diario",
        aliases: ["link", "nota", "referencia", "menção"],
        group: "Midia",
        onItemClick: () => setPicker(true),
      },
    ];
    const all = [...items, ...extra];
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return all;
    }
    return all.filter(
      (item) =>
        item.title.toLowerCase().includes(needle) ||
        (item.aliases ?? []).some((alias) => alias.toLowerCase().includes(needle)),
    );
  };

  // Na folha, Escape e o veu ficam com o Sheet.
  useEscape(picker && !narrow, () => {
    setPicker(false);
    setTerm("");
  });

  const filtered = pickerEntries.filter((entry) =>
    normalizeSearch(
      `${entry.title} ${entry.original_filename ?? ""} ${entry.preview ?? ""}`,
    ).includes(normalizeSearch(term.trim())),
  );

  const pickerBody = (
        <div className="note-picker-card">
          <div className="note-picker-head">
            <div>
              <h3>Link para nota</h3>
              <p className="muted">A nota escolhida entra como menção, com um link entre as duas.</p>
            </div>
            <button
              type="button"
              className="icon-button"
              onClick={() => setPicker(false)}
              aria-label="Fechar"
              title="Fechar"
            >
              <CloseIcon size={15} />
            </button>
          </div>
          <input
            autoFocus
            type="search"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setPicker(false);
              if (event.key === "Enter" && filtered[0]) insertMention(filtered[0]);
            }}
            placeholder="Buscar pelo título ou pelo texto"
            aria-label="Buscar nota para vincular"
          />
          <ul className="note-picker-list">
            {filtered.length === 0 ? (
              <li className="muted note-picker-empty">Nenhuma nota encontrada.</li>
            ) : (
              filtered.map((entry) => (
                <li key={entry.id}>
                  <button type="button" onClick={() => insertMention(entry)}>
                    <span className="note-picker-title">
                      {entry.title || entry.original_filename || "Nota"}
                    </span>
                    <span className="note-picker-meta">
                      {new Date(entry.recorded_at ?? entry.created_at).toLocaleDateString("pt-BR")}
                      {entry.preview ? ` · ${entry.preview}` : ""}
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>

  );

  return (
    <MediaContext.Provider
      value={{
        audios,
        entryId,
        onOpenEntry: onOpenEntry ?? (() => {}),
        onDeleteAudio: onDeleteAudio ?? (() => {}),
        onTranscribeAudio: onTranscribeAudio ?? (() => {}),
        transcribing,
        liveSegments,
        imageDefault,
      }}
    >
      <BlockNoteView
        editor={editor}
        theme={resolvedTheme === "light" ? "light" : "dark"}
        slashMenu={false}
        sideMenu={!hideSideMenu}
        onChange={() => emit()}
      >
        <SuggestionMenuController triggerCharacter="/" getItems={getItems} />
      </BlockNoteView>

      <input ref={audioInput} type="file" accept="audio/*" hidden onChange={(event) => void onAudioFile(event)} />
      <input ref={imageInput} type="file" accept="image/*" hidden onChange={(event) => void onImageFile(event)} />

      {narrow ? (
        <Sheet
          open={picker}
          label="Link para nota"
          onClose={() => setPicker(false)}
          className="note-picker-sheet"
        >
          <div className="note-picker">{pickerBody}</div>
        </Sheet>
      ) : picker ? (
        <div className="note-picker" role="dialog" aria-modal="true" aria-label="Link para nota">
          <div className="note-picker-backdrop" onClick={() => setPicker(false)} />
          {pickerBody}
        </div>
      ) : null}
    </MediaContext.Provider>
  );
});

export default NotesEditor;
