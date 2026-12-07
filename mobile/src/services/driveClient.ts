/**
 * Cliente REST do Google Drive para o backup do cofre no app.
 *
 * Escopo `drive.file`: o app so ve e toca nos arquivos que ele mesmo criou. O
 * cliente nao guarda token: recebe uma funcao que devolve o access token atual
 * e, no 401, pede a renovacao uma vez.
 *
 * Nenhum corpo de resposta do Drive vira mensagem de erro: status HTTP basta, e
 * o conteudo do cofre nunca aparece em log.
 */

export interface DriveFile {
  id: string;
  name: string;
  mimeType?: string;
  modifiedTime?: string;
  createdTime?: string;
  size?: string;
  /**
   * ETag lido do cabecalho HTTP. O Drive v3 nao tem `etag` no recurso File:
   * pedir esse campo em `fields` faz a API devolver 400 invalidParameter.
   */
  etag?: string;
}

export interface DriveClientOptions {
  /** Injetavel para teste; em producao e o `fetch` global. */
  fetchImpl?: typeof fetch;
  /** Injetavel para teste; em producao espera de verdade. */
  sleep?: (ms: number) => Promise<void>;
}

export type DriveErrorKind = 'config' | 'auth' | 'network' | 'http' | 'limit';

export class DriveError extends Error {
  readonly kind: DriveErrorKind;
  readonly status?: number;

  constructor(kind: DriveErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'DriveError';
    this.kind = kind;
    this.status = status;
  }
}

interface FileList {
  files?: DriveFile[];
  nextPageToken?: string;
}

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const FILE_FIELDS = 'id,name,mimeType,modifiedTime,createdTime,size';

const LIST_PAGE_SIZE = 1000;
/** Teto de seguranca: 100 mil arquivos cobrem qualquer cofre real. */
const MAX_LIST_PAGES = 100;
const RETRY_DELAYS_MS = [1000, 3000];
const MAX_PUT_BYTES = 100 * 1024 * 1024;

/** Motivos de 403 que significam "falta autorizar de novo", nao "API recusou". */
const SCOPE_REASONS = new Set([
  'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
  'insufficientPermissions',
  'insufficient_file_permissions',
  'insufficientParentPermissions',
]);

/**
 * Le so o codigo do erro do Drive (`error.errors[0].reason`), nunca o corpo
 * inteiro: e o que separa "falta escopo" de "API desligada" sem expor conteudo.
 */
async function readReason(res: Response): Promise<string | null> {
  try {
    const source = typeof res.clone === 'function' ? res.clone() : res;
    const text = await source.text();
    if (!text || text.length > 4096) return null;
    const body = JSON.parse(text) as { error?: { errors?: { reason?: string }[]; status?: string } };
    const reason = body.error?.errors?.[0]?.reason ?? body.error?.status;
    return typeof reason === 'string' && /^[A-Za-z_]{1,60}$/.test(reason) ? reason : null;
  } catch {
    return null;
  }
}

function escapeQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/** Espera padrao entre tentativas. */
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class DriveClient {
  private readonly token: (forceRefresh?: boolean) => Promise<string>;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepImpl: (ms: number) => Promise<void>;

  constructor(token: (forceRefresh?: boolean) => Promise<string>, options: DriveClientOptions = {}) {
    this.token = token;
    // Chamada como `this.fetchImpl`, um `fetch` cru do global vira "illegal
    // invocation"; a seta preserva o receptor original.
    this.fetchImpl =
      options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
    this.sleepImpl = options.sleep ?? wait;
  }

  /**
   * Falha com status e motivo do Drive. O status sempre entra na mensagem:
   * "o Drive respondeu com erro" sozinho nao diz se e pasta sumida (404),
   * limite (429), politica da conta (403) ou servidor (5xx).
   */
  private async failureFor(res: Response): Promise<DriveError> {
    const reason = await readReason(res);
    if (res.status === 401) {
      return new DriveError('auth', 'o Google recusou a sessao do Drive', 401);
    }
    if (res.status === 403 && reason && SCOPE_REASONS.has(reason)) {
      return new DriveError('auth', 'o Google precisa de uma nova autorizacao', 403);
    }
    return new DriveError(
      'http',
      reason ? `Drive HTTP ${res.status} (${reason})` : `Drive HTTP ${res.status}`,
      res.status,
    );
  }

  /**
   * Uma requisicao autenticada. 401 pede token novo e repete uma unica vez;
   * 429 e 5xx esperam 1s e 3s entre as tres tentativas.
   */
  private async request(url: string, init: RequestInit = {}): Promise<Response> {
    let refreshed = false;
    let retries = 0;
    let force = false;

    for (;;) {
      const token = await this.token(force);
      force = false;

      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          ...init,
          headers: {
            Authorization: `Bearer ${token}`,
            ...((init.headers ?? {}) as Record<string, string>),
          },
        });
      } catch {
        throw new DriveError('network', 'nao foi possivel falar com o Drive');
      }

      if (res.status === 401 && !refreshed) {
        refreshed = true;
        force = true;
        continue;
      }

      if ((res.status === 429 || res.status >= 500) && retries < RETRY_DELAYS_MS.length) {
        await this.sleepImpl(RETRY_DELAYS_MS[retries]);
        retries += 1;
        continue;
      }

      return res;
    }
  }

  private async json<T>(url: string, init: RequestInit = {}): Promise<T> {
    const res = await this.request(url, init);
    if (!res.ok) throw await this.failureFor(res);
    try {
      return (await res.json()) as T;
    } catch {
      throw new DriveError('http', `Drive HTTP ${res.status} (resposta inesperada)`, res.status);
    }
  }

  /** Filho direto da pasta com esse nome, se existir. */
  async findChild(folderId: string, name: string): Promise<DriveFile | undefined> {
    const params = new URLSearchParams({
      q: [
        `name = '${escapeQuery(name)}'`,
        'trashed = false',
        `'${escapeQuery(folderId)}' in parents`,
      ].join(' and '),
      fields: `files(${FILE_FIELDS})`,
      spaces: 'drive',
      pageSize: '10',
    });
    const found = await this.json<FileList>(`${API}/files?${params.toString()}`);
    return found.files?.[0];
  }

  /** Todas as pastas com esse nome na raiz (ou dentro da pasta dada). */
  async findFolders(folderId: string, name: string): Promise<DriveFile[]> {
    const params = new URLSearchParams({
      q: [
        `name = '${escapeQuery(name)}'`,
        `mimeType = '${FOLDER_MIME}'`,
        'trashed = false',
        `'${escapeQuery(folderId)}' in parents`,
      ].join(' and '),
      fields: `files(${FILE_FIELDS})`,
      spaces: 'drive',
      pageSize: '20',
    });
    const found = await this.json<FileList>(`${API}/files?${params.toString()}`);
    return found.files ?? [];
  }

  async list(folderId: string): Promise<DriveFile[]> {
    const out: DriveFile[] = [];
    let pageToken: string | undefined;

    for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
      const params = new URLSearchParams({
        q: `'${escapeQuery(folderId)}' in parents and trashed = false`,
        spaces: 'drive',
        pageSize: String(LIST_PAGE_SIZE),
        fields: `nextPageToken,files(${FILE_FIELDS})`,
      });
      if (pageToken) params.set('pageToken', pageToken);

      const batch = await this.json<FileList>(`${API}/files?${params.toString()}`);
      out.push(...(batch.files ?? []));
      pageToken = batch.nextPageToken;
      if (!pageToken) break;
    }

    return out;
  }

  /** Pasta com esse nome, criada se faltar. Sem pai, fica na raiz do Drive. */
  async ensureFolder(name: string, parentId?: string): Promise<string> {
    const parent = parentId ?? 'root';
    const existing = await this.findChild(parent, name);
    if (existing && existing.mimeType === FOLDER_MIME) return existing.id;

    const created = await this.json<DriveFile>(`${API}/files?fields=${FILE_FIELDS}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        mimeType: FOLDER_MIME,
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    });
    return created.id;
  }

  /**
   * Baixa os bytes do arquivo. O `Content-Length` e conferido antes de ler e o
   * tamanho real depois: um arquivo grande demais nao entra na memoria.
   */
  /** Remove um arquivo/pasta. Usado so para limpar pasta duplicada e vazia. */
  async delete(fileId: string): Promise<void> {
    const res = await this.request(`${API}/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
    });
    if (!res.ok && res.status !== 404) throw await this.failureFor(res);
  }

  async download(fileId: string, maxBytes: number): Promise<Uint8Array> {
    const res = await this.request(`${API}/files/${encodeURIComponent(fileId)}?alt=media`);
    if (!res.ok) throw await this.failureFor(res);

    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new DriveError('limit', 'o arquivo do Drive e grande demais', res.status);
    }

    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new DriveError('limit', 'o arquivo do Drive e grande demais', res.status);
    }
    return new Uint8Array(buffer);
  }

  /**
   * ETag de um arquivo existente. Vem no cabecalho da resposta de metadata,
   * nao no JSON. Uma leitura extra so quando o arquivo sera substituido.
   */
  private async fileEtag(fileId: string): Promise<string | null> {
    const res = await this.request(
      `${API}/files/${encodeURIComponent(fileId)}?fields=id`,
      { method: 'GET' },
    );
    if (!res.ok) throw await this.failureFor(res);
    return res.headers.get('etag');
  }

  /**
   * Cria ou substitui o arquivo de mesmo nome na pasta. O nome do arquivo e o
   * conteudo nunca aparecem em mensagem de erro.
   */
  async put(
    folderId: string,
    name: string,
    bytes: Uint8Array,
    mimeType = 'application/octet-stream',
  ): Promise<DriveFile> {
    if (bytes.length > MAX_PUT_BYTES) {
      throw new DriveError('limit', 'o arquivo e grande demais para o Drive');
    }

    const existing = await this.findChild(folderId, name);
    let fileId = existing?.id;

    if (!fileId) {
      const created = await this.json<DriveFile>(`${API}/files?fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, parents: [folderId] }),
      });
      fileId = created.id;
    }

    const etag = existing ? await this.fileEtag(existing.id) : null;
    return this.json<DriveFile>(
      `${UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=${FILE_FIELDS}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': mimeType,
          // Se outro cliente gravou depois da leitura, o Drive responde 412 e
          // a uniao calculada aqui nao apaga o trabalho dele.
          ...(etag ? { 'If-Match': etag } : {}),
        },
        body: bytes as unknown as BodyInit,
      },
    );
  }
}
