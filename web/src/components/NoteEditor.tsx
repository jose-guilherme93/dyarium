import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { PartialBlock } from "@blocknote/core";
import { api, isConflict, isLocalMode } from "../api";
import { AudioTrack } from "./AudioTrack";
import { NotesEditor, type NotesEditorHandle } from "../editor/NotesEditor";
import { markdownToPlain, noteBlocksToMarkdown, normalizeLegacyAttachmentImages, audioAttachmentIds } from "../editor/blocknoteMarkdown";
import { markdownToNoteBlocks } from "../editor/markdownBlocks";
import { createAutosave, type Autosave } from "../lib/autosave";
import { confirmAction } from "../lib/confirm";
import { modelShortLabel } from "../lib/browserModels";
import { formatBytes, formatDateTime, formatDuration } from "../lib/format";
import { clientId } from "../lib/id";
import {
  deviceTranscribeState,
  deviceTranscriptionAvailable,
  subscribeDeviceTranscribe,
  transcribeEntryOnDevice,
  transcribeFallback,
  type DeviceTranscribeState,
} from "../local/deviceTranscribe";
import { subscribeVaultSync, vaultSyncState } from "../local/folderSync";
import { driveSessionState } from "../local/driveSession";
import { notesMayBeLost } from "../lib/storageDurability";
import { patchNoteViewState, readNoteViewState } from "../lib/noteViewState";
import {
  clearBodyDraft,
  clearTitleDraft,
  readBodyDraft,
  readTitleDraft,
  saveBodyDraft,
  saveTitleDraft,
} from "../lib/noteDraft";
import { useEscape } from "../lib/useEscape";
import type { Analysis, Attachment, Audio, AuthorRole, EntityKind, Entry, Note, Notebook, Revision, Segment } from "../types";
import { Spinner, isBusy, statusLabel } from "./Status";
import { TagEditor } from "./TagEditor";
import { ListSkeleton } from "./Skeleton";
import { AnalysisStatus } from "./AnalysisStatus";
import { InsightsBody } from "./InsightsBody";
import {
  getLiveAnalysis,
  subscribeLiveAnalysis,
  type LiveAnalysis,
} from "../lib/liveAnalysis";
import {
  beginWorkerEntry,
  cancelWorkerEntry,
  getWorkerState,
  replaceWorkerEntry,
  subscribeWorker,
} from "../lib/browserWorker";
import { useToast } from "./Toasts";
import { Sheet, useNarrowScreen } from "../ui/Sheet";
import { CloseButton } from "../ui/navButtons";
import {
  ArchiveIcon,
  CheckIcon,
  ChevronIcon,
  CodeIcon,
  ImageIcon,
  LinkIcon,
  MicIcon,
  MoreIcon,
  SparkIcon,
  TrashIcon,
} from "./icons";

interface NoteEditorProps {
  entryId: string;
  refreshKey: number;
  failureReason?: string;
  progress?: { stage: string; done: number; total: number };
  /** Trechos chegando em streaming da transcricao (via `transcript.partial`). */
  liveSegments?: Segment[];
  onChanged: () => void;
  onDeleted: () => void;
  onOpenEntity: (kind: EntityKind, name: string, edit?: "kind") => void;
  onOpenEntry: (id: string) => void;
  /** Leva ao mapa com a nota no foco; ausente, o atalho "mapa" nao aparece. */
  onOpenMap?: () => void;
  notebooks: Notebook[];
  /** Contador da barra do app: cada mudanca abre a ficha da nota. */
  asideSignal?: number;
}

const FONTS = [
  { id: "default", label: "Padrão", preview: "inherit" },
  { id: "serif", label: "Serifada", preview: '"Newsreader", Georgia, serif' },
  { id: "mono", label: "Monoespaçada", preview: "var(--font-mono)" },
];

/** Tira do markdown o marcador do audio apagado (pilha ou modo cru). */
function withoutAudioMarker(markdown: string, attachmentId: string): string {
  const marker = `!audio[attachment:${attachmentId}]`;
  if (!markdown.includes(marker)) {
    return markdown;
  }
  return markdown
    .split("\n")
    .filter((line) => !line.includes(marker))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}

/** Revisao guardada no formato antigo (JSON de blocos), e não markdown. */
function isLegacyBlockJson(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith("[") && trimmed.endsWith("]");
}

// blocksToMarkdownText is the body as plain text, for counting and diffing. The
// blocks come from the markdown, so the round-trip goes through the same
// conversion the editor shows (and never through BlockNote JSON).
function blocksToMarkdownText(value: unknown): string {
  if (!Array.isArray(value)) {
    return "";
  }
  return markdownToPlain(noteBlocksToMarkdown(value as Record<string, unknown>[]));
}


// diffWords is a simple multiset diff: which words were added and removed
// between two versions of the body.
function diffWords(oldText: string, newText: string): { added: string[]; removed: string[] } {
  const wordsOf = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);
  const oldWords = wordsOf(oldText);
  const newWords = wordsOf(newText);
  const count = (arr: string[]) => {
    const map = new Map<string, number>();
    for (const word of arr) {
      map.set(word, (map.get(word) ?? 0) + 1);
    }
    return map;
  };
  const oldCount = count(oldWords);
  const newCount = count(newWords);

  const added: string[] = [];
  const usedInNew = new Map<string, number>();
  for (const word of newWords) {
    const used = usedInNew.get(word) ?? 0;
    if (used < (oldCount.get(word) ?? 0)) {
      usedInNew.set(word, used + 1);
    } else {
      added.push(word);
    }
  }

  const removed: string[] = [];
  const usedInOld = new Map<string, number>();
  for (const word of oldWords) {
    const used = usedInOld.get(word) ?? 0;
    if (used < (newCount.get(word) ?? 0)) {
      usedInOld.set(word, used + 1);
    } else {
      removed.push(word);
    }
  }
  return { added: clean(added), removed: clean(removed) };
}

// clean keeps only meaningful tokens (letters/digits) and removes duplicates so
// the history reads like a simple diff.
function clean(words: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const word of words) {
    const token = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    if (!token || seen.has(token)) {
      continue;
    }
    seen.add(token);
    out.push(token);
  }
  return out;
}

interface HistoryDay {
  day: string;
  added: string[];
  removed: string[];
}

function dayOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso.slice(0, 10);
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDay(day: string): string {
  const [year, month, dayNumber] = day.split("-");
  if (!year || !month || !dayNumber) {
    return day;
  }
  return `${dayNumber}/${month}/${year}`;
}

/** Hora local da ultima gravacao, no formato "HH:MM". */
/** Estado do backup no Drive, sem prometer mais do que o cofre ja fez. */
function backupLabel(): string {
  const estado = vaultSyncState();
  if (estado.dirty) return "pendente";
  return estado.last ? formatDateTime(estado.last.at) : "—";
}

function sentimentLabel(label?: string): string {
  switch (label) {
    case "positivo":
      return "Positivo";
    case "negativo":
      return "Negativo";
    case "neutro":
      return "Neutro";
    default:
      return "Sem rótulo";
  }
}

function sentimentTone(label?: string): "pos" | "neg" | "neutral" {
  if (label === "positivo") return "pos";
  if (label === "negativo") return "neg";
  return "neutral";
}

// buildHistory groups the note's revisions by day and returns one simple diff
// per day, so the history is not flooded with every autosave.
function buildHistory(revisions: Revision[], current: unknown): HistoryDay[] {
  if (revisions.length === 0) {
    return [];
  }
  // Instantaneos do corpo em markdown, do mais antigo para o mais novo: o estado
  // antes de cada gravacao e, por último, o estado atual.
  const states: Array<{ at: string; markdown: string }> = [];
  for (let i = revisions.length - 1; i >= 0; i--) {
    // Revisao em JSON do BlockNote (notas anteriores a conversao): não da para
    // comparar palavras com markdown, e poluir o histórico com `type: paragraph`
    // ajuda ninguem.
    if (isLegacyBlockJson(revisions[i].content_markdown)) {
      continue;
    }
    states.push({ at: revisions[i].created_at, markdown: markdownToPlain(revisions[i].content_markdown) });
  }
  states.push({ at: new Date().toISOString(), markdown: blocksToMarkdownText(current) });

  const ranges = new Map<string, { oldest: number; newest: number }>();
  states.forEach((state, index) => {
    const day = dayOf(state.at);
    const range = ranges.get(day);
    if (!range) {
      ranges.set(day, { oldest: index, newest: index });
    } else {
      range.newest = index;
    }
  });

  return [...ranges.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([day, range]) => {
      const { added, removed } = diffWords(states[range.oldest].markdown, states[range.newest].markdown);
      return { day, added, removed };
    });
}

/**
 * Corpo da nota como blocos do editor. O markdown e o formato canonico; o
 * `document` em JSON so aparece em nota ainda não convertida.
 */
function noteBodyToBlocks(note: Note): PartialBlock[] | undefined {
  const markdown = note.content_markdown;
  if (typeof markdown === "string" && markdown.trim() !== "") {
    const blocks = markdownToNoteBlocks(markdown);
    return blocks.length > 0 ? blocks : undefined;
  }
  const legacy = note.document as PartialBlock[] | undefined;
  return Array.isArray(legacy) && legacy.length > 0 ? legacy : undefined;
}

// NoteEditor is one note: a single document (text, audio, images interleaved)
// with an on-demand right-hand panel for properties and AI insights.
export function NoteEditor({
  entryId,
  refreshKey,
  failureReason,
  progress,
  liveSegments,
  onChanged,
  onDeleted,
  onOpenEntity,
  onOpenEntry,
  onOpenMap,
  notebooks,
  asideSignal = 0,
}: NoteEditorProps) {
  const { notify } = useToast();
  const vaultSync = useSyncExternalStore(subscribeVaultSync, vaultSyncState);
  const driveConnected = driveSessionState() === "connected" && vaultSync.target === "drive";
  /** Webview sem Drive: o texto vive so nesta aba e o reload pode apaga-lo. */
  const riscoDePerda = notesMayBeLost(driveConnected);
  const avisouRiscoRef = useRef(false);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [allNotesMine, setAllNotesMine] = useState(true);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [images, setImages] = useState<Attachment[]>([]);
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [revisionsLoading, setRevisionsLoading] = useState(false);
  const [revisionsMore, setRevisionsMore] = useState(false);
  const [noteId, setNoteId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [initialBody, setInitialBody] = useState<PartialBlock[] | undefined>(undefined);
  const [bodyLoaded, setBodyLoaded] = useState(false);
  const [busy, setBusy] = useState<"analyze" | "retranscribe" | null>(null);
  /** Estado da transcricao no aparelho desta nota, inclusive a que veio da gravacao. */
  const [deviceState, setDeviceState] = useState<DeviceTranscribeState>(() =>
    deviceTranscribeState(entryId),
  );
  // No telefone o menu de opcoes da nota sobe como folha inferior.
  const narrow = useNarrowScreen();
  const [error, setError] = useState("");
  // No telefone a ficha nao abre sozinha: ela e folha e cobre a nota.
  const [asideOpen, setAsideOpen] = useState(
    () => !narrow && readNoteViewState(entryId).asideOpen,
  );
  const asideSignalSeen = useRef(asideSignal);
  useEffect(() => {
    if (asideSignal === asideSignalSeen.current) return;
    asideSignalSeen.current = asideSignal;
    if (asideSignal > 0) setAsideOpen(true);
  }, [asideSignal]);
  // Dentro do painel: analise completa, detalhes e historico longo. Sao
  // dobras locais; nao mexem no estado salvo da nota.
  const [fullAnalysisOpen, setFullAnalysisOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [historyAll, setHistoryAll] = useState(false);
  const [organizePicker, setOrganizePicker] = useState<"notebook" | "author" | null>(null);
  // Modelo de analise escolhido na propria nota: trocar de modelo nao deve
  // exigir sair para as Configuracoes no meio da leitura.
  const [modelSheetOpen, setModelSheetOpen] = useState(false);
  const [modelOptions, setModelOptions] = useState<string[]>([]);
  const [modelChoice, setModelChoice] = useState("");
  // Mantem a coluna montada durante a animacao de saida; sem isso ela some
  // de uma vez e a transicao nunca aparece.
  const [asideMounted, setAsideMounted] = useState(asideOpen);
  // O worker local precisa baixar (ou carregar) os modelos antes de processar.
  // Enquanto isso, Analisar fica indisponivel para a nota nao escapar para o
  // servidor quando o usuario pediu processamento neste PC.
  const [workerState, setWorkerState] = useState(getWorkerState());
  const [live, setLive] = useState<LiveAnalysis | null>(() => getLiveAnalysis(entryId));
  const workerPreparing = workerState?.phase === "preparing";
  useEffect(() => {
    setLive(getLiveAnalysis(entryId));
    return subscribeLiveAnalysis((changedEntryId, state) => {
      if (changedEntryId === entryId) setLive(state);
    });
  }, [entryId]);
  const [optionsOpen, setOptionsOpen] = useState(false);
  useEffect(() => {
    if (asideOpen) {
      setAsideMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setAsideMounted(false), 150);
    return () => window.clearTimeout(timer);
  }, [asideOpen]);

  useEffect(() => subscribeWorker(setWorkerState), []);
  const [expandedAudios, setExpandedAudios] = useState<string[]>(() => readNoteViewState(entryId).expandedAudios);
  const viewStateRef = useRef(readNoteViewState(entryId));
  const docRef = useRef<HTMLDivElement | null>(null);
  const scrollRestoredRef = useRef(false);
  const bodyDirtyRef = useRef(false);
  const titleDirtyRef = useRef(false);
  const [fullWidth, setFullWidth] = useState<boolean>(() => {
    try {
      return localStorage.getItem("dyarium.noteWidth") === "full";
    } catch {
      return false;
    }
  });
  const [font, setFont] = useState<string>(() => {
    try {
      return localStorage.getItem("dyarium.noteFont") ?? "default";
    } catch {
      return "default";
    }
  });
  const noteIdRef = useRef<string | null>(null);
  const noteTitleRef = useRef("");
  // Versoes lidas do servidor (ver docs/api.md): a gravacao so passa se a
  // versao do campo continuar igual.
  const bodyVersionRef = useRef("");
  const titleVersionRef = useRef("");
  // Markdown cru: fonte da verdade e a segunda visualizacao da nota.
  const [rawMarkdown, setRawMarkdown] = useState("");
  const titleStateRef = useRef(title);
  titleStateRef.current = title;
  const entryStateRef = useRef(entry);
  entryStateRef.current = entry;
  const imagesStateRef = useRef(images);
  imagesStateRef.current = images;
  const rawMarkdownStateRef = useRef(rawMarkdown);
  rawMarkdownStateRef.current = rawMarkdown;
  const [rawOpen, setRawOpen] = useState(() => readNoteViewState(entryId).rawOpen);
  const [revisionsCursor, setRevisionsCursor] = useState<string | undefined>(undefined);
  const lastQueuedRef = useRef<string>("");
  // Markdown que o editor realmente recebeu ao montar. E o que a gravacao usa
  // como base: se o cache mostrou um texto e a rede trouxe outro, o editor
  // remonta para o texto novo antes de qualquer digitacao.
  const mountedMarkdownRef = useRef<string | null>(null);
  // Id do rascunho criado neste navegador. Reenviar depois de uma resposta
  // perdida devolve a mesma nota em vez de criar uma segunda.
  const pendingNoteIdRef = useRef<string | null>(null);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [bodyError, setBodyError] = useState("");
  const saveBodyRef = useRef<(document: unknown) => Promise<void>>(async () => {});
  const saveTitleRef = useRef<() => Promise<void>>(async () => {});
  const autosaveRef = useRef<Autosave | null>(null);
  const titleSaveTimer = useRef<number | null>(null);
  if (!autosaveRef.current) {
    autosaveRef.current = createAutosave((document) => saveBodyRef.current(document));
  }
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const notesRef = useRef<NotesEditorHandle | null>(null);
  const mountedRefresh = useRef(refreshKey);

  useEffect(() => {
    void api
      .getSettings()
      .then((settings) => setAllNotesMine(settings.all_notes_mine))
      .catch(() => undefined);
  }, []);

  const saveAuthor = useCallback(
    async (author: AuthorRole) => {
      if (!entry) return;
      try {
        await api.patchEntry(entry.id, { author });
        setEntry((current) => (current ? { ...current, author } : current));
        onChanged();
      } catch (err) {
        notify(err instanceof Error ? err.message : "Não foi possível salvar o autor.", "error");
      }
    },
    [entry, notify, onChanged],
  );

  // Mover a nota de caderno e uma linha do painel; a gravacao e a mesma de
  // antes (patchEntry), so mudou o gatilho.
  const moveToNotebook = useCallback(
    async (notebookId: string) => {
      if (!entry || !notebookId || notebookId === entry.notebook_id) return;
      try {
        await api.patchEntry(entry.id, { notebook_id: notebookId });
        setEntry((current) => (current ? { ...current, notebook_id: notebookId } : current));
        onChanged();
      } catch {
        notify("Não foi possível mover a nota.", "error");
      }
    },
    [entry, notify, onChanged],
  );

  // Grow the title textarea to fit its content (the title wraps like Notion).
  useEffect(() => {
    const el = titleRef.current;
    if (!el) {
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, 26)}px`;
  }, [title, entry]);

  const applyNoteData = useCallback(
    (
      loaded: Entry,
      analysisValue: Analysis | null,
      imagesValue: Attachment[],
      note: Note | undefined,
      bodyReady: boolean,
    ) => {
      setEntry(loaded);
      if (!titleDirtyRef.current) {
        // O nome do arquivo e so um rotulo de exibicao na lista; usa-lo como
        // titulo aqui fazia abrir e fechar a nota renomea-la sem o usuario pedir.
        // Um rascunho local tem prioridade: e a ultima digitacao que nao chegou
        // ao banco por causa de um fechamento no meio do debounce.
        const rascunho = readTitleDraft(entryId);
        if (rascunho !== null && rascunho !== (loaded.title ?? "")) {
          setTitle(rascunho);
          titleDirtyRef.current = true;
        } else {
          setTitle(loaded.title ?? "");
        }
        titleVersionRef.current = loaded.versions?.title ?? "";
      }
      setAnalysis(analysisValue);
      setImages(imagesValue);
      // `bodyReady` falso significa "a resposta do corpo falhou", nao "a nota
      // nao tem corpo". Nesse caso, nao zere a identidade nem o documento: um
      // corpo vazio com noteId nulo faria a proxima digitacao criar uma nota
      // duplicada.
      if (!bodyReady) {
        return;
      }
      if (note) {
        noteIdRef.current = note.id;
        setNoteId(note.id);
        noteTitleRef.current = note.title ?? "";
      } else {
        noteIdRef.current = null;
        setNoteId(null);
        noteTitleRef.current = "";
      }
      // Enquanto o usuario digita, o documento montado manda. Trocar o corpo
      // por baixo dele perderia a digitacao; a versao lida continua sendo a do
      // texto que esta na tela, para a gravacao seguinte disputar com o servidor
      // em vez de sobrescrever sem aviso.
      if (bodyDirtyRef.current && mountedMarkdownRef.current !== null) {
        return;
      }
      const stored = note?.content_markdown ?? "";
      // Corpo antigo pode ter a imagem como HTML (com o token do anexo na URL).
      // A visao crua mostra o markdown canonico e, se houve conversao, a nota e
      // regravada uma vez para o servidor voltar a ter a referencia `attachment:`.
      const markdown = normalizeLegacyAttachmentImages(stored);
      // Rascunho sincrono: o texto que nao chegou ao banco porque a aba fechou
      // no meio do debounce volta aqui, antes de qualquer render do editor.
      // O rascunho vale ate a gravacao confirmar. Reler a nota (cache e depois
      // a resposta fresca) nao pode desfazer a digitacao que ainda esta so no
      // espelho sincrono.
      const rascunho = readBodyDraft(entryId);
      // Rascunho igual ao corpo gravado ja cumpriu o papel: o banco tem o texto
      // e o arquivo nao precisa ficar para tras.
      if (rascunho !== null && rascunho === markdown) clearBodyDraft(entryId);
      const body = rascunho !== null && rascunho !== markdown ? rascunho : markdown;
      const filled =
        rascunho !== null && rascunho !== markdown
          ? markdownToNoteBlocks(rascunho)
          : note
            ? noteBodyToBlocks(note)
            : undefined;
      // O BlockNote so le `initialContent` na criacao. Se o corpo em cache era
      // diferente do corpo que chegou da rede, o editor precisa remontar; sem
      // isso ele continuava mostrando o texto velho e a primeira tecla gravava
      // esse texto velho com a versao nova do servidor.
      if (mountedMarkdownRef.current !== null && body !== mountedMarkdownRef.current) {
        setEditorEpoch((epoch) => epoch + 1);
      }
      mountedMarkdownRef.current = body;
      bodyVersionRef.current = note?.body_version ?? "";
      setRawMarkdown(body);
      setInitialBody(filled);
      lastQueuedRef.current = body;
      setBodyLoaded(true);
      setBodyError("");
      if (body !== markdown) {
        // Rascunho recuperado: grava de novo, agora no banco.
        autosaveRef.current?.schedule(body);
      } else if (markdown !== stored) {
        autosaveRef.current?.schedule(markdown);
      }
    },
    [],
  );

  const loadFull = useCallback(async () => {
    setError("");
    setBodyError("");
    setBodyLoaded(false);
    noteIdRef.current = null;
    pendingNoteIdRef.current = null;

    // First paint comes from the local cache: reopening a note should not wait
    // for the network. The fresh copy is applied right after. Both start
    // together so a slow IndexedDB never delays the request.
    let freshApplied = false;
    let cachedShown = false;
    void Promise.all([
      api.getEntryCached(entryId),
      api.getAnalysisCached(entryId),
      api.listNotesCached(entryId),
      api.listAttachmentsCached(entryId),
    ]).then(([cachedEntry, cachedAnalysis, cachedNotes, cachedImages]) => {
      if (freshApplied || !cachedEntry) {
        return;
      }
      cachedShown = true;
      applyNoteData(
        cachedEntry,
        cachedAnalysis ?? null,
        cachedImages?.attachments ?? [],
        cachedNotes?.notes?.[0],
        // Cache sem a nota nao prova que a nota nao existe; espere a rede em
        // vez de pintar um corpo vazio que a digitacao transformaria em duplicata.
        cachedNotes !== undefined,
      );
    });
    const [entryRes, analysisRes, notesRes, imagesRes] = await Promise.allSettled([
      api.getEntry(entryId),
      api.getAnalysis(entryId),
      api.listNotes(entryId),
      api.listAttachments(entryId),
    ]);
    freshApplied = true;
    if (entryRes.status !== "fulfilled") {
      if (!cachedShown) {
        setError(entryRes.reason instanceof Error ? entryRes.reason.message : "falha ao carregar a nota");
      }
      return;
    }
    const notesOk = notesRes.status === "fulfilled";
    applyNoteData(
      entryRes.value,
      analysisRes.status === "fulfilled" ? analysisRes.value : null,
      imagesRes.status === "fulfilled" ? imagesRes.value.attachments ?? [] : [],
      notesOk ? notesRes.value.notes?.[0] : undefined,
      notesOk,
    );
    if (!notesOk && mountedMarkdownRef.current === null) {
      setBodyError("Não foi possível carregar o corpo da nota.");
    }
  }, [applyNoteData, entryId]);

  const loadLight = useCallback(async () => {
    const [entryRes, analysisRes, imagesRes] = await Promise.allSettled([
      api.getEntry(entryId),
      api.getAnalysis(entryId),
      api.listAttachments(entryId),
    ]);
    if (entryRes.status === "fulfilled") {
      setEntry(entryRes.value);
    }
    // Uma falha passageira nao pode apagar a analise que ja esta na tela.
    if (analysisRes.status === "fulfilled") {
      setAnalysis(analysisRes.value);
    }
    if (imagesRes.status === "fulfilled") {
      setImages(imagesRes.value.attachments ?? []);
    }
  }, [entryId]);

  useEffect(() => {
    void loadFull();
  }, [loadFull]);

  useEffect(() => {
    if (refreshKey === mountedRefresh.current) {
      return;
    }
    void loadLight();
  }, [refreshKey, loadLight]);

  // Enquanto a nota roda, o status vem do servidor. Os eventos SSE avisam na
  // hora; este relogio cobre um evento perdido (ou o worker do navegador, que
  // nao publica progresso no servidor) e tira o painel de "Analisando".
  const entryStatus = entry?.status;
  useEffect(() => {
    if (!isBusy(entryStatus) && busy === null) return;
    const timer = window.setInterval(() => void loadLight(), 5000);
    return () => window.clearInterval(timer);
  }, [entryStatus, busy, loadLight]);

  // Load the note's revision history when the properties panel is open.
  useEffect(() => {
    if (!asideOpen || !noteId) {
      setRevisions([]);
      setRevisionsCursor(undefined);
      return;
    }
    let active = true;
    setRevisionsLoading(true);
    api
      .listRevisions(noteId)
      .then((result) => {
        if (active) {
          setRevisions(result.revisions ?? []);
          setRevisionsCursor(result.next_cursor);
        }
      })
      .catch(() => {
        if (active) {
          setRevisions([]);
          setRevisionsCursor(undefined);
        }
      })
      .finally(() => {
        if (active) setRevisionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [asideOpen, noteId]);

  const loadMoreRevisions = useCallback(() => {
    if (!noteId || !revisionsCursor || revisionsMore) {
      return;
    }
    setRevisionsMore(true);
    api
      .listRevisions(noteId, revisionsCursor)
      .then((result) => {
        setRevisions((current) => [...current, ...(result.revisions ?? [])]);
        setRevisionsCursor(result.next_cursor);
      })
      .catch(() => {
        // keep what is already on screen
      })
      .finally(() => setRevisionsMore(false));
  }, [noteId, revisionsCursor, revisionsMore]);

  // Preserve the ephemeral UI state across unmounting (view switch or note
  // switch). Content itself is cached; these are the bits React would lose.
  useEffect(() => {
    patchNoteViewState(entryId, { asideOpen });
  }, [asideOpen, entryId]);
  useEffect(() => {
    patchNoteViewState(entryId, { rawOpen });
  }, [rawOpen, entryId]);
  useEffect(() => {
    patchNoteViewState(entryId, { expandedAudios });
  }, [expandedAudios, entryId]);

  // Restore the scroll position once the document is on screen.
  useEffect(() => {
    if (!bodyLoaded || scrollRestoredRef.current) {
      return;
    }
    const el = docRef.current;
    if (!el) {
      return;
    }
    scrollRestoredRef.current = true;
    window.requestAnimationFrame(() => {
      el.scrollTop = viewStateRef.current.scrollTop;
    });
  }, [bodyLoaded]);

  const status = entry?.status;
  const running = isBusy(status);

  useEffect(() => {
    if (status === "ready" || status === "transcribed" || status === "enriched" || status === "failed") {
      setBusy(null);
    }
  }, [status]);

  const saveBody = useCallback(
    async (markdown: unknown) => {
      const text = String(markdown ?? "");
      try {
        const noteTitle = noteTitleRef.current;
        if (noteIdRef.current) {
          const saved = await api.updateNote(noteIdRef.current, text, bodyVersionRef.current);
          bodyVersionRef.current = saved.versions?.body ?? bodyVersionRef.current;
        } else {
          const clientNoteId = pendingNoteIdRef.current ?? clientId("note");
          pendingNoteIdRef.current = clientNoteId;
          const created = await api.createNote(entryId, noteTitle, text, clientNoteId);
          noteIdRef.current = created.id;
          pendingNoteIdRef.current = null;
          setNoteId(created.id);
          bodyVersionRef.current = created.body_version ?? "";
        }
        mountedMarkdownRef.current = text;
        setError("");
        // O corpo mudou: o cofre precisa enviar. Sem isto o texto ficava so
        // neste banco e o Drive nunca sabia da edicao.
        onChanged();
        // Webview sem sessao do Drive: avisa na hora que o reload apaga a nota,
        // com o texto pronto para copiar. Uma vez por nota aberta.
        if (riscoDePerda && !avisouRiscoRef.current) {
          avisouRiscoRef.current = true;
          notify("Esta nota não está salva fora desta aba.", "error", {
            label: "Copiar",
            onClick: () => {
              void navigator.clipboard?.writeText(text).catch(() => undefined);
            },
            duration: 15000,
          });
        }
      } catch (err) {
        if (isConflict(err) && noteIdRef.current) {
          // Outro aparelho gravou depois que esta aba abriu. Último a escrever
          // vence: o texto que o usuario acabou de digitar entra por cima, sem
          // dialogo. O corpo e reenviado sem versao de base.
          try {
            const saved = await api.updateNote(noteIdRef.current, text);
            bodyVersionRef.current = saved.versions?.body ?? bodyVersionRef.current;
            mountedMarkdownRef.current = text;
            setError("");
                onChanged();
            return;
          } catch {
            // sem sorte no reenvio: mostra o erro generico abaixo
          }
        }
        setError(err instanceof Error ? err.message : "falha ao salvar a nota");
        notify("Não foi possível salvar a nota", "error");
      }
    },
    [entryId, notify, onChanged],
  );

  useEffect(() => {
    saveBodyRef.current = saveBody;
  }, [saveBody]);

  // O rascunho sincrono so sai quando o cofre confirma o envio: se o Drive
  // falhar ou a aba morrer antes, o texto ainda volta na proxima abertura.
  useEffect(
    () =>
      subscribeVaultSync(() => {
        if (vaultSyncState().dirty) return;
        if (autosaveRef.current?.hasPending()) return;
        if (mountedMarkdownRef.current === null) return;
        if (rawMarkdownStateRef.current !== mountedMarkdownRef.current) return;
        clearBodyDraft(entryId);
      }),
    [entryId],
  );

  /** "Manter o meu" não existe mais: a última gravacao vence, sem dialogo. */
  const handleBodyChange = useCallback((markdown: string) => {
    setRawMarkdown(markdown);
    // Ignora o evento de montagem e edicoes que não mudaram nada.
    if (markdown === lastQueuedRef.current) {
      return;
    }
    bodyDirtyRef.current = true;
    lastQueuedRef.current = markdown;
    // Sincrono: a tecla chega ao disco antes do debounce. O check so volta
    // depois que a gravacao no banco confirma.
    saveBodyDraft(entryId, markdown);
    // Enquanto ha edicao pendente nao existe check: o ultimo "salvo" e antigo.
    autosaveRef.current?.schedule(markdown);
  }, [entryId]);

  /**
   * Apaga o audio de verdade: tira o bloco do corpo (persistindo o markdown) e
   * remove o anexo no servidor, junto com a transcricao. Sem isso, remover so o
   * marcador deixava o audio reaparecendo na pilha do topo, sem como apagar.
   */
  const deleteAudio = useCallback(
    async (audioId: string) => {
      const ok = await confirmAction({
        title: "Apagar áudio",
        message: "O áudio e a transcrição saem da nota e do servidor.",
        detail: "Não dá para desfazer.",
        confirmLabel: "Apagar áudio",
        danger: true,
      });
      if (!ok) return;
      try {
        // O corpo pode ter edicao pendente: grava antes de apagar o anexo.
        await autosaveRef.current?.flush();
        const markdownAfter = notesRef.current?.removeAudio(audioId);
        if (markdownAfter === undefined) {
          const next = withoutAudioMarker(rawMarkdown, audioId);
          if (next !== rawMarkdown) {
            handleBodyChange(next);
          }
        }
        await autosaveRef.current?.flush();
        await api.deleteAttachment(audioId);
        setEntry((current) =>
          current
            ? { ...current, audios: (current.audios ?? []).filter((audio) => audio.id !== audioId) }
            : current,
        );
        void loadLight();
        onChanged();
        notify("Áudio apagado", "success");
      } catch (err) {
        notify(err instanceof Error ? err.message : "Não foi possível apagar o áudio", "error");
      }
    },
    [handleBodyChange, loadLight, notify, onChanged, rawMarkdown],
  );

  /**
   * Alterna entre o editor formatado e o markdown cru. Ao voltar, o editor
   * remonta com o conteudo inicial: ele precisa ser o markdown editado aqui,
   * senao a proxima tecla gravaria o corpo antigo por cima da edicao.
   */
  const toggleRaw = useCallback(() => {
    if (rawOpen) {
      const blocks = markdownToNoteBlocks(rawMarkdown);
      setInitialBody(blocks.length > 0 ? blocks : undefined);
      lastQueuedRef.current = rawMarkdown;
      mountedMarkdownRef.current = rawMarkdown;
    }
    setRawOpen(!rawOpen);
  }, [rawMarkdown, rawOpen]);

  const saveTitle = useCallback(async () => {
    // So grava o que o usuario editou. O titulo vazio e um estado valido e nao
    // pode ser preenchido com o nome do arquivo no flush de saida.
    if (!entry || !titleDirtyRef.current || title === entry.title) {
      return;
    }
    try {
      const saved = await api.patchEntry(entry.id, {
        title,
        versions: { title: titleVersionRef.current },
      });
      titleVersionRef.current = saved.versions?.title ?? titleVersionRef.current;
      titleDirtyRef.current = false;
      clearTitleDraft(entry.id);
      setEntry((current) => (current ? { ...current, title } : current));
      onChanged();
    } catch (err) {
      if (isConflict(err)) {
        // Titulo mudou em outro lugar: a última gravacao vence, entao reenvia
        // sem versao em vez de interromper o usuario com um dialogo.
        try {
          const saved = await api.patchEntry(entry.id, { title });
          titleVersionRef.current = saved.versions?.title ?? titleVersionRef.current;
          titleDirtyRef.current = false;
          clearTitleDraft(entry.id);
          setEntry((current) => (current ? { ...current, title } : current));
          onChanged();
          return;
        } catch {
          // sem sorte no reenvio: mostra o erro generico abaixo
        }
      }
      setError(err instanceof Error ? err.message : "falha ao salvar o título");
      notify("Não foi possível salvar o título", "error");
    }
  }, [entry, title, onChanged, notify]);

  useEffect(() => {
    saveTitleRef.current = saveTitle;
  }, [saveTitle]);

  // Não perde a última digitacao (corpo e titulo) ao sair da nota, esconder a
  // aba ou fechar a pagina.
  useEffect(() => {
    const flushAll = () => {
      void autosaveRef.current?.flush();
      void saveTitleRef.current();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        flushAll();
      }
    };
    // Com o espelho sincrono nada se perde; o aviso e a ultima rede para quem
    // fecha dentro da janela de debounce e mata o navegador na hora.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (autosaveRef.current?.hasPending() || titleDirtyRef.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("pagehide", flushAll);
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (titleSaveTimer.current !== null) {
        window.clearTimeout(titleSaveTimer.current);
        titleSaveTimer.current = null;
      }
      window.removeEventListener("pagehide", flushAll);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);
      flushAll();
    };
  }, []);

  const retranscribe = async () => {
    setBusy("retranscribe");
    setError("");
    const local = isLocalMode();
    const onDevice = deviceTranscriptionAvailable();
    try {
      if (local || onDevice) notify("Transcrevendo...", "info");
      if (onDevice) {
        try {
          await transcribeEntryOnDevice(entryId);
          onChanged();
          notify("Transcrição pronta", "info");
          return;
        } catch (deviceError) {
          // No cofre local nao existe outro motor: mostrar o erro real do
          // aparelho, nunca trocar para o provedor em silencio. No servidor a
          // nota volta para a fila.
          if (local) throw deviceError;
          await transcribeFallback(entryId);
          notify("Transcrição enfileirada", "info");
          return;
        }
      }
      await api.retranscribe(entryId);
      // No cofre a transcricao termina antes da resposta; recarrega a ficha para
      // o texto aparecer sem esperar o proximo evento.
      if (local) onChanged();
      notify(local ? "Transcrição pronta" : "Transcrição enfileirada", "info");
    } catch (err) {
      setError(err instanceof Error ? err.message : "falha");
      // A mensagem do cofre ja diz o que fazer (motor indisponivel, chave
      // faltando); o toast generico escondia essa acao.
      notify(
        local && err instanceof Error ? err.message : local ? "Não foi possível transcrever" : "Não foi possível retranscrever",
        "error",
      );
    } finally {
      // O trabalho continua no servidor (ou neste PC); quem mostra o andamento
      // e o status da nota. Sem soltar o botao, o painel ficava girando.
      setBusy(null);
    }
  };

  // A gravacao enviada antes desta nota abrir transcreve no aparelho enquanto a
  // tela ja esta montada: o estado alimenta o aviso da ficha e, em "pronto", o
  // texto precisa aparecer sem o usuario sair e voltar.
  useEffect(() => {
    setDeviceState(deviceTranscribeState(entryId));
    return subscribeDeviceTranscribe((changedEntryId, state) => {
      if (changedEntryId !== entryId) return;
      setDeviceState(state);
      if (state.status === "done") onChanged();
    });
  }, [entryId, onChanged]);

  const analyze = async () => {
    setBusy("analyze");
    setError("");
    setAsideOpen(true);
    // Com o worker ligado, a nota aberta e o pedido: ele nao pega mais nada da
    // fila por conta propria. Sem ele, isto nao faz nada.
    let local = false;
    try {
      local = await beginWorkerEntry(entryId);
      if (local) replaceWorkerEntry(entryId);
      await api.analyze(entryId);
      // Sem servidor a analise termina antes da resposta: recarrega a ficha para
      // o painel abrir com o texto em vez de esperar um evento que nao vem.
      if (isLocalMode()) onChanged();
      notify(isLocalMode() ? "Análise pronta" : "Análise iniciada", "info");
    } catch (err) {
      if (local) await cancelWorkerEntry(entryId);
      if (err instanceof Error && err.message.includes("desligada")) {
        notify("A análise esta desligada. Ative em Configuração.", "error");
      } else {
        notify(err instanceof Error ? err.message : "falha ao analisar", "error");
      }
    } finally {
      // A nota passa a "analisando" pelo status do servidor. Manter o botao
      // ocupado aqui deixava o painel em "Analisando..." para sempre.
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!entry) {
      return;
    }
    const ok = await confirmAction({
      title: "Apagar nota",
      message: "A nota vai para a Lixeira.",
      detail: "Dá para restaurar em Configurações > Lixeira.",
      confirmLabel: "Apagar nota",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteEntry(entry.id);
      notify("Nota apagada", "success");
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "falha ao apagar");
      notify("Não foi possível apagar", "error");
    }
  };

  useEscape(optionsOpen, () => setOptionsOpen(false));

  const toggleArchived = async () => {
    if (!entry) return;
    const next = !entry.archived;
    try {
      await api.patchEntry(entry.id, { archived: next });
      setEntry((current) => (current ? { ...current, archived: next } : current));
      notify(next ? "Nota arquivada" : "Nota desarquivada", "success");
      onChanged();
    } catch {
      notify("Não foi possível arquivar a nota.", "error");
    } finally {
      setOptionsOpen(false);
    }
  };

  const chooseFont = (value: string) => {
    setFont(value);
    try {
      localStorage.setItem("dyarium.noteFont", value);
    } catch {
      // ignore storage errors
    }
  };

  const toggleFullWidth = () => {
    setFullWidth((value) => {
      const next = !value;
      try {
        localStorage.setItem("dyarium.noteWidth", next ? "full" : "default");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const audios = entry?.audios ?? [];
  const audioMap = new Map<string, Audio>(audios.map((audio) => [audio.id, audio]));
  // O audio que tem marcador no corpo ja aparece no lugar em que o app o mostra;
  // so a pilha (notas antigas e audios enviados pelo dashboard) fica no topo.
  const bodyAudioIds = useMemo(() => audioAttachmentIds(rawMarkdown), [rawMarkdown]);
  const stackAudios = audios.filter((audio) => !bodyAudioIds.has(audio.id));
  const localJob = workerState?.job?.entryId === entryId ? workerState.job : null;
  const processing = localJob !== null || running || busy !== null;
  // Derived numbers walk the whole document. They used to be recomputed on
  // every keystroke and every SSE event; memoizing keeps typing cheap.
  const spokenText = useMemo(
    () => audios.map((audio) => audio.transcript?.text ?? "").join(" "),
    [audios],
  );
  // O texto da nota para as métricas sai do markdown vivo, não do corpo que veio
  // do servidor: antes os numeros ficavam em 0 ate reabrir a nota, mesmo com o
  // texto todo na tela.
  const noteText = useMemo(
    () => `${markdownToPlain(rawMarkdown)} ${spokenText}`.replace(/\s+/g, " ").trim(),
    [rawMarkdown, spokenText],
  );
  const words = useMemo(
    () => (noteText ? noteText.split(/\s+/).filter(Boolean).length : 0),
    [noteText],
  );
  const chars = noteText.length;
  const mediaBytes = useMemo(
    () =>
      audios.reduce((sum, audio) => sum + audio.size_bytes, 0) +
      images.reduce((sum, image) => sum + image.size_bytes, 0),
    [audios, images],
  );
  const totalBytes = useMemo(
    () => mediaBytes + new TextEncoder().encode(noteText).length,
    [mediaBytes, noteText],
  );

  // History is a word diff over every revision: only build it when the panel
  // that shows it is open.
  const history = useMemo(
    () => (asideOpen ? buildHistory(revisions, initialBody) : []),
    [asideOpen, revisions, initialBody],
  );

  if (!entry) {
    return (
      <div className="note">
        <div className="note-doc">
          <div className="skeleton skeleton-title" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-block" />
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    );
  }

  const liveAnalysis = live?.analysis ?? null;
  const liveBlocks = liveAnalysis?.coverage?.blocks_read ?? 0;
  const serverBlocks = analysis?.coverage?.blocks_read ?? 0;
  // Uma analise antiga pode nao ter cobertura; nesse caso a leitura ou as
  // secoes dizem que ela ja esta completa.
  const serverComplete =
    analysis !== null &&
    (analysis.coverage?.partial === false ||
      Boolean(analysis.reading) ||
      Boolean(analysis.sections && analysis.sections.length > 0));
  // Enquanto o worker desta nota esta ativo, o parcial manda; depois, o
  // servidor assume assim que estiver completo ou alcancar a cobertura.
  const showLive = localJob !== null && liveAnalysis !== null;
  const shownAnalysis =
    showLive
      ? liveAnalysis
      : liveAnalysis !== null && !serverComplete && liveBlocks > serverBlocks
        ? liveAnalysis
        : (analysis ?? liveAnalysis);

  // Tempo de leitura: 200 palavras por minuto, arredondado para cima. A meta
  // faixa mostra o numero que a pessoa usa para decidir se le agora.
  const readingMinutes = Math.max(1, Math.ceil(words / 200));
  const notebookName =
    notebooks.find((notebook) => notebook.id === entry.notebook_id)?.name ?? "Sem caderno";
  const authorEffective = entry.author || (allNotesMine ? "self" : "");
  const authorLabel =
    authorEffective === "self"
      ? "Eu"
      : authorEffective === "other"
        ? "Outros"
        : authorEffective === "mixed"
          ? "Eu e outros"
          : "Sem autor";
  const shownThemes = shownAnalysis?.themes ?? [];
  const shownPeople =
    shownAnalysis?.people_detail && shownAnalysis.people_detail.length > 0
      ? shownAnalysis.people_detail
      : (shownAnalysis?.people ?? []).map((name) => ({ name }));

  // Salvamento normal nao ocupa a tela: a nota ja fica salva. So a falha
  // (risco de perder a nota ou envio recusado) aparece, discreta.
  const saveWarning = riscoDePerda
    ? "não salvo"
    : vaultSync.error && driveConnected
      ? "não enviado"
      : "";

  // Insercoes do corpo. No telefone a barra de baixo sai de cena: estes itens
  // vivem no menu de tres pontinhos, junto com o resto.
  const insertOptions = (
    <>
      <div className="menu-label">Inserir</div>
      <button
        type="button"
        className="menu-item"
        role="menuitem"
        onClick={() => {
          setOptionsOpen(false);
          notesRef.current?.addImage();
        }}
      >
        <span>Imagem</span>
        <ImageIcon size={14} />
      </button>
      <button
        type="button"
        className="menu-item"
        role="menuitem"
        onClick={() => {
          setOptionsOpen(false);
          notesRef.current?.openLink();
        }}
      >
        <span>Link para nota</span>
        <LinkIcon size={14} />
      </button>
      <button
        type="button"
        className="menu-item"
        role="menuitem"
        onClick={() => {
          setOptionsOpen(false);
          notesRef.current?.addAudio();
        }}
      >
        <span>Enviar áudio</span>
        <MicIcon size={14} />
      </button>
      <button
        type="button"
        className="menu-item"
        role="menuitemcheckbox"
        aria-checked={rawOpen}
        onClick={() => {
          setOptionsOpen(false);
          toggleRaw();
        }}
      >
        <span>{rawOpen ? "Ver nota formatada" : "Ver markdown"}</span>
        <CodeIcon size={14} />
      </button>
      <div className="menu-divider" />
    </>
  );

  // Mesmos itens no cartao ancorado (desktop) e na folha (telefone).
  const noteOptions = (
    <>
      {!narrow && (
        <button
          type="button"
          className="menu-item"
          role="menuitemcheckbox"
          aria-checked={asideOpen}
          onClick={() => {
            setAsideOpen((value) => !value);
            setOptionsOpen(false);
          }}
        >
          <span>Propriedades e insights</span>
          {asideOpen && <CheckIcon size={14} />}
        </button>
      )}
      <button
        type="button"
        className="menu-item"
        role="menuitemcheckbox"
        aria-checked={fullWidth}
        onClick={toggleFullWidth}
      >
        <span>Largura total</span>
        {fullWidth && <CheckIcon size={14} />}
      </button>
      <div className="menu-label">Fonte</div>
      {FONTS.map((option) => (
        <button
          key={option.id}
          type="button"
          role="menuitemradio"
          aria-checked={option.id === font}
          className={option.id === font ? "menu-item menu-item--active" : "menu-item"}
          onClick={() => {
            chooseFont(option.id);
            setOptionsOpen(false);
          }}
        >
          <span style={{ fontFamily: option.preview }}>{option.label}</span>
          {option.id === font && <CheckIcon size={14} />}
        </button>
      ))}
      <div className="menu-label">Nota</div>
      <button
        type="button"
        className="menu-item"
        role="menuitem"
        onClick={() => void toggleArchived()}
      >
        <span>{entry.archived ? "Desarquivar nota" : "Arquivar nota"}</span>
        <ArchiveIcon size={14} />
      </button>
      <button
        type="button"
        role="menuitem"
        className="menu-item menu-item--danger"
        onClick={() => {
          setOptionsOpen(false);
          void remove();
        }}
      >
        <span>Apagar nota</span>
        <TrashIcon size={14} />
      </button>
    </>
  );

  const openModelSheet = async () => {
    setModelSheetOpen(true);
    try {
      const [catalog, settings] = await Promise.all([api.listAnalyzeModels(), api.getSettings()]);
      setModelOptions(catalog.models ?? []);
      setModelChoice(settings.analyze_model ?? "");
    } catch {
      // Sem catalogo o provedor cai no modelo atual; a folha so o mostra.
      setModelOptions([]);
    }
  };

  const chooseModel = async (name: string) => {
    try {
      await api.putSettings({ analyze_model: name });
      setModelChoice(name);
      setModelSheetOpen(false);
      notify("Modelo de análise atualizado", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "não foi possível trocar o modelo", "error");
    }
  };

  const asideContent = (
    <>
          <header className="aside-head">
            <h2 className="aside-head-title">Propriedades</h2>
            <CloseButton onClick={() => setAsideOpen(false)} label="Fechar propriedades" />
          </header>

          <p className="aside-meta">
            <span>{formatDateTime(entry.recorded_at ?? entry.created_at)}</span>
            <span aria-hidden="true">·</span>
            <span>{words} palavras</span>
            <span aria-hidden="true">·</span>
            <span>{readingMinutes} min</span>
          </p>

          <section className="aside-block">
            <div className="aside-block-head">
              <h3>Análise</h3>
              {analysis?.origin ? (
                <span
                  className="analysis-origin"
                  title={
                    analysis.origin === "app"
                      ? "Análise feita no aparelho e sincronizada."
                      : analysis.origin === "api"
                        ? "Análise feita por um provedor de terceiro."
                        : analysis.origin === "browser"
                          ? `Análise feita neste computador${analysis.device_name ? ` (${analysis.device_name})` : ""}, sem provedor externo${analysis.model ? `. Modelo: ${modelShortLabel(analysis.model)}` : ""}.`
                          : "Análise feita neste servidor."
                  }
                >
                  {analysis.origin === "app"
                    ? "aparelho"
                    : analysis.origin === "api"
                      ? "API"
                      : analysis.origin === "browser"
                        ? "neste PC"
                        : "servidor"}
                </span>
              ) : null}
            </div>
            {failureReason && !processing && !analysis ? (
              <div className="analysis-failure">
                <p className="error">{failureReason}</p>
                <button
                  type="button"
                  className="primary small"
                  onClick={() => void analyze()}
                  disabled={busy === "analyze"}
                >
                  Tentar de novo
                </button>
              </div>
            ) : processing && !showLive ? (
              <AnalysisStatus entryId={entryId} progress={progress} status={status} />
            ) : shownAnalysis ? (
              <>
                {showLive && <AnalysisStatus entryId={entryId} progress={progress} status={status} />}
                <p className="aside-summary">
                  {shownAnalysis.reading || shownAnalysis.summary}
                </p>
                <div className="aside-facts">
                  <span
                    className="aside-sentiment"
                    data-tone={sentimentTone(shownAnalysis.sentiment_label)}
                  >
                    {sentimentLabel(shownAnalysis.sentiment_label)}
                  </span>
                  {typeof shownAnalysis.comprehension === "number" &&
                    shownAnalysis.comprehension >= 0 && (
                      <span
                        className="aside-meter"
                        title={
                          shownAnalysis.comprehension_source === "review"
                            ? `Compreensão lógica estimada do texto revisado (0 a 100); ${shownAnalysis.revised_segments ?? 0} trechos melhorados pela IA.`
                            : "Compreensão lógica estimada pelo modelo sobre o texto lido (0 a 100); a transcrição não foi revisada."
                        }
                      >
                        <span className="aside-meter-label">
                          compreensão {shownAnalysis.comprehension}/100
                        </span>
                        <span className="aside-meter-track" aria-hidden="true">
                          <span
                            className="aside-meter-fill"
                            style={{
                              width: `${Math.max(0, Math.min(100, shownAnalysis.comprehension))}%`,
                            }}
                          />
                        </span>
                      </span>
                    )}
                </div>
                {(shownThemes.length > 0 || shownPeople.length > 0) && (
                  <ul className="aside-chips">
                    {shownThemes.slice(0, 4).map((theme) => (
                      <li key={`tema-${theme.name}`}>
                        <button
                          type="button"
                          className="chip-button"
                          onClick={() => onOpenEntity("theme", theme.name)}
                        >
                          {theme.name}
                        </button>
                      </li>
                    ))}
                    {shownPeople.slice(0, 4).map((person) => (
                      <li key={`pessoa-${person.name}`}>
                        <button
                          type="button"
                          className="chip-button"
                          onClick={() => onOpenEntity("person", person.name)}
                        >
                          {person.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="aside-links">
                  {onOpenMap && (
                    <button type="button" className="aside-action" onClick={onOpenMap}>
                      Mapa
                    </button>
                  )}
                  <button
                    type="button"
                    className="aside-action"
                    onClick={() => void analyze()}
                    disabled={busy === "analyze" || running || workerPreparing}
                    title={
                      workerPreparing
                        ? "Baixando os modelos para processar neste PC. Analisar libera quando estiverem prontos."
                        : undefined
                    }
                  >
                    Analisar de novo
                  </button>
                  <button
                    type="button"
                    className="link-button aside-more"
                    aria-expanded={fullAnalysisOpen}
                    onClick={() => setFullAnalysisOpen((value) => !value)}
                  >
                    {fullAnalysisOpen ? "ocultar análise" : "ver análise completa"}
                  </button>
                </div>
                {fullAnalysisOpen && (
                  <div className="aside-full">
                    <InsightsBody
                      analysis={shownAnalysis}
                      onOpenEntity={onOpenEntity}
                      live={showLive}
                    />
                  </div>
                )}
              </>
            ) : (
              <div className="aside-empty">
                <span className="muted">sem análise</span>
                <button
                  type="button"
                  className="primary small"
                  onClick={() => void analyze()}
                  disabled={busy === "analyze" || running || workerPreparing}
                  title={
                    workerPreparing
                      ? "Baixando os modelos para processar neste PC. Analisar libera quando estiverem prontos."
                      : undefined
                  }
                >
                  {busy === "analyze" || workerPreparing ? <Spinner /> : <SparkIcon size={14} />}{" "}
                  Analisar
                </button>
                <button
                  type="button"
                  className="aside-model"
                  onClick={() => void openModelSheet()}
                  aria-haspopup="dialog"
                  title="Trocar o modelo de análise"
                >
                  {modelChoice ? `modelo · ${modelChoice}` : "trocar modelo"}
                </button>
              </div>
            )}
          </section>

          <section className="aside-block">
            <h3>Organização</h3>
            <div className="aside-rows">
              <div className="aside-row-wrap">
                <button
                  type="button"
                  className="aside-row"
                  aria-haspopup="menu"
                  aria-expanded={organizePicker === "notebook"}
                  aria-label="Caderno da nota"
                  onClick={() =>
                    setOrganizePicker((current) => (current === "notebook" ? null : "notebook"))
                  }
                >
                  <span className="aside-row-label">Caderno</span>
                  <span className="aside-row-value">{notebookName}</span>
                  <span className="aside-row-more" aria-hidden="true">
                    <MoreIcon size={14} />
                  </span>
                </button>
                {organizePicker === "notebook" && (
                  <>
                    <div className="menu-backdrop" onClick={() => setOrganizePicker(null)} />
                    <div className="menu aside-menu" role="menu" aria-label="Caderno da nota">
                      {notebooks.map((notebook) => {
                        const on = notebook.id === entry.notebook_id;
                        return (
                          <button
                            key={notebook.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={on}
                            className={on ? "menu-item menu-item--active" : "menu-item"}
                            onClick={() => {
                              setOrganizePicker(null);
                              moveToNotebook(notebook.id);
                            }}
                          >
                            <span>{notebook.name}</span>
                            {on && <CheckIcon size={14} />}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              <div className="aside-row-wrap">
                <button
                  type="button"
                  className="aside-row"
                  aria-haspopup="menu"
                  aria-expanded={organizePicker === "author"}
                  aria-label="Autor da nota"
                  onClick={() =>
                    setOrganizePicker((current) => (current === "author" ? null : "author"))
                  }
                >
                  <span className="aside-row-label">Autor</span>
                  <span className="aside-row-value">{authorLabel}</span>
                  <span className="aside-row-more" aria-hidden="true">
                    <MoreIcon size={14} />
                  </span>
                </button>
                {organizePicker === "author" && (
                  <>
                    <div className="menu-backdrop" onClick={() => setOrganizePicker(null)} />
                    <div className="menu aside-menu" role="menu" aria-label="Autor da nota">
                      {[
                        { id: "self" as const, label: "Eu" },
                        { id: "other" as const, label: "Outros" },
                        { id: "mixed" as const, label: "Eu e outros" },
                      ].map((option) => {
                        const on = authorEffective === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={on}
                            className={on ? "menu-item menu-item--active" : "menu-item"}
                            onClick={() => {
                              setOrganizePicker(null);
                              void saveAuthor(option.id);
                            }}
                          >
                            <span>{option.label}</span>
                            {on && <CheckIcon size={14} />}
                          </button>
                        );
                      })}
                      {entry.author && (
                        <button
                          type="button"
                          role="menuitem"
                          className="menu-item"
                          onClick={() => {
                            setOrganizePicker(null);
                            void saveAuthor("");
                          }}
                        >
                          <span>usar padrão</span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>

              <div className="aside-row aside-row--static">
                <span className="aside-row-label">Tags</span>
                <div className="aside-row-tags">
                  <TagEditor entryId={entry.id} onChanged={onChanged} />
                </div>
              </div>
            </div>
          </section>

          <section className="aside-block">
            <button
              type="button"
              className="aside-fold"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((value) => !value)}
            >
              <h3>Detalhes</h3>
              <ChevronIcon size={12} />
            </button>
            <div className="aside-fold-body" data-open={detailsOpen ? "true" : "false"}>
              <dl className="props">
                <dt>Criada</dt>
                <dd>{formatDateTime(entry.created_at)}</dd>
                <dt>Origem</dt>
                <dd>{entry.source === "text" ? "Texto" : "Áudio"}</dd>
                <dt>Áudios</dt>
                <dd>{audios.length}</dd>
                <dt>Caracteres</dt>
                <dd>{chars}</dd>
                <dt>Tamanho</dt>
                <dd title={`${totalBytes} bytes`}>{formatBytes(totalBytes)}</dd>
                <dt>Status</dt>
                <dd>{statusLabel(status)}</dd>
                <dt>Backup</dt>
                <dd>{backupLabel()}</dd>
              </dl>
            </div>
          </section>

          <section className="aside-block">
            <div className="aside-block-head">
              <h3>Histórico</h3>
              {history.length > 3 && (
                <button
                  type="button"
                  className="link-button"
                  aria-expanded={historyAll}
                  onClick={() => setHistoryAll((value) => !value)}
                >
                  {historyAll ? "ver menos" : "ver tudo"}
                </button>
              )}
            </div>
            <p className="muted aside-history-created">
              Criada em {formatDateTime(entry.created_at)}
            </p>
            {revisionsLoading ? (
              <ListSkeleton rows={2} compact />
            ) : history.length === 0 ? (
              <p className="muted">Sem alterações registradas.</p>
            ) : (
              <ul className="aside-timeline">
                {(historyAll ? history : history.slice(0, 3)).map((item, index) => (
                  <li key={index}>
                    <span
                      className="aside-timeline-dot"
                      data-tone={item.added.length > 0 ? "add" : "neutral"}
                      aria-hidden="true"
                    />
                    <span className="aside-timeline-day">{formatDay(item.day)}</span>
                    {item.added.length === 0 && item.removed.length === 0 ? (
                      <span className="muted">reorganizado</span>
                    ) : (
                      <span className="aside-timeline-counts">
                        {item.added.length > 0 && (
                          <span className="history-added">+{item.added.length}</span>
                        )}
                        {item.removed.length > 0 && (
                          <span className="history-removed">−{item.removed.length}</span>
                        )}
                      </span>
                    )}
                    {historyAll && item.added.length > 0 && (
                      <span className="aside-timeline-excerpt">
                        {item.added.slice(0, 10).join(" ")}
                        {item.added.length > 10 ? "…" : ""}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {revisionsCursor && (
              <button
                type="button"
                className="transcript-toggle"
                onClick={loadMoreRevisions}
                disabled={revisionsMore}
              >
                {revisionsMore ? <Spinner /> : null}
                {revisionsMore ? "Carregando" : "Carregar mais"}
              </button>
            )}
          </section>

        {narrow && (
          <button
            type="button"
            className="aside-row aside-row--actions"
            onClick={() => {
              setAsideOpen(false);
              setOptionsOpen(true);
            }}
          >
            <span className="aside-row-label">Ações da nota</span>
            <span className="aside-row-value">inserir · fonte · apagar</span>
            <span className="aside-row-more" aria-hidden="true">
              <MoreIcon size={14} />
            </span>
          </button>
        )}
    </>
  );

  return (
    <div
      className={`note note-font--${font}${fullWidth ? " note--wide" : ""}${asideOpen ? " note--aside-open" : ""}`}
    >
      <div className="note-main">
        {/* Barra de edicao: estado da gravacao a esquerda, acoes a direita.
            Fica logo abaixo da barra do app e nao muda de altura quando o
            painel abre ou fecha. */}
        <header className="note-editbar">
          {saveWarning ? (
            <span className="note-save" data-state="warn" aria-live="polite">
              <span>{saveWarning}</span>
            </span>
          ) : null}
          <div className="note-head-actions">
            {!narrow && (
              <>
                <button
                  type="button"
                  className="icon-button editbar-btn"
                  onClick={() => notesRef.current?.addImage()}
              aria-label="Anexar imagem"
              title="Anexar imagem"
            >
              <ImageIcon size={14} />
              <span className="editbar-label">Imagem</span>
            </button>
            <button
              type="button"
              className="icon-button editbar-btn"
              onClick={() => notesRef.current?.openLink()}
              aria-label="Link para nota"
              title="Link para nota"
            >
              <LinkIcon size={14} />
              <span className="editbar-label">Link</span>
            </button>
            <button
              type="button"
              className="icon-button editbar-btn"
              onClick={() => notesRef.current?.addAudio()}
              aria-label="Enviar áudio"
              title="Enviar áudio"
            >
              <MicIcon size={14} />
              <span className="editbar-label">Áudio</span>
            </button>
            <span className="head-sep" aria-hidden />
            <button
              type="button"
              className={rawOpen ? "icon-button editbar-btn icon-button--active" : "icon-button editbar-btn"}
              onClick={toggleRaw}
              aria-pressed={rawOpen}
              aria-label={rawOpen ? "Ver nota formatada" : "Ver markdown"}
              title={rawOpen ? "Ver nota formatada" : "Ver markdown"}
            >
              <CodeIcon size={14} />
              <span className="editbar-label">Markdown</span>
            </button>
            <button
              type="button"
              className={asideOpen ? "icon-button editbar-btn icon-button--active" : "icon-button editbar-btn"}
              onClick={() => setAsideOpen((value) => !value)}
              aria-pressed={asideOpen}
              aria-label={asideOpen ? "Fechar propriedades" : "Abrir propriedades"}
              title="Propriedades e insights"
            >
                  <SparkIcon size={14} />
                  <span className="editbar-label">Propriedades</span>
                </button>
              </>
            )}
            <div className="note-options">
              <button
                type="button"
                className="icon-button"
                onClick={() => {
                  // No telefone o 3 pontinhos abre a ficha da nota direto; o
                  // menu de acoes vive dentro dela, na mesma folha.
                  if (narrow) setAsideOpen(true);
                  else setOptionsOpen((value) => !value);
                }}
                aria-label={narrow ? "Propriedades da nota" : "Mais opções da nota"}
                aria-expanded={optionsOpen}
                title="Mais opções"
              >
                <MoreIcon size={16} />
              </button>
              {narrow ? (
                <Sheet
                  open={optionsOpen}
                  label="Opções da nota"
                  onClose={() => setOptionsOpen(false)}
                >
                  <div className="menu note-menu" role="menu">
                    {insertOptions}
                    {noteOptions}
                  </div>
                </Sheet>
              ) : optionsOpen ? (
                <>
                  <div className="menu-backdrop" onClick={() => setOptionsOpen(false)} />
                  <div className="menu" role="menu">
                    {noteOptions}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </header>

        <div
          className="note-doc"
          ref={docRef}
          onScroll={(event) => {
            viewStateRef.current.scrollTop = event.currentTarget.scrollTop;
            patchNoteViewState(entryId, { scrollTop: event.currentTarget.scrollTop });
          }}
        >
        <textarea
          ref={titleRef}
          className="note-title"
          rows={1}
          value={title}
          onChange={(event) => {
            titleDirtyRef.current = true;
            setTitle(event.target.value);
            saveTitleDraft(entryId, event.target.value);
                        if (titleSaveTimer.current !== null) {
              window.clearTimeout(titleSaveTimer.current);
            }
            // O titulo tambem entra no autosave; sair da nota ou fechar a aba
            // continua gravando na hora.
            titleSaveTimer.current = window.setTimeout(() => {
              titleSaveTimer.current = null;
              void saveTitleRef.current();
            }, 600);
          }}
          onBlur={() => {
            if (titleSaveTimer.current !== null) {
              window.clearTimeout(titleSaveTimer.current);
              titleSaveTimer.current = null;
            }
            void saveTitle();
          }}
          placeholder="Sem título"
          aria-label="Título da nota"
        />

        <p className="note-byline">
          <span>{formatDateTime(entry.recorded_at ?? entry.created_at)}</span>
          {/* "Pronto" nao se anuncia: a nota ja esta salva. So trabalho em
              andamento ou falha aparecem. */}
          {deviceState.status === "running" || isBusy(status) ? (
            <span className={status === "failed" ? "note-status note-status--failed" : "note-status"}>
              {deviceState.status === "running"
                ? "Transcrevendo no aparelho"
                : statusLabel(status)}
            </span>
          ) : null}
          {entry.archived && <span className="note-archived">Arquivada</span>}
          {entry.duration_seconds > 0 && <span>{formatDuration(entry.duration_seconds)}</span>}
        </p>

        {/* A falha nao ocupa a nota: a lista marca com um ponto vermelho e o
            menu do audio tem "Transcrever novamente". */}

        {error && <p className="error">{error}</p>}

        {/* Audios sem marcador no corpo (notas antigas e os enviados por aqui)
            ficam na pilha do topo. */}
        {stackAudios.length > 0 ? (
          <div className="audio-stack">
            {stackAudios.map((audio) => (
              <AudioTrack
                key={audio.id}
                audio={audio}
                entryId={entry.id}
                liveSegments={liveSegments}
                initialExpanded={expandedAudios.includes(audio.id)}
                initialTime={viewStateRef.current.audioTimes[audio.id] ?? 0}
                onExpandedChange={(expanded) => {
                  setExpandedAudios((current) =>
                    expanded
                      ? current.includes(audio.id) ? current : [...current, audio.id]
                      : current.filter((id) => id !== audio.id),
                  );
                }}
                onDelete={() => void deleteAudio(audio.id)}
                onTranscribe={() => void retranscribe()}
                transcribing={busy === "retranscribe" || deviceState.status === "running" || running}
              />
            ))}
          </div>
        ) : null}

        <div className="note-body">
          {bodyLoaded ? (
            rawOpen ? (
              <div className="note-raw">
                <textarea
                  className="note-raw-area"
                  value={rawMarkdown}
                  spellCheck={false}
                  onChange={(event) => handleBodyChange(event.target.value)}
                  aria-label="Markdown da nota"
                />
              </div>
            ) : (
              <NotesEditor
                key={editorEpoch}
                ref={notesRef}
                entryId={entry.id}
                initialContent={initialBody}
                audios={audioMap}
                liveSegments={liveSegments}
                onChange={handleBodyChange}
                onMediaAdded={() => {
                  void loadLight();
                  onChanged();
                }}
                onOpenEntry={onOpenEntry}
                onDeleteAudio={(id) => void deleteAudio(id)}
                onTranscribeAudio={() => void retranscribe()}
                transcribing={busy === "retranscribe" || deviceState.status === "running" || running}
              />
            )
          ) : bodyError ? (
            <div className="note-body-error">
              <p className="error">{bodyError}</p>
              <button type="button" className="button button--ghost" onClick={() => void loadFull()}>
                Tentar novamente
              </button>
            </div>
          ) : (
            // O corpo carrega no lugar, centralizado: a nota abre na hora com o
            // titulo e o texto entra quando estiver pronto.
            <div className="note-loading" role="status" aria-label="Carregando nota">
              <Spinner />
            </div>
          )}
        </div>
        </div>
      </div>

      <Sheet
        open={modelSheetOpen}
        label="Modelo de análise"
        onClose={() => setModelSheetOpen(false)}
      >
        <div className="m-sheet" role="menu">
          <div className="m-sheet-head">
            <span className="m-sheet-title">Modelo de análise</span>
          </div>
          {modelOptions.length === 0 ? (
            <p className="m-sheet-empty">Nenhum modelo disponível no provedor.</p>
          ) : null}
          {modelOptions.map((name) => (
            <button
              key={name}
              type="button"
              role="menuitemradio"
              aria-checked={name === modelChoice}
              className="m-row"
              onClick={() => void chooseModel(name)}
            >
              <span className="m-row-label">{name}</span>
              {name === modelChoice ? <CheckIcon size={14} /> : null}
            </button>
          ))}
        </div>
      </Sheet>

      {asideMounted &&
        (narrow ? (
          <Sheet
            open={asideOpen}
            label="Propriedades"
            onClose={() => setAsideOpen(false)}
            className="note-aside-sheet"
          >
            <aside className="note-aside note-aside--in-sheet" aria-label="Propriedades">
              {asideContent}
            </aside>
          </Sheet>
        ) : (
          <aside
            className={asideOpen ? "note-aside" : "note-aside note-aside--closing"}
            aria-label="Propriedades"
          >
            {asideContent}
          </aside>
        ))}

    </div>
  );
}

export default NoteEditor;
