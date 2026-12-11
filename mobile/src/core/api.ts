/**
 * Cliente HTTP do servidor dyarium. O `fetch` e injetado para permitir testes
 * com um transporte falso. Nao ha estado aqui: cada chamada e independente.
 */

import type { BookStatus } from './notebooks';
import type {
  AuthorRole, ConflictField, ServerAudio, ServerConfig, TranscriptSegment } from './types';
import { entityNameKey, type EntityRejection } from './entities';

export type { ConflictField, ServerAudio, TranscriptSegment, EntityRejection };

/**
 * Nome do aparelho anexado a toda requisicao autenticada (`X-Origin-Instance`).
 * E o que deixa o servidor registrar que a nota nasceu no app. Proveniencia
 * apenas: nao muda permissao nem impede editar a nota em nenhum ambiente.
 */
let clientOrigin = '';

export function setClientOrigin(value: string): void {
  clientOrigin = value.trim();
}

export interface HttpResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  /** Cabecalhos, quando o transporte expoe (usado para ETag). */
  headers?: { get(name: string): string | null };
}

export interface RequestInitLike {
  method?: string;
  headers?: Record<string, string>;
  body?: Uint8Array | string;
}

export type FetchLike = (input: string, init?: RequestInitLike) => Promise<HttpResponse>;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly offset?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface CreateUploadBody {
  client_key: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  duration_seconds?: number;
  sha256?: string;
  title?: string;
  recorded_at?: string;
  /** Hora de criacao/importacao original da nota; imutavel no servidor. */
  created_at?: string;
  /** Origem: `share` para audio importado. */
  source?: 'upload' | 'share';
  /**
   * O cliente se responsabiliza pela transcricao (transcreve no aparelho ou
   * deixa a etapa desligada): o servidor nao enfileira nada.
   */
  local_transcribe?: boolean;
  /** O cliente se responsabiliza pela analise: o servidor nao enfileira. */
  local_analysis?: boolean;
  /** Quando presente, adiciona o audio a uma entrada existente. */
  entry_id?: string;
  /** Papel do autor escolhido na nota (self/other/mixed); vazio segue o padrao. */
  author?: AuthorRole;
}

export interface PutTranscriptBody {
  attachment_id?: string;
  language?: string;
  text: string;
  segments: TranscriptSegment[];
}

export interface PutTranscriptRevisionsBody {
  attachment_id?: string;
  model: string;
  prompt_version: number;
  literal: boolean;
  comprehension: number;
  /** Trechos que o modelo nao conseguiu revisar; o painel mostra o numero. */
  rejected?: number;
  /** Indice do primeiro trecho que a passada ainda nao alcancou. */
  reviewed_through?: number;
  segments: { idx: number; text: string }[];
}

export interface CreateTextEntryBody {
  /** Id temporal do app (ULID): o servidor usa-o para a nota manter a posicao. */
  id?: string;
  title: string;
  /** Data do evento; vira `recorded_at` da entrada. */
  recorded_at?: string;
  /** Hora de criacao/importacao original; o servidor nao a muda depois. */
  created_at?: string;
  notebook_id?: string;
  /** Papel do autor escolhido na nota; vazio segue o padrao do app. */
  author?: AuthorRole;
}

export interface CreateTextEntryResponse {
  /** Id da entrada no servidor (o mesmo id temporal enviado pelo app). */
  id: string;
  status?: string;
  /** true quando o servidor encontrou um conteudo identico (dedupe). */
  duplicate?: boolean;
}

export interface UpdateEntryBody {
  title?: string;
  recorded_at?: string;
  /** Move a nota de caderno (ultima gravacao vence). */
  notebook_id?: string;
  /** Arquivada: sai da lista de trabalho sem apagar. */
  archived?: boolean;
  /** Papel do autor da nota (ultima gravacao vence). */
  author?: AuthorRole;
  /** Detalhe do resumo automatico do projeto. */
  summary_detail?: 'concise' | 'full';
  /** Icone de pagina da entrada (emoji ou texto curto); vazio limpa. */
  icon?: string;
  /* Planejamento do capitulo (modo escritor). */
  chapter_kind?: 'chapter' | 'part' | 'front' | 'back' | '';
  chapter_position?: number;
  chapter_status?: 'draft' | 'revising' | 'done' | '';
  chapter_goal_words?: number;
  chapter_synopsis?: string;
  chapter_beats?: string;
  chapter_notes?: string;
  /** Versoes lidas pelo cliente: o servidor recusa o campo que ja mudou. */
  versions?: {
    title?: string;
    recorded_at?: string;
  };
}

/** Versoes devolvidas pelo servidor depois de gravar um campo. */
export interface FieldVersions {
  title: string;
  recorded_at: string;
}

/**
 * O servidor recusou a gravacao porque o campo ja mudou depois que o app leu
 * (409). Traz quais campos brigaram; **nada foi gravado**.
 */
export class ConflictError extends ApiError {
  readonly fields: ConflictField[];
  /** Versoes atuais do servidor para os campos que brigaram. */
  readonly versions: Record<string, string>;
  constructor(
    status: number,
    code: string,
    message: string,
    fields: ConflictField[],
    versions: Record<string, string> = {},
  ) {
    super(status, code, message);
    this.name = 'ConflictError';
    this.fields = fields;
    this.versions = versions;
  }
}

/** Campos em conflito e versoes atuais do servidor, na resposta de um 409. */
interface ConflictBody {
  conflict?: ConflictField[];
  versions?: Record<string, string>;
}

/** Corpo de erro lido uma unica vez; o `text()` da Response nao pode repetir. */
interface ParsedError {
  error: ApiError;
  body: Record<string, unknown>;
}

export interface CreateUploadResponse {
  id: string;
  offset: number;
  expires_at: string;
}

export interface PutChunkResponse {
  id: string;
  offset: number;
  received_bytes: number;
}

export interface GetUploadResponse {
  id: string;
  status: string;
  offset: number;
  size_bytes: number;
  expires_at: string;
}

export interface CompleteUploadResponse {
  entry_id: string;
  /** Id do audio original criado/reaproveitado no servidor. */
  attachment_id?: string;
  status: string;
  /** true quando o servidor encontrou um audio identico (dedupe). */
  duplicate?: boolean;
}

/**
 * Configuracao da instancia como o app a le. Segredo nunca vem: cada chave vira
 * um booleano `*_set`.
 */
export interface ServerSettings {
  owner_name: string;
  all_notes_mine: boolean;
  trim_silence: boolean;
  whisper_model: string;
  whisper_language: string;
  transcribe_provider: string;
  deepgram_model: string;
  deepgram_api_key_set: boolean;
  analyze_enabled: boolean;
  analyze_provider: string;
  analyze_local_runtime: string;
  analyze_base_url: string;
  analyze_model: string;
  analyze_api_key_set: boolean;
  analysis_themes: string;
  review_enabled: boolean;
  literal_transcript: boolean;
}

export interface TranscriptResponse {
  model: string;
  language: string;
  /** Texto visivel: o revisado quando existe, o cru do whisper quando nao. */
  text: string;
  /** Texto cru do whisper, preservado mesmo quando ha revisao. */
  raw_text?: string;
  trim_silence?: boolean;
  duration_seconds?: number;
  segments: TranscriptSegment[];
  /** Revisao ja aplicada no servidor, quando houver. */
  revised?: boolean;
  revised_model?: string;
  revised_prompt_version?: number;
  revised_literal?: boolean;
  revised_comprehension?: number;
  /** Trechos sem revisao porque o modelo nao conseguiu responder. */
  revised_rejected?: number;
  /** Trechos que a passada ainda nao alcancou; 0 quando terminou. */
  revised_pending?: number;
  /** Indice do primeiro trecho que a passada ainda nao alcancou. */
  revised_through?: number;
  /** A passada chegou ao fim (mesmo com recusas no caminho). */
  revised_finished?: boolean;
}

export interface VersionResponse {
  version: string;
  commit: string;
  built_at: string;
  /** Identidade estavel do ambiente; ausente em servidor antigo. */
  instance_id?: string;
  /** Major do contrato de sync falado pelo servidor. */
  sync_contract?: string;
}

/**
 * Uma linha do manifesto de sync: identidade, ordem, versoes e o que o outro
 * ambiente precisa para decidir o que baixar. O corpo e a transcricao nao vem
 * aqui; vem pelos endpoints normais quando o hash/versao difere.
 */
export interface SyncManifestEntry {
  id: string;
  kind: 'entry' | 'notebook';
  title?: string;
  created_at: string;
  updated_at: string;
  recorded_at?: string | null;
  deleted_at?: string | null;
  content_type?: string;
  source?: string;
  notebook_id?: string;
  archived?: boolean;
  author?: AuthorRole;
  summary_detail?: 'concise' | 'full';
  /** Icone de pagina da entrada (emoji ou texto curto); vazio usa o fallback. */
  icon?: string;
  versions?: { title?: string; recorded_at?: string; body?: string };
  body_hash?: string;
  primary_attachment_id?: string;
  attachment_ids?: string[];
  transcript_at?: string;
  analysis_at?: string;
  tags?: string[];
  /** Quem criou a nota: `device` ou `server`. Proveniencia, nao permissao. */
  origin_kind?: 'device' | 'server' | '';
  origin_instance?: string;
  /* Estrutura do livro: vazios numa nota comum. */
  chapter_kind?: 'chapter' | 'part' | 'front' | 'back' | '';
  chapter_position?: number;
  chapter_status?: 'draft' | 'revising' | 'done' | '';
  chapter_goal_words?: number;
  chapter_synopsis?: string;
  chapter_beats?: string;
  chapter_notes?: string;
  word_count?: number;
}

/** Manifesto paginado de um tipo de objeto em um ambiente. */
export interface SyncManifestResponse {
  contract: string;
  instance_id: string;
  kind: string;
  items: SyncManifestEntry[];
  deleted?: SyncManifestEntry[];
  complete: boolean;
  next_cursor?: string;
}

/** Envelope do snapshot de metricas enviado ao servidor. */
/** Agregado de execucoes de analise exposto pelo servidor (snake_case). */
export interface ServerAnalysisRunTotals {
  runs: number;
  ok: number;
  failed: number;
  fallback: number;
  success_rate: number;
  simplified_rate: number;
  avg_duration_ms: number;
  tokens_per_second: number;
}

export interface ServerAnalysisRunModel extends ServerAnalysisRunTotals {
  runtime: string;
  provider: string;
  model: string;
}

export interface ServerAnalysisRunsSummary {
  days: number;
  since: string;
  totals: ServerAnalysisRunTotals;
  models: ServerAnalysisRunModel[];
}

export interface MetricsUpload {
  device_id: string;
  device_name: string;
  schema: number;
  generated_at: string;
  /**
   * Secoes do documento, versionadas em docs/api.md: `writing` e `history` no
   * schema 1; `streak`, `windows` e `history` no schema 2.
   */
  [key: string]: unknown;
}

/** Entrada do servidor (resumo da lista). */
/** Tipo de entidade do mapa e da biblioteca. */
export type EntityKind = 'person' | 'place' | 'theme' | 'decision';

/** No do mapa de relacoes. `note` so aparece no modo foco. */
export interface GraphNode {
  id: string;
  kind: 'user' | EntityKind | 'note';
  label: string;
  /** Icone monocromatico escolhido no dashboard; vazio usa o do tipo. */
  icon?: string;
  mentions: number;
  notes: number;
  sentiment?: number;
  last_seen?: string | null;
  date?: string | null;
  author?: AuthorRole;
}

export interface GraphEdge {
  source: string;
  target: string;
  kind: 'relation' | 'cooccurrence' | 'mention';
  weight: number;
}

export interface GraphResponse {
  center: GraphNode;
  nodes: GraphNode[];
  edges: GraphEdge[];
  total_nodes: number;
  total_edges: number;
  truncated: boolean;
}

/** Pessoa, lugar, tema ou decisao agregada pelo servidor. */
export interface EntitySummary {
  id?: string;
  kind: EntityKind;
  name: string;
  /** Rotulo livre de exibicao (escola, gata, personagem); so exibicao. */
  label?: string;
  /** Icone monocromatico; vazio segue o do tipo. */
  icon?: string;
  entries: number;
  mentions: number;
  sentiment: number;
  last_seen: string | null;
  /** Relogio do servidor para nome/icone/"sou eu"; ausente em versao antiga. */
  updated_at?: string | null;
  /** Grafias antigas que ainda resolvem para esta entidade. */
  aliases?: string[];
}

export interface EntityEntry {
  id: string;
  title: string;
  date: string | null;
  count: number;
}

export interface EntityDetail extends EntitySummary {
  entry_list: EntityEntry[];
}

/** Resposta das rotas que gravam rejeicao (excluir entidade, rejeitar nome). */
export interface EntityRejectionResult {
  status: string;
  rejection?: EntityRejection;
  edit_id?: string;
}

export interface ServerEntry {
  id: string;
  title: string;
  status: string;
  source: string;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  duration_seconds: number;
  recorded_at: string | null;
  created_at: string;
  updated_at: string;
  /** Caderno que possui a nota. */
  notebook_id?: string;
  /** Tags da nota (nomes), quando houver. */
  tags?: string[];
  /** Nota arquivada: sai da lista de trabalho sem ser apagada. */
  archived?: boolean;
  /** Papel do autor da nota; vazio segue o padrao do app. */
  author?: AuthorRole;
  /** Detalhe do resumo automatico do projeto. */
  summary_detail?: 'concise' | 'full';
  /** Icone de pagina da entrada (emoji ou texto curto); vazio usa o fallback. */
  icon?: string;
  /** Pilha de audios (so no detalhe da entrada), cada um com sua transcricao. */
  audios?: ServerAudio[];
  /** Primeiro audio original da entrada (a listagem traz so o id, nao a pilha). */
  primary_attachment_id?: string;
  /** Versao de cada campo (o servidor devolve tambem a do corpo). */
  versions?: { title?: string; recorded_at?: string; body?: string };
  /** Presente apenas na listagem da lixeira (`?deleted=1`). */
  deleted_at?: string | null;
  /** Tombstone cujo conteudo ja foi purgado; nao pode ser restaurado. */
  purged?: boolean;
  /** Quem criou a nota: `device` (o app) ou `server` (o ambiente). */
  origin_kind?: 'device' | 'server' | '';
  origin_instance?: string;
  /**
   * Quando a analise mais nova foi gravada no servidor. E o sinal de
   * atualizacao: o app busca a analise uma vez quando este valor muda.
   */
  analysis_at?: string;
  /** O mesmo sinal para a transcricao (inclusive uma revisao feita no servidor). */
  transcript_at?: string;
  /* Estrutura do livro: vazios numa nota comum. */
  chapter_kind?: 'chapter' | 'part' | 'front' | 'back' | '';
  chapter_position?: number;
  chapter_status?: 'draft' | 'revising' | 'done' | '';
  chapter_goal_words?: number;
  chapter_synopsis?: string;
  chapter_beats?: string;
  chapter_notes?: string;
  word_count?: number;
}

export interface AnalysisTheme {
  name: string;
  confidence: number;
}

export interface AnalysisMoment {
  start_ms: number;
  text: string;
}

export interface ServerAnalysis {
  /** Quem produziu: aparelho, este servidor ou um provedor de terceiro. */
  origin?: 'app' | 'server' | 'api';
  model: string;
  sentiment: number;
  sentiment_label?: string;
  emotions: Record<string, number> | null;
  people: string[] | null;
  places: string[] | null;
  /** Pessoas com a contagem de mencoes (o servidor devolve em `people_detail`). */
  people_detail?: AnalysisPersonDetail[] | null;
  places_detail?: AnalysisPlaceDetail[] | null;
  summary: string;
  /** Leitura curta da IA: o que o texto revela, no maximo duas frases. */
  reading?: string | null;
  /** Analise secao por secao (titulos do texto e a transcricao). */
  sections?: ServerAnalysisSection[] | null;
  /** Compreensao logica (0 a 100); -1 ou ausente quando nao medida. */
  comprehension?: number;
  comprehension_source?: string;
  /** Series de fala por 100 palavras do texto cru. */
  stutter_rate?: number;
  hesitation_rate?: number;
  revised_segments?: number;
  /** Campos ricos, quando a analise foi feita com o pipeline novo. */
  themes?: AnalysisTheme[] | null;
  key_moments?: AnalysisMoment[] | null;
  questions?: string[] | null;
  decisions?: string[] | null;
  /** Tarefas, ideias e acontecimentos objetivos extraidos por bloco. */
  tasks?: string[] | null;
  ideas?: string[] | null;
  events?: string[] | null;
  /** Percepcoes que mudam o entendimento do autor. */
  epiphanies?: string[] | null;
  /** Versao do contrato do documento; 2 e o contrato por bloco. */
  schema_version?: number;
  /** Versao do prompt do bloco que produziu uma analise local. */
  prompt_version?: number;
  /** De onde veio a frase: do modelo ou derivada dos campos pelo codigo. */
  sentence_source?: 'model' | 'derived';
  /** Cobertura da leitura por bloco. */
  coverage?: AnalysisCoverage | null;
}

export interface AnalysisPersonDetail {
  name: string;
  count?: number;
  relation?: string;
  sentiment?: number;
}

export interface AnalysisPlaceDetail {
  name: string;
  count?: number;
}

export interface AnalysisCoverage {
  blocks_read: number;
  blocks_total: number;
  chars_read?: number;
  chars_total?: number;
  /** Duracao de audio coberta pela transcricao lida, em ms. */
  audio_ms?: number;
  partial?: boolean;
}

export interface ServerAnalysisSection {
  heading: string;
  /** "text" para uma secao escrita, "transcript" para a fala. */
  kind: string;
  reading?: string;
  summary?: string;
  sentiment?: { score: number; label: string };
}

export interface ServerTag {
  id: string;
  name: string;
  color: string;
  entry_count: number;
}

export interface ServerNotebook {
  id: string;
  name: string;
  color: string;
  is_default: boolean;
  kind?: 'notes' | 'book' | 'mcp';
  /* Metadados do livro; vazios num caderno comum. */
  subtitle?: string;
  author?: string;
  synopsis?: string;
  language?: string;
  goal_words?: number;
  book_status?: BookStatus;
  page_size?: string;
  page_margin_mm?: number;
  body_px?: number;
  body_leading?: number;
  body_font?: string;
  daily_goal_words?: number;
  deadline?: string;
  has_cover?: boolean;
  cover_updated_at?: string | null;
  /** Contagem de capitulos vivos e soma de palavras (so em livros). */
  chapter_count?: number;
  words?: number;
  entry_count: number;
  last_entry_at?: string;
  created_at: string;
  updated_at: string;
}

/** Metadados do livro aceitos ao criar/atualizar um caderno. */
export interface NotebookBookFields {
  subtitle?: string;
  author?: string;
  synopsis?: string;
  language?: string;
  goal_words?: number;
  book_status?: BookStatus;
  page_size?: string;
  page_margin_mm?: number;
  body_px?: number;
  body_leading?: number;
  body_font?: string;
  daily_goal_words?: number;
  deadline?: string;
}

export interface CreateNotebookInput extends NotebookBookFields {
  id?: string;
  name: string;
  color: string;
  kind?: 'notes' | 'book';
}

export interface UpdateNotebookInput extends NotebookBookFields {
  name?: string;
  color?: string;
  kind?: 'notes' | 'book';
}

/** Nota (corpo rico) de uma entrada. `document` e o JSON de blocos do BlockNote. */
export interface ServerNote {
  id: string;
  entry_id: string;
  title: string;
  /** Corpo em markdown (formato canonico dos dois lados). */
  content_markdown?: string;
  /** Versao do corpo (para o conflito ser detectado). */
  body_version?: string;
  created_at: string;
  updated_at: string;
}

/** Anexo de uma entrada (imagem anexada a nota). */
export interface ServerAttachment {
  id: string;
  entry_id: string;
  kind: string;
  content_type: string;
  size_bytes: number;
  sha256?: string;
  created_at: string;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

/** Remove chaves indefinidas: o corpo carrega so o que o chamador definiu. */
function omitUndefined(value: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item !== undefined) out[key] = item;
  }
  return out;
}

function isEntityKindValue(value: unknown): value is EntityKind {
  return value === 'person' || value === 'place' || value === 'theme' || value === 'decision';
}

/** Le a memoria de rejeicoes do catalogo, aceitando a forma snake_case. */
function parseEntityRejection(value: unknown): EntityRejection | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!isEntityKindValue(record.kind)) return null;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  if (name === '') return null;
  const nameKey =
    typeof record.name_key === 'string' && record.name_key.trim() !== ''
      ? record.name_key.trim()
      : entityNameKey(name);
  const updatedAt = typeof record.updated_at === 'string' ? record.updated_at : '';
  return { kind: record.kind, name, nameKey, updatedAt };
}

function parseEntityRejections(value: unknown): EntityRejection[] {
  if (!Array.isArray(value)) return [];
  const out: EntityRejection[] = [];
  for (const item of value) {
    const rejection = parseEntityRejection(item);
    if (rejection) out.push(rejection);
  }
  return out;
}

export class DyariumApi {
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(
    config: ServerConfig,
    private readonly fetchImpl: FetchLike,
  ) {
    this.baseUrl = normalizeBaseUrl(config.baseUrl);
    this.token = config.token;
  }

  private url(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      ...(clientOrigin ? { 'X-Origin-Instance': clientOrigin } : {}),
      ...extra,
    };
  }

  private async readError(res: HttpResponse): Promise<ParsedError> {
    let code = 'http_error';
    let message = `HTTP ${res.status}`;
    let offset: number | undefined;
    let body: Record<string, unknown> = {};
    try {
      const raw = await res.text();
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
      const envelope = body.error;
      if (envelope && typeof envelope === 'object') {
        const detail = envelope as { code?: unknown; message?: unknown };
        if (detail.code) code = String(detail.code);
        if (detail.message) message = String(detail.message);
      }
      if (typeof body.offset === 'number') offset = body.offset;
    } catch {
      // corpo nao-JSON: mantem a mensagem generica
    }
    return { error: new ApiError(res.status, code, message, offset), body };
  }

  private async parseError(res: HttpResponse): Promise<ApiError> {
    return (await this.readError(res)).error;
  }

  /** Health check publico (sem autenticacao). */
  async healthz(): Promise<{ status: string; version: string }> {
    const res = await this.fetchImpl(this.url('/healthz'), { method: 'GET' });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /** Valida o token e a versao do servidor. */
  async version(): Promise<VersionResponse> {
    const res = await this.fetchImpl(this.url('/api/v1/version'), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /**
   * Manifesto de um tipo de objeto do ambiente: o que existe, com que versao e
   * o que foi apagado. E a base da reconciliacao por uniao; o conteudo so e
   * buscado quando o hash/versao realmente difere.
   */
  async syncManifest(
    kind: 'entries' | 'deleted' | 'notebooks',
    limit = 500,
    cursor?: string,
  ): Promise<SyncManifestResponse> {
    const params = new URLSearchParams({ kind, limit: String(limit) });
    if (cursor) params.set('cursor', cursor);
    const res = await this.fetchImpl(this.url(`/api/v1/sync/manifest?${params}`), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /** Configuracao de autor da instancia (nome do dono e padrao das notas). */
  async getAuthorSettings(): Promise<{ owner_name: string; all_notes_mine: boolean }> {
    const settings = await this.getSettings();
    return {
      owner_name: settings.owner_name ?? '',
      // Chave ausente numa instancia nova significa o padrao ligado.
      all_notes_mine: settings.all_notes_mine !== false,
    };
  }

  /**
   * Configuracao da instancia. As chaves nunca vem no corpo: o servidor so diz
   * se cada uma esta definida (`deepgram_api_key_set`, `analyze_api_key_set`).
   */
  async getSettings(): Promise<ServerSettings> {
    const res = await this.fetchImpl(this.url('/api/v1/settings'), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    const parsed = JSON.parse(await res.text()) as Record<string, unknown>;
    const text = (key: string) => (typeof parsed[key] === 'string' ? (parsed[key] as string) : '');
    const bool = (key: string) => parsed[key] === true;
    return {
      owner_name: text('owner_name'),
      all_notes_mine: parsed.all_notes_mine !== false,
      trim_silence: bool('trim_silence'),
      whisper_model: text('whisper_model'),
      whisper_language: text('whisper_language'),
      transcribe_provider: text('transcribe_provider') || 'whisper',
      deepgram_model: text('deepgram_model') || 'nova-2',
      deepgram_api_key_set: bool('deepgram_api_key_set'),
      analyze_enabled: bool('analyze_enabled'),
      analyze_provider: text('analyze_provider'),
      analyze_local_runtime: text('analyze_local_runtime'),
      analyze_base_url: text('analyze_base_url'),
      analyze_model: text('analyze_model'),
      analyze_api_key_set: bool('analyze_api_key_set'),
      analysis_themes: text('analysis_themes'),
      review_enabled: bool('review_enabled'),
      literal_transcript: bool('literal_transcript'),
    };
  }

  /** Grava a configuracao da instancia; chaves vao em texto e nunca voltam. */
  async putSettings(body: Record<string, unknown>): Promise<void> {
    const res = await this.fetchImpl(this.url('/api/v1/settings'), {
      method: 'PUT',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await this.parseError(res);
  }

  /**
   * Pede ao servidor uma transcricao nova para a entrada. Usado quando o
   * usuario escolhe o servidor depois que o audio ja subiu com a transcricao
   * marcada como responsabilidade do aparelho.
   */
  async retranscribe(entryId: string): Promise<{ status: string }> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${entryId}/retranscribe`), {
      method: 'POST',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /**
   * Mapa de relacoes (o dashboard desenha hoje; o app usa o mesmo contrato).
   * Sem `focus`, devolve o ego de entidades centrado no dono. O app ainda nao
   * tem a tela, mas o cliente ja fala o mesmo formato.
   */
  async getGraph(options: {
    notebookId?: string;
    from?: string;
    to?: string;
    focus?: string;
  } = {}): Promise<GraphResponse> {
    // Hermes nao traz URLSearchParams completo; montar a query a mao e seguro.
    const params: string[] = [];
    if (options.notebookId) params.push(`notebook_id=${encodeURIComponent(options.notebookId)}`);
    if (options.from) params.push(`from=${encodeURIComponent(options.from)}`);
    if (options.to) params.push(`to=${encodeURIComponent(options.to)}`);
    if (options.focus) params.push(`focus=${encodeURIComponent(options.focus)}`);
    const query = params.join('&');
    const res = await this.fetchImpl(this.url(`/api/v1/graph${query ? `?${query}` : ''}`), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text()) as GraphResponse;
  }

  /**
   * Entidades do mapa. O app ainda nao tem a tela, mas o contrato e o mesmo do
   * dashboard: mesma entidade, mesmos aliases, mesmo icone.
   */
  async listEntities(kind?: EntityKind): Promise<EntitySummary[]> {
    return (await this.getEntityCatalog(kind)).entities;
  }

  /**
   * Catalogo completo: entidades, as grafias "sou eu" e a memoria de rejeicoes.
   * O app usa as tres coisas juntas para nao mostrar como pessoa quem o painel
   * fundiu no dono e para filtrar a extracao com a mesma curadoria.
   */
  async getEntityCatalog(kind?: EntityKind): Promise<{
    entities: EntitySummary[];
    ownerAliases: string[];
    rejections: EntityRejection[];
  }> {
    const query = kind ? `?kind=${encodeURIComponent(kind)}` : '';
    const res = await this.fetchImpl(this.url(`/api/v1/entities${query}`), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    const parsed = JSON.parse(await res.text()) as {
      entities?: EntitySummary[];
      owner_aliases?: unknown;
      rejections?: unknown;
    };
    const ownerAliases = Array.isArray(parsed.owner_aliases)
      ? parsed.owner_aliases.filter((value): value is string => typeof value === 'string')
      : [];
    return {
      entities: parsed.entities ?? [],
      ownerAliases,
      rejections: parseEntityRejections(parsed.rejections),
    };
  }

  async getEntity(kind: EntityKind, name: string): Promise<EntityDetail> {
    const res = await this.fetchImpl(
      this.url(`/api/v1/entities/${kind}/${encodeURIComponent(name)}`),
      { method: 'GET', headers: this.authHeaders() },
    );
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text()) as EntityDetail;
  }

  /** Renomeia; se o nome ja existe no mesmo tipo, as duas entidades mesclam. */
  async renameEntity(kind: EntityKind, name: string, nextName: string): Promise<EntitySummary> {
    const res = await this.fetchImpl(
      this.url(`/api/v1/entities/${kind}/${encodeURIComponent(name)}`),
      {
        method: 'PATCH',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name: nextName }),
      },
    );
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text()) as EntitySummary;
  }

  /** "Sou eu": funde a pessoa duplicada no dono do diario. */
  async claimSelf(name: string): Promise<{ status: string; owner: string }> {
    const res = await this.fetchImpl(
      this.url(`/api/v1/entities/person/${encodeURIComponent(name)}/self`),
      { method: 'POST', headers: this.authHeaders() },
    );
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text()) as { status: string; owner: string };
  }

  /** Troca o icone monocromatico; vazio volta ao icone do tipo. */
  async setEntityIcon(kind: EntityKind, name: string, icon: string): Promise<EntitySummary> {
    const res = await this.fetchImpl(
      this.url(`/api/v1/entities/${kind}/${encodeURIComponent(name)}/icon`),
      {
        method: 'PUT',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ icon }),
      },
    );
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text()) as EntitySummary;
  }

  /** Rotulo livre de exibicao; vazio limpa. Nao muda tipo, metrica nem sync. */
  async setEntityLabel(
    kind: EntityKind,
    name: string,
    label: string,
  ): Promise<EntitySummary> {
    const res = await this.fetchImpl(
      this.url(`/api/v1/entities/${kind}/${encodeURIComponent(name)}/label`),
      {
        method: 'PUT',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ label }),
      },
    );
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text()) as EntitySummary;
  }

  /**
   * Troca o tipo da entidade. Move vinculos, mescla se ja existir no destino e
   * grava a rejeicao do tipo antigo.
   */
  async changeEntityKind(
    kind: EntityKind,
    name: string,
    newKind: EntityKind,
  ): Promise<EntitySummary> {
    const res = await this.fetchImpl(
      this.url(`/api/v1/entities/${kind}/${encodeURIComponent(name)}/kind`),
      {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ kind: newKind }),
      },
    );
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text()) as EntitySummary;
  }

  /** Exclui a entidade e grava a rejeicao do tipo; devolve o id do desfazer. */
  async deleteEntity(kind: EntityKind, name: string): Promise<EntityRejectionResult> {
    const res = await this.fetchImpl(
      this.url(`/api/v1/entities/${kind}/${encodeURIComponent(name)}`),
      { method: 'DELETE', headers: this.authHeaders() },
    );
    if (!res.ok) throw await this.parseError(res);
    const body = JSON.parse(await res.text()) as {
      status?: unknown;
      rejection?: unknown;
      edit_id?: unknown;
    };
    const rejection = parseEntityRejection(body.rejection);
    return {
      status: typeof body.status === 'string' ? body.status : 'ok',
      ...(rejection ? { rejection } : {}),
      ...(typeof body.edit_id === 'string' ? { edit_id: body.edit_id } : {}),
    };
  }

  /** Diz que o nome nunca e entidade daquele tipo; aplicado antes de persistir. */
  async addEntityRejection(
    kind: EntityKind,
    name: string,
  ): Promise<EntityRejectionResult> {
    const res = await this.fetchImpl(this.url('/api/v1/entity-rejections'), {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ kind, name }),
    });
    if (!res.ok) throw await this.parseError(res);
    const body = JSON.parse(await res.text()) as {
      status?: unknown;
      rejection?: unknown;
      edit_id?: unknown;
    };
    const rejection = parseEntityRejection(body.rejection);
    return {
      status: typeof body.status === 'string' ? body.status : 'ok',
      ...(rejection ? { rejection } : {}),
      ...(typeof body.edit_id === 'string' ? { edit_id: body.edit_id } : {}),
    };
  }

  /** Libera o nome rejeitado; um nome que nao estava rejeitado e no-op. */
  async removeEntityRejection(kind: EntityKind, name: string): Promise<void> {
    const res = await this.fetchImpl(
      this.url(`/api/v1/entity-rejections/${kind}/${encodeURIComponent(name)}`),
      { method: 'DELETE', headers: this.authHeaders() },
    );
    if (!res.ok) throw await this.parseError(res);
  }

  async createUpload(body: CreateUploadBody): Promise<CreateUploadResponse> {
    const res = await this.fetchImpl(this.url('/api/v1/uploads'), {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /**
   * Cria uma nota somente texto. O servidor aceita o id temporal do app (ULID)
   * e a hora de criacao, e e idempotente por esse id. O texto do corpo vai no
   * documento da nota (via `createNote`/`updateNote`), nao aqui.
   */
  async createTextEntry(body: CreateTextEntryBody): Promise<CreateTextEntryResponse> {
    const res = await this.fetchImpl(this.url('/api/v1/entries'), {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /**
   * Cria a entrada com o id temporal do app (offline-first) e a hora de criacao,
   * para o servidor colocar a nota na posicao cronologica certa. O servidor e
   * idempotente: reenviar o mesmo id devolve a entrada existente.
   */
  async createEntry(entry: {
    id: string;
    title: string;
    createdAt: string;
    notebookId?: string;
  }): Promise<{ id: string }> {
    const res = await this.fetchImpl(this.url('/api/v1/entries'), {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        id: entry.id,
        title: entry.title,
        created_at: entry.createdAt,
        notebook_id: entry.notebookId,
      }),
    });
    if (!res.ok) throw await this.parseError(res);
    const body = JSON.parse(await res.text()) as { id?: string };
    return { id: String(body.id ?? '') };
  }

  /**
   * Atualiza titulo e data de uma entrada, com a versao lida de cada campo: o
   * servidor recusa (409) o campo que ja mudou em outro lugar. Devolve as
   * versoes gravadas, para a proxima gravacao comecar de la.
   */
  async updateEntry(id: string, body: UpdateEntryBody, hlc?: string): Promise<FieldVersions> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${id}`), {
      method: 'PATCH',
      headers: this.authHeaders({
        'Content-Type': 'application/json',
        ...(hlc ? { 'X-HLC': hlc } : {}),
      }),
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await this.parseErrorWithConflict(res);
    const parsed = JSON.parse(await res.text()) as { versions?: Partial<FieldVersions> };
    return {
      title: parsed.versions?.title ?? '',
      recorded_at: parsed.versions?.recorded_at ?? '',
    };
  }

  /** Notas (corpo rico) de uma entrada. */
  async listNotes(entryId: string): Promise<ServerNote[]> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${entryId}/notes`), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    const body = JSON.parse(await res.text()) as { notes?: ServerNote[] };
    return body.notes ?? [];
  }

  /** Entrada completa: titulo, data, versoes dos campos e a pilha de audios. */
  async getEntry(entryId: string): Promise<ServerEntry> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${entryId}`), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /**
   * A pilha de audios da nota, do mais antigo para o mais novo. O app nao grava
   * varios audios numa nota (isso e do dashboard), mas **le** a pilha: e assim que
   * os audios do desktop aparecem aqui, cada um com a sua transcricao.
   */
  async listAudios(entryId: string): Promise<ServerAudio[]> {
    const entry = await this.getEntry(entryId);
    return (entry.audios ?? []) as ServerAudio[];
  }

  /** Cria a nota de uma entrada a partir do markdown do corpo. */
  async createNote(
    entryId: string,
    title: string,
    markdown: string,
    id?: string,
  ): Promise<ServerNote> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${entryId}/notes`), {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ ...(id ? { id } : {}), title, content_markdown: markdown }),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /**
   * Grava o corpo em markdown e devolve a versao nova. `baseVersion` e a versao
   * lida: se o servidor ja tiver mudado, ele responde 409 e o `ConflictError`
   * diz qual campo brigou (e nada e gravado).
   */
  /**
   * Corpos anteriores da nota, do mais novo para o mais antigo. Cada revisao e
   * o estado de antes de uma gravacao; o corpo atual nao vem na lista.
   */
  async noteRevisions(
    noteId: string,
    cursor?: string,
  ): Promise<{
    revisions: { id: string; content_markdown: string; created_at: string }[];
    nextCursor?: string;
  }> {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const res = await this.fetchImpl(this.url(`/api/v1/notes/${noteId}/revisions${query}`), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    const body = JSON.parse(await res.text()) as {
      revisions?: { id: string; content_markdown: string; created_at: string }[];
      next_cursor?: string;
    };
    return { revisions: body.revisions ?? [], nextCursor: body.next_cursor };
  }

  async updateNote(
    noteId: string,
    markdown: string,
    baseVersion?: string,
    hlc?: string,
  ): Promise<string> {
    const res = await this.fetchImpl(this.url(`/api/v1/notes/${noteId}`), {
      method: 'PUT',
      headers: this.authHeaders({
        'Content-Type': 'application/json',
        ...(hlc ? { 'X-HLC': hlc } : {}),
      }),
      body: JSON.stringify({
        content_markdown: markdown,
        base_version: baseVersion ?? '',
      }),
    });
    if (!res.ok) throw await this.parseErrorWithConflict(res);
    const parsed = JSON.parse(await res.text()) as { versions?: { body?: string } };
    return parsed.versions?.body ?? '';
  }

  /**
   * Converte um 409 em ConflictError, dizendo os campos em conflito e as versoes
   * atuais do servidor. Le o corpo **uma vez**: uma Response nao pode ser lida
   * duas vezes, e a segunda leitura engolia a lista de campos.
   */
  private async parseErrorWithConflict(res: HttpResponse): Promise<ApiError> {
    const { error, body } = await this.readError(res);
    if (res.status !== 409) return error;
    const conflict = body as unknown as ConflictBody;
    const fields = Array.isArray(conflict.conflict)
      ? conflict.conflict.filter(
          (field): field is ConflictField =>
            field === 'title' || field === 'recorded_at' || field === 'body',
        )
      : [];
    const versions = conflict.versions && typeof conflict.versions === 'object'
      ? conflict.versions
      : {};
    return new ConflictError(res.status, error.code, error.message, fields, versions);
  }

  /**
   * Sobe uma imagem como anexo da entrada (bytes crus, Content-Type image/*).
   * `sha256`, quando informado, e enviado em `X-Content-Sha256` para o servidor
   * recusar conteudo corrompido antes de gravar.
   */
  async uploadAttachment(
    entryId: string,
    bytes: Uint8Array,
    contentType: string,
    attachmentId?: string,
    sha256?: string,
  ): Promise<ServerAttachment> {
    const headers = this.authHeaders({ 'Content-Type': contentType });
    // Id do criador: o mesmo anexo vale em todos os ambientes, entao o corpo
    // que referencia `attachment:<id>` nao precisa ser reescrito ao sincronizar.
    if (attachmentId) headers['X-Attachment-Id'] = attachmentId;
    // Hash permite o servidor rejeitar bytes corrompidos antes de escrever em disco.
    if (sha256) headers['X-Content-Sha256'] = sha256;
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${entryId}/attachments`), {
      method: 'POST',
      headers,
      body: bytes,
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  async putChunk(
    uploadId: string,
    offset: number,
    bytes: Uint8Array,
  ): Promise<PutChunkResponse> {
    const res = await this.fetchImpl(this.url(`/api/v1/uploads/${uploadId}`), {
      method: 'PUT',
      headers: this.authHeaders({
        'Content-Type': 'application/octet-stream',
        'X-Upload-Offset': String(offset),
      }),
      body: bytes,
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  async getUpload(uploadId: string): Promise<GetUploadResponse> {
    const res = await this.fetchImpl(this.url(`/api/v1/uploads/${uploadId}`), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  async completeUpload(uploadId: string, attachmentId?: string): Promise<CompleteUploadResponse> {
    const headers = this.authHeaders();
    // Id do criador do anexo de audio, para o mesmo id valer em todos os
    // ambientes e o corpo da nota ser portatil.
    if (attachmentId) headers['X-Attachment-Id'] = attachmentId;
    const res = await this.fetchImpl(this.url(`/api/v1/uploads/${uploadId}/complete`), {
      method: 'POST',
      headers,
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /** Transcricao da entrada. Lanca ApiError 404 enquanto nao estiver pronta. */
  async getTranscript(entryId: string): Promise<TranscriptResponse> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${entryId}/transcript`), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /**
   * Envia a transcricao feita no aparelho. O servidor guarda como origem local
   * (nao transcreve de novo) e o dashboard passa a mostrar o texto.
   */
  async putTranscript(entryId: string, body: PutTranscriptBody): Promise<void> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${entryId}/transcript`), {
      method: 'PUT',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await this.parseError(res);
  }

  /** Envia a revisao feita no aparelho para o dashboard ler o mesmo texto. */
  async putTranscriptRevisions(
    entryId: string,
    body: PutTranscriptRevisionsBody,
  ): Promise<void> {
    const res = await this.fetchImpl(
      this.url(`/api/v1/entries/${entryId}/transcript/revisions`),
      {
        method: 'PUT',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
      },
    );
    if (!res.ok) throw await this.parseError(res);
  }

  /** Lista de entradas do servidor (resumo). `limit` alto para reconciliar. */
  async listEntries(limit = 100): Promise<ServerEntry[]> {
    return (await this.listEntriesPage(limit)).entries;
  }

  /**
   * Uma pagina da lista de entradas. `cursor` e o `next_cursor` da pagina
   * anterior; sem ele a pagina e a ultima. O pull percorre todas as paginas para
   * nao parar em silencio quando a biblioteca passa do limite.
   */
  async listEntriesPage(
    limit = 100,
    cursor?: string,
    etag?: string,
  ): Promise<{
    entries: ServerEntry[];
    next_cursor?: string;
    notModified?: boolean;
    /** ETag da pagina; o chamador guarda quando ela coube inteira. */
    etag?: string;
  }> {
    const params = `limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res = await this.fetchImpl(this.url(`/api/v1/entries?${params}`), {
      method: 'GET',
      headers: this.authHeaders(etag ? { 'If-None-Match': etag } : undefined),
    });
    if (res.status === 304) {
      return { entries: [], notModified: true, etag };
    }
    if (!res.ok) throw await this.parseError(res);
    const body = JSON.parse(await res.text()) as {
      entries?: ServerEntry[];
      next_cursor?: string;
    };
    return {
      entries: body.entries ?? [],
      next_cursor: body.next_cursor,
      etag: res.headers?.get('etag') ?? undefined,
    };
  }

  /**
   * Entradas que o servidor confirma como apagadas (a lixeira). O app so remove
   * uma nota local por causa desta lista, nunca por ausencia: um servidor novo
   * (ou restaurado de um backup antigo) nao apaga o aparelho inteiro.
   */
  async listDeletedEntries(limit = 100): Promise<ServerEntry[]> {
    return (await this.listDeletedEntriesPage(limit)).entries;
  }

  /** Uma pagina da lixeira; mesma regra de `next_cursor` da lista de entradas. */
  async listDeletedEntriesPage(
    limit = 100,
    cursor?: string,
  ): Promise<{ entries: ServerEntry[]; next_cursor?: string }> {
    const params = `deleted=1&limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res = await this.fetchImpl(this.url(`/api/v1/entries?${params}`), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    const body = JSON.parse(await res.text()) as {
      entries?: ServerEntry[];
      next_cursor?: string;
    };
    return { entries: body.entries ?? [], next_cursor: body.next_cursor };
  }

  /** Desfaz a exclusao logica de uma entrada (traz de volta da lixeira). */
  async restoreEntry(id: string): Promise<ServerEntry> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${id}/restore`), {
      method: 'POST',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /** Apaga a entrada no servidor (soft delete). */
  async deleteEntry(id: string): Promise<void> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${id}`), {
      method: 'DELETE',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
  }

  /** Diagnostico das execucoes de analise do servidor. */
  async analysisRunsSummary(days = 30): Promise<ServerAnalysisRunsSummary> {
    const res = await this.fetchImpl(this.url(`/api/v1/analysis/runs/summary?days=${days}`), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /** Analise de uma entrada. Lanca ApiError 404 quando ainda nao existe. */
  /**
   * Envia a analise feita no aparelho. Sem `replace`, o servidor guarda so se
   * ainda nao tiver analise: o sync nunca sobrescreve o outro lado.
   */
  async putAnalysis(
    entryId: string,
    body: ServerAnalysis & { replace?: boolean },
  ): Promise<{ stored: boolean; origin?: string }> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${entryId}/analysis`), {
      method: 'PUT',
      headers: this.authHeaders(),
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  async getAnalysis(entryId: string): Promise<ServerAnalysis> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${entryId}/analysis`), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /**
   * Pede ao servidor que analise a entrada. O servidor valida a configuracao
   * do provedor antes de enfileirar e responde 202; nada do conteudo da nota
   * viaja neste pedido alem do id que o servidor ja tem.
   */
  async requestAnalysis(entryId: string): Promise<{ status: string }> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${entryId}/analyze`), {
      method: 'POST',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /**
   * Envia o snapshot das metricas de escrita. O aparelho calcula tudo offline e
   * manda o documento pronto; o servidor guarda o ultimo de cada aparelho e o
   * painel web mostra os mesmos numeros.
   */
  async putMetrics(body: MetricsUpload): Promise<void> {
    const res = await this.fetchImpl(this.url('/api/v1/metrics'), {
      method: 'PUT',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await this.parseError(res);
  }

  /** Substitui as tags de uma entrada (a lista vazia limpa). */
  async setEntryTags(entryId: string, tags: string[]): Promise<void> {
    const res = await this.fetchImpl(this.url(`/api/v1/entries/${entryId}/tags`), {
      method: 'PUT',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ tags }),
    });
    if (!res.ok) throw await this.parseError(res);
  }

  /** Cadernos do servidor, na ordem de criacao (padrao no fim). */
  async listNotebooks(): Promise<ServerNotebook[]> {
    const res = await this.fetchImpl(this.url('/api/v1/notebooks'), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    const body = JSON.parse(await res.text()) as { notebooks?: ServerNotebook[] };
    return body.notebooks ?? [];
  }

  /** Cria um caderno. O id do app (offline) e preservado quando enviado. */
  async createNotebook(notebook: CreateNotebookInput): Promise<ServerNotebook> {
    const res = await this.fetchImpl(this.url('/api/v1/notebooks'), {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(omitUndefined(notebook)),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /** Renomeia/recolore um caderno e/ou grava os metadados do livro. */
  async updateNotebook(id: string, body: UpdateNotebookInput): Promise<ServerNotebook> {
    const res = await this.fetchImpl(this.url(`/api/v1/notebooks/${id}`), {
      method: 'PATCH',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(omitUndefined(body)),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /** Exclui um caderno; o servidor move as notas para o padrao. */
  async deleteNotebook(id: string): Promise<void> {
    const res = await this.fetchImpl(this.url(`/api/v1/notebooks/${id}`), {
      method: 'DELETE',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
  }

  /** Renomeia/recolore uma tag; um nome existente mescla as duas. */
  async updateTag(
    id: string,
    body: { name?: string; color?: string },
  ): Promise<{ id: string; name: string; color: string; merged: boolean }> {
    const res = await this.fetchImpl(this.url(`/api/v1/tags/${id}`), {
      method: 'PATCH',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await this.parseError(res);
    return JSON.parse(await res.text());
  }

  /** Exclui uma tag (some de todas as notas). */
  async deleteTag(id: string): Promise<void> {
    const res = await this.fetchImpl(this.url(`/api/v1/tags/${id}`), {
      method: 'DELETE',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
  }

  /** Tags do servidor, com contagem de entradas. */
  async listTags(): Promise<ServerTag[]> {
    const res = await this.fetchImpl(this.url('/api/v1/tags'), {
      method: 'GET',
      headers: this.authHeaders(),
    });
    if (!res.ok) throw await this.parseError(res);
    const body = JSON.parse(await res.text()) as { tags?: ServerTag[] };
    return body.tags ?? [];
  }
}
