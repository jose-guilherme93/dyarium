import { cacheClear, cacheGet, cacheSet } from "./lib/idb";
import * as local from "./local/notes";
import * as localFiles from "./local/attachments";
import * as localSettings from "./local/settings";
import * as localBooks from "./local/notebooks";
import * as localChapters from "./local/chapters";
import * as localCovers from "./local/covers";
import * as localLinks from "./local/links";
import * as localAudio from "./local/audio";
import { importEntryLocally } from "./local/notionClient";
import * as localProvider from "./local/providerTranscribe";
import * as localAnalyze from "./local/analyze";
import { shrinkImage } from "./lib/image";
import { setOffline } from "./lib/offline";
import { isNativeApp } from "./lib/platform";
import { buildWebSnapshot, recordingFromEntry, webDeviceId, type EntryWithText } from "./lib/metrics";
import { listRecordings } from "../../mobile/src/core/repo";
import type {
  Activity,
  Analysis,
  Attachment,
  AuthorRole,
  BookEntity,
  BookStatus,
  ChapterKind,
  ChapterStatus,
  EntityDetail,
  EntityKind,
  EntityMention,
  EntityRejection,
  EntitySummary,
  Entry,
  GraphResponse,
  Link,
  LocalAnalysis,
  LocalAnalysisSetup,
  McpProject,
  MetricsResponse,
  ModelInfo,
  MoodPoint,
  Note,
  Notebook,
  PageSize,
  Revision,
  Segment,
  Settings,
  SummaryDetail,
  Tag,
  Transcript,
  WritingRhythm,
} from "./types";
import type { BookFontId } from "./lib/bookFonts";

const TOKEN_KEY = "dyarium.token";

// O token fica na memoria durante a sessao. Alguns navegadores bloqueiam
// localStorage (privacidade, iframe sem allow-same-origin) e o setItem lanca
// NS_ERROR_FAILURE; sem esta reserva o login morria no clique de Entrar.
type TokenStorage = "persistent" | "session" | "memory";
let memoryToken = "";
let tokenStorage: TokenStorage = "persistent";

function readStoredToken(): string {
  try {
    const stored = localStorage.getItem(TOKEN_KEY);
    tokenStorage = "persistent";
    if (stored) return stored;
  } catch {
    // localStorage bloqueado
  }
  try {
    const stored = sessionStorage.getItem(TOKEN_KEY);
    tokenStorage = "session";
    return stored ?? "";
  } catch {
    return "";
  }
}

export function getToken(): string {
  if (tokenStorage === "memory") return memoryToken;
  const stored = readStoredToken();
  memoryToken = stored;
  return stored;
}

/** True quando o token foi gravado no navegador e sobrevive a fechar a aba. */
export function tokenIsPersisted(): boolean {
  return tokenStorage !== "memory";
}

export function setToken(token: string): void {
  memoryToken = token;
  try {
    localStorage.setItem(TOKEN_KEY, token);
    tokenStorage = "persistent";
    return;
  } catch {
    // localStorage bloqueado
  }
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
    tokenStorage = "session";
  } catch {
    tokenStorage = "memory";
  }
}

export function clearToken(): void {
  memoryToken = "";
  tokenStorage = "persistent";
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage bloqueado
  }
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage bloqueado
  }
  // Sair tambem apaga o que ficou no navegador: sem isto, o proximo login no
  // mesmo navegador ainda lia corpos e transcricoes da sessao anterior offline.
  memoryCache.clear();
  etagCache.clear();
  inflight.clear();
  analysisMisses.clear();
  void cacheClear();
}

// getSetupState reports whether the first-run setup is still open. It is a
// public route, so it works before any token exists. Failures are treated as
// "no setup needed" so the normal token gate is shown instead.
export async function getSetupState(): Promise<{ required: boolean }> {
  try {
    const res = await fetch("/setup/state");
    if (!res.ok) {
      return { required: false };
    }
    const text = await res.text();
    const body = text ? JSON.parse(text) : {};
    return { required: Boolean(body.required) };
  } catch {
    return { required: false };
  }
}

/**
 * A instancia respondeu como servidor? Site estatico nao tem /setup/state: o
 * fetch cai, ou o host devolve o index.html do SPA com content-type de HTML.
 * So JSON de verdade conta como servidor.
 */
export async function probeServer(): Promise<boolean> {
  try {
    const res = await fetch("/setup/state", { headers: { Accept: "application/json" } });
    if (!res.ok) return false;
    const type = res.headers?.get?.("content-type") ?? "";
    // Host de SPA devolve o index.html na mesma rota; HTML nao e servidor.
    if (type && !type.includes("application/json")) return false;
    const body = res.json
      ? await res.json().catch(() => null)
      : await res.text().then((text) => JSON.parse(text)).catch(() => null);
    return body !== null && typeof body === "object";
  } catch {
    return false;
  }
}

// claimSetup stores the operator-chosen token and closes the setup window.
export async function claimSetup(token: string): Promise<void> {
  const res = await fetch("/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (res.ok) {
    return;
  }
  const text = await res.text();
  let body: { error?: { message?: string; code?: string } } | null = null;
  try {
    if (text) body = JSON.parse(text);
  } catch {
    body = null;
  }
  throw new ApiError(
    body?.error?.message ?? "falha ao configurar",
    res.status,
    body?.error?.code,
  );
}

// verifyToken checks a bearer token against the API before it is stored. It
// returns true when the API accepts the token and false when it rejects it
// (401/403). Network or server failures throw so the caller can decide.
export async function verifyToken(token: string): Promise<boolean> {
  const res = await fetch("/api/v1/version", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.ok) {
    return true;
  }
  if (res.status === 401 || res.status === 403) {
    return false;
  }
  throw new ApiError(res.statusText || "falha ao validar o token", res.status);
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Le um corpo JSON sem transformar o HTML de um proxy em `SyntaxError`. O
 * chamador decide o que fazer quando o corpo nao e o JSON esperado.
 */
export function parseResponseBody<T>(text: string): T {
  if (!text) {
    return {} as T;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

// memoryCache keeps the last GET payloads in memory so switching notes can
// paint instantly without even touching IndexedDB. IndexedDB holds the same
// values across reloads.
const memoryCache = new Map<string, string>();
// ETags are tiny; keeping them in memory avoids an IndexedDB round-trip before
// every revalidation.
const etagCache = new Map<string, string>();
// inflight deduplicates concurrent GETs for the same URL (the note loads four
// endpoints in parallel and fast note switching used to fire them twice).
const inflight = new Map<string, Promise<string>>();

async function readCache(url: string): Promise<string | undefined> {
  if (memoryCache.has(url)) {
    return memoryCache.get(url);
  }
  const cached = await cacheGet(url);
  if (cached !== undefined) {
    memoryCache.set(url, cached);
  }
  return cached;
}

function writeCache(url: string, text: string): void {
  memoryCache.set(url, text);
  void cacheSet(url, text);
}

/**
 * cachedGet returns the last cached copy of a GET without touching the network.
 * Views use it for the first paint and then let the normal request revalidate
 * in the background.
 */
export async function cachedGet<T>(path: string): Promise<T | undefined> {
  const text = await readCache(`/api/v1${path}`);
  if (text === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

async function getText(url: string, headers: Record<string, string>): Promise<string> {
  const pending = inflight.get(url);
  if (pending) {
    return pending;
  }
  const run = (async () => {
    const cached = await readCache(url);
    const etag = etagCache.get(url) || (await cacheGet(`etag:${url}`)) || "";
    if (etag) {
      etagCache.set(url, etag);
    }
    try {
      const requestHeaders = etag ? { ...headers, "If-None-Match": etag } : headers;
      const res = await fetch(url, { headers: requestHeaders });
      if (res.status === 304) {
        setOffline(false);
        if (cached !== undefined) {
          return cached;
        }
        // The validator survived but the body did not: fetch it again without
        // the conditional header.
        const retry = await fetch(url, { headers });
        const text = await retry.text();
        if (!retry.ok) {
          throw new ApiError(retry.statusText, retry.status);
        }
        writeCache(url, text);
        return text;
      }
      let response = res;
      // 502/503/504 costumam ser o proxy falando com um servidor que acabou de
      // reiniciar (deploy ou hot reload). Uma segunda tentativa curta evita
      // mostrar "bad gateway" em algo que ja voltou.
      if (response.status === 502 || response.status === 503 || response.status === 504) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        response = await fetch(url, { headers: requestHeaders });
      }
      const text = await response.text();
      if (!response.ok) {
        // O proxy pode devolver HTML no erro; nao deixe isso virar erro de JSON.
        let body: { error?: { message?: string; code?: string } } | null = null;
        try {
          body = text ? JSON.parse(text) : null;
        } catch {
          body = null;
        }
        throw new ApiError(
          body?.error?.message ?? response.statusText,
          response.status,
          body?.error?.code,
        );
      }
      setOffline(false);
      writeCache(url, text);
      const next = res.headers.get("ETag");
      if (next) {
        etagCache.set(url, next);
        void cacheSet(`etag:${url}`, next);
      }
      return text;
    } catch (err) {
      // Serve the last cached copy when the network is unavailable.
      if (!(err instanceof ApiError) && cached !== undefined) {
        setOffline(true);
        return cached;
      }
      throw err;
    }
  })();
  inflight.set(url, run);
  try {
    return await run;
  } finally {
    inflight.delete(url);
  }
}

/**
 * Envia uma escrita e devolve tambem o status HTTP. O import do Notion usa o
 * 200/201 de `POST /entries` para distinguir uma entrada nova de uma que ja
 * existia sem precisar de uma leitura extra.
 */
async function mutate<T>(path: string, init?: RequestInit): Promise<{ data: T; status: number }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${getToken()}`,
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (init?.body && !(init.body instanceof Blob)) {
    headers["Content-Type"] = "application/json";
  }
  const url = `/api/v1${path}`;
  const res = await fetch(url, { ...init, headers });
  if (res.status === 204) {
    setOffline(false);
    return { data: undefined as T, status: res.status };
  }
  const text = await res.text();
  if (!res.ok) {
    const body = parseResponseBody<{ error?: { message?: string; code?: string }; conflict?: ConflictField[] }>(text);
    // 409 e conflito de edicao, não erro: o chamador precisa saber qual campo
    // brigou para oferecer a escolha ao usuario.
    if (res.status === 409) {
      throw new ConflictError(body?.error?.message ?? "a nota mudou no outro lugar", body?.conflict ?? []);
    }
    throw new ApiError(body?.error?.message ?? res.statusText, res.status, body?.error?.code);
  }
  setOffline(false);
  if (!text) {
    return { data: {} as T, status: res.status };
  }
  try {
    return { data: JSON.parse(text) as T, status: res.status };
  } catch {
    throw new ApiError("resposta inválida do servidor", res.status, "invalid_response");
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const isGet = method === "GET";
  const headers: Record<string, string> = {
    Authorization: `Bearer ${getToken()}`,
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (init?.body && !(init.body instanceof Blob)) {
    headers["Content-Type"] = "application/json";
  }
  const url = `/api/v1${path}`;
  if (isGet) {
    const text = await getText(url, headers);
    // Site estatico devolve o index.html em qualquer rota; sem esta guarda o
    // JSON.parse estoura com "unexpected character".
    if (text && /^\s*</.test(text)) {
      throw new ApiError("Sem servidor para esta acao.", 503, "no_server");
    }
    return (text ? JSON.parse(text) : {}) as T;
  }
  return (await mutate<T>(path, init)).data;
}

export interface EntryFilters {
  person?: string;
  place?: string;
  theme?: string;
  /** Restringe a um caderno. */
  notebook_id?: string;
  /** Teto de entradas (o servidor limita a 5000). */
  limit?: number;
  /** Offset da pagina anterior (`next_cursor` da resposta). */
  cursor?: string;
  /** `true` so as arquivadas, `false` so as da lista de trabalho. */
  archived?: boolean;
  /** Deixa os livros fora do escopo do diario. */
  exclude_books?: boolean;
  /** Pede a contagem de palavras por entrada (lista de um livro). */
  include_words?: boolean;
  /** Pede o corpo completo (`text`) e a transcricao (`transcript`) por entrada. */
  include_text?: boolean;
}

/** Campo que briguou quando o servidor recusou a gravacao. */
export type ConflictField = "title" | "recorded_at" | "body";

/** O servidor recusou a gravacao porque o campo ja mudou (409). Nada foi gravado. */
export class ConflictError extends Error {
  readonly fields: ConflictField[];

  constructor(message: string, fields: ConflictField[]) {
    super(message);
    this.name = "ConflictError";
    this.fields = fields;
  }
}

/** `true` quando o erro e um conflito de edicao (409). */
export function isConflict(error: unknown): error is ConflictError {
  return error instanceof ConflictError;
}

function entriesPath(filters?: EntryFilters): string {
  const params = new URLSearchParams();
  if (filters?.person) {
    params.set("person", filters.person);
  }
  if (filters?.place) {
    params.set("place", filters.place);
  }
  if (filters?.theme) {
    params.set("theme", filters.theme);
  }
  if (filters?.notebook_id) {
    params.set("notebook_id", filters.notebook_id);
  }
  if (filters?.limit) {
    params.set("limit", String(filters.limit));
  }
  if (filters?.cursor) {
    params.set("cursor", filters.cursor);
  }
  // Sem filtro o servidor traz as duas listas. O dashboard abre na lista de
  // trabalho; as arquivadas ficam na aba delas.
  if (filters?.archived !== undefined) {
    params.set("archived", filters.archived ? "1" : "0");
  }
  if (filters?.exclude_books) {
    params.set("exclude_books", "1");
  }
  if (filters?.include_words) {
    params.set("include_words", "1");
  }
  if (filters?.include_text) {
    params.set("include_text", "1");
  }
  const query = params.toString();
  return `/entries${query ? `?${query}` : ""}`;
}

/**
 * Todas as paginas com o texto completo, para a analise do dashboard. O
 * `include_text=1` e opt-in: a lista normal continua sem corpo e sem
 * transcricao. O teto de 20 paginas evita um laco se o servidor repetir o
 * cursor.
 */
async function listAllEntriesWithText(filters?: EntryFilters): Promise<EntryWithText[]> {
  const entries: EntryWithText[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const result = await request<{ entries: EntryWithText[]; next_cursor?: string }>(
      entriesPath({ ...filters, limit: 1000, cursor, include_text: true }),
    );
    entries.push(...(result.entries ?? []));
    cursor = result.next_cursor;
    if (!cursor) break;
  }
  return entries;
}

/**
 * Analise do dashboard, calculada neste cliente nos dois modos. Sem token le o
 * cofre do navegador; com token le as entradas com texto do servidor. Cofre
 * vazio devolve `snapshots: []` — a tela so mostra o estado vazio quando nao
 * existe nota nenhuma.
 */
export async function computeWebMetrics(): Promise<MetricsResponse> {
  const now = new Date();
  const deviceId = webDeviceId();

  if (isLocalMode()) {
    const recordings = await listRecordings(false);
    if (recordings.length === 0) return { snapshots: [], schema: 2 };
    return { snapshots: [buildWebSnapshot(recordings, { deviceId, now })], schema: 2 };
  }

  const entries = await listAllEntriesWithText();
  if (entries.length === 0) return { snapshots: [], schema: 2 };
  return {
    snapshots: [buildWebSnapshot(entries.map(recordingFromEntry), { deviceId, now })],
    schema: 2,
  };
}

// analysisMisses remembers entries that answered 404 for analysis in this
// session, so reopening the note does not pay another round-trip for a note
// that has no analysis yet. A new analyze request clears it.
const analysisMisses = new Set<string>();

async function requestAnalysis(id: string): Promise<Analysis> {
  if (analysisMisses.has(id)) {
    throw new ApiError("Sem análise ainda.", 404, "not_found");
  }
  try {
    return await request<Analysis>(`/entries/${id}/analysis`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      analysisMisses.add(id);
    }
    throw err;
  }
}

const remoteApi = {
  listEntries: (filters?: EntryFilters) =>
    request<{ entries: Entry[]; next_cursor?: string }>(entriesPath(filters)),
  /** Todas as paginas, para a lista não parar em silêncio no limite do servidor. */
  listAllEntries: async (filters?: EntryFilters) => {
    const entries: Entry[] = [];
    let cursor: string | undefined;
    // Um teto de seguranca: 20 paginas de 1000 ja cobrem qualquer biblioteca
    // pessoal e evitam um laco infinito se o servidor repetir o cursor.
    for (let page = 0; page < 20; page += 1) {
      const result = await request<{ entries: Entry[]; next_cursor?: string }>(
        entriesPath({ ...filters, limit: 1000, cursor }),
      );
      entries.push(...(result.entries ?? []));
      cursor = result.next_cursor;
      if (!cursor) break;
    }
    return { entries };
  },
  listEntriesCached: (filters?: EntryFilters) => cachedGet<{ entries: Entry[] }>(entriesPath(filters)),
  createEntry: (
    title: string,
    parentId?: string | null,
    notebookId?: string,
    chapterKind?: ChapterKind,
  ) =>
    request<Entry>("/entries", {
      method: "POST",
      body: JSON.stringify({
        title,
        ...(parentId ? { parent_id: parentId } : {}),
        ...(notebookId ? { notebook_id: notebookId } : {}),
        ...(chapterKind ? { chapter_kind: chapterKind } : {}),
      }),
    }),
  /**
   * Cria uma entrada de importacao com id deterministico e a data original.
   * `created` vem do 201; 200 significa que o id ja existia (reimportacao).
   */
  createImportEntry: async (input: {
    id: string;
    title: string;
    notebookId?: string;
    recordedAt?: string;
  }): Promise<{ entry: Entry; created: boolean }> => {
    const { data, status } = await mutate<Entry>("/entries", {
      method: "POST",
      body: JSON.stringify({
        id: input.id,
        title: input.title,
        ...(input.notebookId ? { notebook_id: input.notebookId } : {}),
        ...(input.recordedAt ? { recorded_at: input.recordedAt } : {}),
      }),
    });
    return { entry: data, created: status === 201 };
  },
  getEntry: (id: string) => request<Entry>(`/entries/${id}`),
  /** Última copia em cache da entrada, para a primeira pintura. */
  getEntryCached: (id: string) => cachedGet<Entry>(`/entries/${id}`),
  getTranscript: (id: string) => request<Transcript>(`/entries/${id}/transcript`),
  /** Reescreve uma linha da transcricao; o texto do usuario vence a revisao. */
  updateTranscriptSegment: (entryId: string, attachmentId: string, idx: number, text: string) =>
    request<{ status: string }>(`/entries/${entryId}/transcript/segments/${idx}`, {
      method: "PATCH",
      body: JSON.stringify({ attachment_id: attachmentId, text }),
    }),
  /** Uma pagina de segmentos; usada so ao expandir a transcrição. */
  listSegments: (entryId: string, attachmentId: string, cursor?: string) => {
    const params = new URLSearchParams({ attachment_id: attachmentId, limit: "500" });
    if (cursor) {
      params.set("cursor", cursor);
    }
    return request<{ segments: Segment[]; next_cursor?: string }>(
      `/entries/${entryId}/segments?${params.toString()}`,
    );
  },
  getAnalysis: (id: string) => requestAnalysis(id),
  getAnalysisCached: (id: string) => cachedGet<Analysis>(`/entries/${id}/analysis`),
  /** Esquece o 404 em cache depois de uma análise nova. */
  invalidateAnalysis: (id: string) => {
    analysisMisses.delete(id);
  },
  retranscribe: (id: string) => request<{ status: string }>(`/entries/${id}/retranscribe`, { method: "POST" }),
  cancel: (id: string) =>
    request<{ status: string; cancelled: string[] }>(`/entries/${id}/cancel`, { method: "POST" }),
  analyze: (id: string) => {
    analysisMisses.delete(id);
    return request<{ status: string }>(`/entries/${id}/analyze`, { method: "POST" });
  },
  deleteEntry: (id: string) => request<void>(`/entries/${id}`, { method: "DELETE" }),
  /** Lixeira: entradas apagadas, com `deleted_at`, da mais recente para a mais antiga. */
  listDeletedEntries: async () => {
    const entries: Entry[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      const query = new URLSearchParams({ deleted: "1", limit: "500" });
      if (cursor) query.set("cursor", cursor);
      const result = await request<{ entries: Entry[]; next_cursor?: string }>(`/entries?${query}`);
      entries.push(...(result.entries ?? []));
      cursor = result.next_cursor;
      if (!cursor) break;
    }
    return { entries };
  },
  /** Desfaz a remocao logica. Idempotente. */
  restoreEntry: (id: string) => request<Entry>(`/entries/${id}/restore`, { method: "POST" }),
  /**
   * Atualiza titulo/data/arquivamento com a versao lida de cada campo: o
   * servidor recusa (409) o campo que ja mudou no celular.
   */
  patchEntry: (
    id: string,
    patch: {
      title?: string;
      recorded_at?: string;
      notebook_id?: string;
      archived?: boolean;
      author?: AuthorRole;
      chapter_kind?: ChapterKind;
      chapter_status?: ChapterStatus;
      chapter_goal_words?: number;
      chapter_synopsis?: string;
      chapter_beats?: string;
      chapter_notes?: string;
      summary_detail?: SummaryDetail;
      versions?: { title?: string; recorded_at?: string };
    },
  ) => request<{ status: string; versions: { title?: string; recorded_at?: string } }>(
    `/entries/${id}`,
    { method: "PATCH", body: JSON.stringify(patch) },
  ),
  /**
   * Patch de campo simples da entrada: hoje so o icone do projeto (emoji).
   * O campo entra no backend em lane propria, entao o chamador trata a falha
   * sem quebrar a tela.
   */
  updateEntry: (id: string, patch: { icon?: string }) =>
    request<{ status: string }>(`/entries/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  listNotes: (id: string) => request<{ notes: Note[] }>(`/entries/${id}/notes`),
  listNotesCached: (id: string) => cachedGet<{ notes: Note[] }>(`/entries/${id}/notes`),
  /** Cria a nota a partir do markdown do corpo. `noteId` torna o POST idempotente. */
  createNote: (id: string, title: string, markdown: string, noteId?: string) =>
    request<Note>(`/entries/${id}/notes`, {
      method: "POST",
      body: JSON.stringify({
        ...(noteId ? { id: noteId } : {}),
        title,
        content_markdown: markdown,
      }),
    }),
  /**
   * Grava o corpo em markdown. `baseVersion` e a versao lida: se o corpo ja
   * mudou no celular, o servidor responde 409 sem gravar nada.
   */
  updateNote: (id: string, markdown: string, baseVersion?: string) =>
    request<{ status: string; versions: { body?: string } }>(`/notes/${id}`, {
      method: "PUT",
      body: JSON.stringify({ content_markdown: markdown, base_version: baseVersion ?? "" }),
    }),
  listRevisions: (noteId: string, cursor?: string) => {
    const params = new URLSearchParams({ limit: "50" });
    if (cursor) {
      params.set("cursor", cursor);
    }
    return request<{ revisions: Revision[]; next_cursor?: string }>(`/notes/${noteId}/revisions?${params.toString()}`);
  },
  listTags: () => request<{ tags: Tag[] }>("/tags"),
  listEntryTags: (entryId: string) => request<{ tags: Tag[] }>(`/entries/${entryId}/tags`),
  setEntryTags: (entryId: string, tags: string[]) =>
    request<{ status: string }>(`/entries/${entryId}/tags`, {
      method: "PUT",
      body: JSON.stringify({ tags }),
    }),
  createTag: (name: string, color: string) =>
    request<{ id: string }>("/tags", { method: "POST", body: JSON.stringify({ name, color }) }),
  updateTag: (id: string, patch: { name?: string; color?: string }) =>
    request<{ id: string; name: string; color: string; merged: boolean }>(`/tags/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteTag: (id: string) => request<void>(`/tags/${id}`, { method: "DELETE" }),
  listNotebooks: (includeWords = true) =>
    request<{ notebooks: Notebook[] }>(`/notebooks${includeWords ? "?include_words=1" : ""}`),
  createNotebook: (notebook: {
    id?: string;
    name: string;
    color: string;
    kind?: "notes" | "book";
    subtitle?: string;
    author?: string;
    synopsis?: string;
    language?: string;
    goal_words?: number;
    book_status?: BookStatus;
    page_size?: PageSize;
    page_margin_mm?: number;
    body_px?: number;
    body_leading?: number;
    body_font?: BookFontId;
    daily_goal_words?: number;
    deadline?: string;
  }) => request<Notebook>("/notebooks", { method: "POST", body: JSON.stringify(notebook) }),
  updateNotebook: (
    id: string,
    patch: {
      name?: string;
      color?: string;
      kind?: "notes" | "book";
      subtitle?: string;
      author?: string;
      synopsis?: string;
      language?: string;
      goal_words?: number;
      book_status?: BookStatus;
      page_size?: PageSize;
      page_margin_mm?: number;
      body_px?: number;
      body_leading?: number;
      body_font?: BookFontId;
      daily_goal_words?: number;
      deadline?: string;
      confirm_convert?: boolean;
    },
  ) => request<Notebook>(`/notebooks/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  /** Ritmo do livro: palavras de hoje, janela de dias, meta diaria e prazo. */
  getWritingRhythm: (bookId: string, days = 7) =>
    request<WritingRhythm>(`/notebooks/${bookId}/writing?days=${days}`),
  getCover: async (bookId: string): Promise<Blob> => {
    const response = await fetch(`/api/v1/notebooks/${bookId}/cover`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    if (!response.ok) {
      throw new ApiError("capa indisponivel", response.status, "cover");
    }
    return response.blob();
  },
  uploadCover: async (bookId: string, image: Blob): Promise<void> => {
    const response = await fetch(`/api/v1/notebooks/${bookId}/cover`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${getToken()}`,
        "Content-Type": image.type || "image/jpeg",
      },
      body: image,
    });
    if (!response.ok) {
      throw new ApiError("nao foi possivel salvar a capa", response.status, "cover");
    }
  },
  deleteCover: (bookId: string) =>
    request<void>(`/notebooks/${bookId}/cover`, { method: "DELETE" }),
  /** Entidades que a analise ja encontrou nos capitulos do livro. */
  getBookEntities: (bookId: string) =>
    request<{ entities: BookEntity[] }>(`/notebooks/${bookId}/entities`),
  deleteNotebook: (id: string, options?: { trash?: boolean; confirm?: string }) => {
    const params = new URLSearchParams();
    if (options?.trash) params.set("mode", "trash");
    if (options?.confirm) params.set("confirm", options.confirm);
    const query = params.toString();
    return request<void>(`/notebooks/${id}${query ? `?${query}` : ""}`, { method: "DELETE" });
  },
  /** Reordena e reescreve o tipo/status da lista inteira de capitulos. */
  reorderChapters: (
    notebookId: string,
    chapters: Array<{
      entry_id: string;
      chapter_kind: ChapterKind;
      chapter_status: ChapterStatus;
      position: number;
    }>,
  ) =>
    request<{ status: string }>(`/notebooks/${notebookId}/chapters/order`, {
      method: "PUT",
      body: JSON.stringify({ chapters }),
    }),
  getSettings: () => request<Settings>("/settings"),
  putSettings: (patch: Record<string, unknown>) =>
    request<{ status: string }>("/settings", { method: "PUT", body: JSON.stringify(patch) }),
  /** Projetos do MCP com contagem e estado das sessoes. */
  mcpProjects: () => request<{ projects: McpProject[] }>("/mcp/projects"),
  listModels: () => request<{ models: ModelInfo[] }>("/models"),
  downloadModel: (name: string) =>
    request<{ status: string }>("/models/download", { method: "POST", body: JSON.stringify({ name }) }),
  listAnalyzeModels: () => request<{ models: string[] }>("/analyze/models"),
  /** Estado do runtime local: serviço Ollama ou llama.cpp embutido. */
  getLocalAnalysis: (runtime: "ollama" | "embedded" = "ollama") =>
    request<LocalAnalysis>(`/analyze/local?runtime=${runtime}`),
  /** Um clique: configura o runtime local e baixa o modelo se faltar. */
  setupLocalAnalysis: (runtime: "ollama" | "embedded", model: string) =>
    request<LocalAnalysisSetup>("/analyze/local", {
      method: "POST",
      body: JSON.stringify({ runtime, model }),
    }),
  listEntities: (kind?: string) =>
    request<{
      entities: EntitySummary[];
      /** Grafias que o dono marcou como ele mesmo. */
      owner_aliases?: string[];
      /** Nomes que nunca sao entidade daquele tipo (memoria de curadoria). */
      rejections?: EntityRejection[];
    }>(`/entities${kind ? `?kind=${encodeURIComponent(kind)}` : ""}`),
  getEntity: (kind: string, name: string) =>
    request<EntityDetail>(`/entities/${kind}/${encodeURIComponent(name)}`),
  /** Trechos da transcricao ou do texto que provam a entidade no mapa. */
  getEntityMentions: (kind: string, name: string) =>
    request<{ mentions: EntityMention[] }>(
      `/entities/${kind}/${encodeURIComponent(name)}/mentions`,
    ),
  /** Renomeia pessoa, lugar, tema ou decisao; o nome antigo vira alias. */
  renameEntity: (kind: string, name: string, nextName: string) =>
    request<EntitySummary>(`/entities/${kind}/${encodeURIComponent(name)}`, {
      method: "PATCH",
      body: JSON.stringify({ name: nextName }),
    }),
  /** Troca o icone monocromatico de uma entidade; vazio volta ao do tipo. */
  setEntityIcon: (kind: string, name: string, icon: string) =>
    request<EntitySummary>(`/entities/${kind}/${encodeURIComponent(name)}/icon`, {
      method: "PUT",
      body: JSON.stringify({ icon }),
    }),
  /** Rotulo livre exibido junto do nome (escola, gata); so exibicao. */
  setEntityLabel: (kind: string, name: string, label: string) =>
    request<EntitySummary>(`/entities/${kind}/${encodeURIComponent(name)}/label`, {
      method: "PUT",
      body: JSON.stringify({ label }),
    }),
  /** Troca o tipo; mescla com a entidade destino se ela ja existir e rejeita o tipo antigo. */
  changeEntityKind: (kind: string, name: string, nextKind: string) =>
    request<EntitySummary>(`/entities/${kind}/${encodeURIComponent(name)}/kind`, {
      method: "POST",
      body: JSON.stringify({ kind: nextKind }),
    }),
  /** Apaga entidade, vinculos e aliases, e grava a rejeicao do tipo; o edit_id desfaz tudo. */
  deleteEntity: (kind: string, name: string) =>
    request<{ status: string; edit_id?: string; rejection?: EntityRejection }>(
      `/entities/${kind}/${encodeURIComponent(name)}`,
      { method: "DELETE" },
    ),
  /** Memoria: grava que um nome nunca e entidade de um tipo. */
  addEntityRejection: (kind: string, name: string) =>
    request<{ status: string; rejection?: EntityRejection; edit_id?: string }>("/entity-rejections", {
      method: "POST",
      body: JSON.stringify({ kind, name }),
    }),
  /** Libera o nome: uma analise futura pode extrai-lo de novo. */
  removeEntityRejection: (kind: string, name: string) =>
    request<{ status: string; edit_id?: string }>(
      `/entity-rejections/${kind}/${encodeURIComponent(name)}`,
      { method: "DELETE" },
    ),
  /** "Sou eu": funde a pessoa com o dono e usa o nome das configuracoes. */
  claimSelf: (name: string) =>
    request<{ status: string; owner: string; edit_id?: string }>(
      `/entities/person/${encodeURIComponent(name)}/self`,
      { method: "POST" },
    ),
  /** Desfaz a ultima edicao de entidade (nome, rotulo, tipo, icone, exclusao ou "sou eu"). */
  undoEntityEdit: (id: string) =>
    request<{ status: string; action?: string; label?: string }>(
      `/entities/edits/${encodeURIComponent(id)}/undo`,
      { method: "POST" },
    ),
  getMood: (from?: string, to?: string, excludeBooks = false) => {
    const params = new URLSearchParams();
    if (from) {
      params.set("from", from);
    }
    if (to) {
      params.set("to", to);
    }
    if (excludeBooks) {
      params.set("exclude_books", "1");
    }
    const query = params.toString();
    return request<{ mood: MoodPoint[] }>(`/mood${query ? `?${query}` : ""}`);
  },
  /** Mapa de relacoes: ego de entidades ou uma entidade expandida (`focus`). */
  getGraph: (options: {
    notebookId?: string;
    from?: string;
    to?: string;
    focus?: string;
    excludeBooks?: boolean;
  } = {}) => {
    const params = new URLSearchParams();
    if (options.notebookId) params.set("notebook_id", options.notebookId);
    if (options.from) params.set("from", options.from);
    if (options.to) params.set("to", options.to);
    if (options.focus) params.set("focus", options.focus);
    if (options.excludeBooks) params.set("exclude_books", "1");
    const query = params.toString();
    return request<GraphResponse>(`/graph${query ? `?${query}` : ""}`);
  },
  getMetrics: () => computeWebMetrics(),
  /** Processos concluidos (transcricoes e analises), do mais recente ao antigo. */
  listActivities: () => request<{ activities: Activity[] }>("/activities"),
  listAttachments: (entryId: string) =>
    request<{ attachments: Attachment[] }>(`/entries/${entryId}/attachments`),
  listAttachmentsCached: (entryId: string) =>
    cachedGet<{ attachments: Attachment[] }>(`/entries/${entryId}/attachments`),
  deleteAttachment: (id: string) => request<void>(`/attachments/${id}`, { method: "DELETE" }),
  listLinks: (entryId: string) => request<{ links: Link[] }>(`/entries/${entryId}/links`),
  createLink: (entryId: string, body: { to_entry_id?: string; url?: string; label?: string }) =>
    request<Link>(`/entries/${entryId}/links`, { method: "POST", body: JSON.stringify(body) }),
  deleteLink: (id: string) => request<void>(`/links/${id}`, { method: "DELETE" }),
};

/**
 * Sem token nao existe servidor: a interface fala com o cofre do navegador.
 * As assinaturas sao as mesmas, entao nenhuma tela sabe a diferenca.
 *
 * Em desenvolvimento (`VITE_LOCAL_ONLY=1`) o cofre do navegador vale mesmo
 * com um token guardado: sem isto a tela mostrava as notas do servidor e o
 * cofre do Drive era montado do banco local vazio — tudo "0 gravadas".
 */
export function isLocalMode(): boolean {
  if (import.meta.env.VITE_LOCAL_ONLY === "1") return true;
  // O APK e local-first sempre, mesmo que um token de servidor de um build
  // antigo tenha ficado no armazenamento da mesma origem.
  if (isNativeApp()) return true;
  return !getToken();
}

/** Carrega o construtor do mapa so quando alguem abre o mapa. */
let graphLocalModulo: Promise<typeof import("./local/graphLocal")> | null = null;

function graphLocal(): Promise<typeof import("./local/graphLocal")> {
  graphLocalModulo ??= import("./local/graphLocal");
  return graphLocalModulo;
}

const localApi: Partial<typeof remoteApi> = {
  listEntries: async (filters) => ({ entries: await local.listEntries(filters) }),
  listAllEntries: async (filters) => ({ entries: await local.listEntries(filters) }),
  listEntriesCached: async (filters) => ({ entries: await local.listEntries(filters) }),
  listDeletedEntries: async () => ({ entries: await local.listDeletedEntries() }),
  createEntry: async (title, _parentId, notebookId, chapterKind) =>
    local.createEntry({ title, notebookId, kind: chapterKind }),
  createImportEntry: (input) => importEntryLocally(input),
  getEntry: async (id) => {
    const entry = await local.getEntry(id);
    if (!entry) throw new ApiError("Nota nao encontrada.", 404, "not_found");
    // Os audios moram no IndexedDB; a ficha da nota os recebe aqui, como o
    // servidor faz na resposta de detalhe.
    return { ...entry, audios: await localAudio.entryAudios(id) };
  },
  getEntryCached: async (id) => (await local.getEntry(id)) ?? undefined,
  patchEntry: async (id, patch) => {
    const entry = await local.patchEntry(id, patch as unknown as local.EntryPatch);
    if (!entry) throw new ApiError("Nota nao encontrada.", 404, "not_found");
    return { status: "ok", versions: {} };
  },
  updateEntry: async (id, patch) => {
    await local.patchEntry(id, patch);
    return { status: "ok" };
  },
  deleteEntry: (id) => local.deleteEntry(id),
  restoreEntry: async (id) => {
    const entry = await local.restoreEntry(id);
    if (!entry) throw new ApiError("Nota nao encontrada.", 404, "not_found");
    return entry;
  },
  listNotes: async (id) => ({ notes: await local.listNotes(id) }),
  listNotesCached: async (id) => ({ notes: await local.listNotes(id) }),
  createNote: async (id, title, markdown) => {
    const note = await local.createNote(id, title, markdown);
    if (!note) throw new ApiError("Nota nao encontrada.", 404, "not_found");
    return note;
  },
  updateNote: async (id, markdown) => {
    const note = await local.saveNote(id, markdown);
    if (!note) throw new ApiError("Nota nao encontrada.", 404, "not_found");
    return { status: "ok", versions: { body: note.body_version } };
  },
  listRevisions: async () => ({ revisions: [] }),
  listTags: async () => ({ tags: await local.listTags() }),
  updateTag: async (id, patch) => {
    if (patch.name !== undefined) await local.renameTag(id, patch.name);
    return { id, name: patch.name ?? id, color: patch.color ?? "", merged: false };
  },
  deleteTag: (id) => local.deleteTag(id),
  listEntryTags: async (entryId) => ({
    tags: (await local.entryTags(entryId)).map((name) => ({
      id: name,
      name,
      color: "",
      entry_count: 1,
    })),
  }),
  setEntryTags: async (entryId, tags) => {
    await local.setEntryTags(entryId, tags);
    return { status: "ok" };
  },
  listNotebooks: async () => ({ notebooks: await localBooks.listLocalNotebooks() }),
  createNotebook: (notebook) => localBooks.createLocalNotebook(notebook),
  updateNotebook: (id, patch) => localBooks.updateLocalNotebook(id, patch),
  deleteNotebook: (id) => localBooks.deleteLocalNotebook(id),
  getWritingRhythm: (bookId, days) => localChapters.writingRhythm(bookId, days),
  reorderChapters: async (notebookId, chapters) => {
    await localChapters.reorderChapters(notebookId, chapters);
    return { status: "ok" };
  },
  getCover: (bookId) => localCovers.localCoverBlob(bookId),
  uploadCover: async (bookId, image) => {
    const { updated_at } = await localCovers.saveLocalCover(bookId, image);
    await localBooks.markBookCover(bookId, updated_at);
  },
  deleteCover: async (bookId) => {
    await localCovers.deleteLocalCover(bookId);
    await localBooks.markBookCover(bookId, null);
  },
  listLinks: async (entryId) => ({ links: await localLinks.listLocalLinks(entryId) }),
  createLink: (entryId, body) => localLinks.createLocalLink(entryId, body),
  deleteLink: (id) => localLinks.deleteLocalLink(id),
  getBookEntities: async () => ({ entities: [] }),
  getMetrics: () => computeWebMetrics(),
  getSettings: () => localSettings.loadLocalSettings(),
  putSettings: async (patch) => {
    await localSettings.saveLocalSettings(patch);
    return { status: "ok" };
  },
  // O MCP depende do servidor; no modo local a tela mostra o bloco vazio.
  mcpProjects: async () => ({ projects: [] }),
  listModels: async () => ({ models: localSettings.localWhisperModels() }),
  // Sem servidor o "download" e o Whisper do proprio aparelho; o worker baixa
  // so o transcritor, sem fila e sem instancia.
  downloadModel: async (name) => {
    const { prepareDeviceWhisper } = await import("./lib/deviceWhisper");
    await prepareDeviceWhisper({ modelId: name });
    return { status: "ok" };
  },
  listAnalyzeModels: async () => ({ models: await localSettings.localAnalyzeModels() }),
  getTranscript: async (id) => {
    const transcript = await transcriptOfEntry(id);
    if (!transcript) throw new ApiError("Nota sem transcricao.", 404, "not_found");
    return transcript;
  },
  listSegments: async (id) => ({ segments: await transcriptSegmentsOf(id) }),
  updateTranscriptSegment: async (entryId, _attachmentId, idx, text) => {
    const modulo = await import("./local/transcribe");
    await modulo.updateTranscriptSegment(entryId, idx, text);
    return { status: "ok" };
  },
  // Transcricao no cofre local: no build self-hosted o Whisper roda no proprio
  // aparelho (o runtime do ONNX vem em /ort); sem ele, o texto vai pelo provedor
  // com a chave salva em Configuracoes.
  retranscribe: async (id) => {
    const { deviceTranscriptionAvailable, transcribeEntryOnDevice } = await import(
      "./local/deviceTranscribe"
    );
    if (deviceTranscriptionAvailable()) {
      await transcribeEntryOnDevice(id);
      return { status: "ok" };
    }
    await localProvider.transcribeWithProvider(id);
    return { status: "ok" };
  },
  // Analise sem servidor: o provedor configurado le a nota e o resultado fica
  // no IndexedDB, no mesmo formato que a tela ja desenha.
  analyze: async (id) => {
    await localAnalyze.analyzeEntryLocally(id);
    return { status: "ok" };
  },
  getAnalysis: async (id) => {
    const analysis = await localAnalyze.readLocalAnalysis(id);
    if (!analysis) throw new ApiError("Sem analise ainda.", 404, "not_found");
    return analysis;
  },
  getAnalysisCached: async (id) => (await localAnalyze.readLocalAnalysis(id)) ?? undefined,
  invalidateAnalysis: (id) => {
    void localAnalyze.clearLocalAnalysis(id);
  },
  listAttachments: async (entryId) => ({ attachments: await localFiles.listLocalAttachments(entryId) }),
  listAttachmentsCached: async (entryId) => ({
    attachments: await localFiles.listLocalAttachments(entryId),
  }),
  deleteAttachment: (id) => localFiles.deleteLocalAttachment(id),
  // O grafo do cofre e derivado das analises locais; sem elas o mapa fica
  // vazio, nunca um erro de rede. O import e tardio para a tela de notas nao
  // carregar o construtor do mapa so por abrir.
  getGraph: (
    options: {
      notebookId?: string;
      from?: string;
      to?: string;
      focus?: string;
      excludeBooks?: boolean;
    } = {},
  ) =>
    graphLocal().then((modulo) =>
      modulo.buildLocalGraph({
        notebookId: options.notebookId,
        period: options.from,
        focus: options.focus,
        excludeBooks: options.excludeBooks,
      }),
    ),
  getEntity: async (kind, name) => {
    const detail = await (await graphLocal()).buildLocalEntityDetail(kind as EntityKind, name);
    if (!detail) throw new ApiError("Entidade nao encontrada.", 404, "not_found");
    return detail;
  },
  getEntityMentions: async (kind, name) => ({
    mentions: await (await graphLocal()).buildLocalEntityMentions(kind as EntityKind, name),
  }),
  getMood: async () => ({ mood: [] }),
  listActivities: async () => ({ activities: [] }),
  getLocalAnalysis: async (runtime = "ollama") => ({
    runtime,
    available: false,
    base_url: "",
    models: [],
    model: "",
  }),
};

/**
 * Leitura da transcricao ja gravada no cofre, sem carregar o motor de
 * inferencia (que fica fora do pacote).
 */
async function transcriptOfEntry(id: string) {
  const { transcriptOf } = await import("./local/transcribe");
  return transcriptOf(id);
}

async function transcriptSegmentsOf(id: string) {
  const { segmentsOf } = await import("./local/transcribe");
  return segmentsOf(id);
}

/** Metodo que so existe com instancia conectada. */
function semServidor(): Promise<never> {
  return Promise.reject(new ApiError("Disponivel apenas com uma instancia.", 503, "no_server"));
}

/**
 * O roteamento acontece no acesso, nao no boot: entrar com token no meio da
 * sessao volta a falar com o servidor sem recarregar a pagina.
 */
export const api: typeof remoteApi = new Proxy(remoteApi, {
  get(target, prop, receiver) {
    if (isLocalMode() && typeof prop === "string") {
      const localFn = localApi[prop as keyof typeof localApi];
      if (localFn) return localFn;
      // Sem servidor, o resto falha com mensagem clara em vez de buscar HTML.
      return semServidor;
    }
    return Reflect.get(target, prop, receiver);
  },
});

// audioUrl builds a playable URL for the decrypted original audio. The token
// goes in the query because an <audio> element cannot set headers.
export function audioUrl(entryId: string): string {
  return `/api/v1/entries/${entryId}/audio?token=${encodeURIComponent(getToken())}`;
}

export function attachmentUrl(id: string): string {
  if (isLocalMode()) return localFiles.localAttachmentUrl(id);
  return `/api/v1/attachments/${id}?token=${encodeURIComponent(getToken())}`;
}

/** URL da capa do livro; a versao evita reaproveitar a imagem antiga. */
export function coverUrl(bookId: string, version?: string | null): string {
  if (isLocalMode()) return localCovers.localCoverUrl(bookId, version);
  const params = new URLSearchParams({ token: getToken() });
  if (version) params.set("v", version);
  return `/api/v1/notebooks/${bookId}/cover?${params.toString()}`;
}

/** Converte o blob da capa para data URL, para a previa e a impressao. */
export function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// uploadAttachment stores an image attached to an entry. Photos are shrunk in
// the browser first: the server has no thumbnail pipeline, so the stored bytes
// are what every note open has to decrypt.
export async function uploadAttachment(entryId: string, file: File): Promise<Attachment> {
  const upload = await shrinkImage(file);
  if (isLocalMode()) {
    // Sem servidor, o byte fica no IndexedDB; o markdown guarda o mesmo
    // `attachment:<id>` que o ambiente servidor usaria.
    return localFiles.saveLocalAttachment(entryId, upload);
  }
  const res = await fetch(`/api/v1/entries/${entryId}/attachments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getToken()}`,
      "Content-Type": upload.type || "application/octet-stream",
    },
    body: upload,
  });
  const text = await res.text();
  const body = parseResponseBody<{ error?: { message?: string; code?: string } } & Attachment>(text);
  if (!res.ok) {
    throw new ApiError(body?.error?.message ?? res.statusText, res.status, body?.error?.code);
  }
  return body as Attachment;
}

async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// uploadFile performs a resumable upload: create, PUT chunks by offset, complete.
// When entryId is given the audio is added to that entry instead of creating a
// new one.
export interface UploadFileOptions {
  /**
   * O cliente se responsabiliza pela transcricao (roda no aparelho); o servidor
   * nao enfileira transcribe no complete. O texto chega depois pelo PUT da
   * transcricao.
   */
  localTranscribe?: boolean;
}

export async function uploadFile(
  file: File,
  onProgress?: (sent: number, total: number) => void,
  entryId?: string,
  options: UploadFileOptions = {},
): Promise<{ entry_id: string; attachment_id: string }> {
  // Sem servidor, o audio nao viaja: ele vira anexo do cofre do navegador e a
  // nota nasce aqui mesmo.
  if (isLocalMode()) {
    return localAudio.uploadLocalAudio(file, { onProgress, entryId });
  }
  const buffer = await file.arrayBuffer();
  const sha256 = await sha256Hex(buffer);
  const start = await request<{ id: string }>("/uploads", {
    method: "POST",
    body: JSON.stringify({
      filename: file.name,
      content_type: file.type || "application/octet-stream",
      size_bytes: file.size,
      sha256,
      ...(entryId ? { entry_id: entryId } : {}),
      ...(options.localTranscribe ? { local_transcribe: true } : {}),
    }),
  });

  const chunkSize = 4 * 1024 * 1024;
  let offset = 0;
  while (offset < file.size) {
    const chunk = file.slice(offset, offset + chunkSize);
    const res = await fetch(`/api/v1/uploads/${start.id}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${getToken()}`,
        "X-Upload-Offset": String(offset),
      },
      body: chunk,
    });
    if (res.status === 409) {
      // O servidor responde o offset que ja recebeu; retomar dali e o ponto do
      // upload resumivel. So aceite um offset que avance, para nao repetir o
      // mesmo trecho para sempre.
      const body = parseResponseBody<{ offset?: number }>(await res.text());
      if (typeof body.offset === "number" && body.offset > offset) {
        offset = body.offset;
        onProgress?.(offset, file.size);
        continue;
      }
      throw new ApiError("falha ao enviar o audio", res.status);
    }
    if (!res.ok) {
      throw new ApiError("falha ao enviar o audio", res.status);
    }
    const body = parseResponseBody<{ offset?: number }>(await res.text());
    if (typeof body.offset !== "number" || body.offset <= offset) {
      throw new ApiError("offset inválido no upload", res.status, "invalid_offset");
    }
    offset = body.offset;
    onProgress?.(offset, file.size);
  }

  return request<{ entry_id: string; attachment_id: string }>(`/uploads/${start.id}/complete`, { method: "POST" });
}
