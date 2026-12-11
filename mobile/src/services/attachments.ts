/**
 * Anexos (imagens) local-first.
 *
 * A imagem vive no aparelho desde a captura e so sobe quando o sync roda. Para
 * exibir no editor usamos o proprio arquivo local (`file://`), nunca um data URI
 * base64: o componente nativo le o arquivo e o mantem em cache, entao abrir a
 * nota nao depende de rede nem de recomprimir bytes na thread de JS. O audio
 * local segue o mesmo caminho.
 *
 * Depois que uma imagem sobe, guardamos uma copia em `attachments/<id>.<ext>` no
 * cache. Assim notas ja sincronizadas continuam abrindo pelo arquivo local em
 * vez de baixar do servidor de novo.
 */

import { Directory, File, FileMode, Paths } from 'expo-file-system';

import { DyariumApi, type FetchLike } from '@/core/api';
import {
  ATTACHMENT_PREFIX,
  attachmentIdFromUrl,
  attachmentRefId,
  isLocalAttachment,
  localAttachmentName,
  localAudioName,
  mimeFromName,
  resolveLocalAttachmentRefs,
  resolveLocalAudioRefs,
  type AttachmentResolution,
} from '@/core/attachments';
import { newId, stableAttachmentId } from '@/core/id';
import { extractImageUrls } from '@/core/richText';
import { sha256Hex } from '@/core/sha256';
import { uploadRecording } from '@/core/uploader';

import { uploadFileIO, sessionDirectory } from './files';
import { loadServerConfig, loadServers } from './secure';
import { fileSha256 } from './hash';
import { markSpan } from './trace';

/** Teto de memoria para um anexo baixado por inteiro (imagem ou audio). */
export const MAX_ATTACHMENT_BYTES = 64 * 1024 * 1024;

const doFetch = globalThis.fetch as unknown as FetchLike;

function extensionOf(mime: string): string {
  const clean = mime.split(';')[0]?.trim().toLowerCase() ?? '';
  const known = EXTENSION_BY_TYPE[clean];
  if (known) return known;
  const ext = clean.split('/')[1]?.trim().toLowerCase();
  if (ext === 'jpeg') return 'jpg';
  // Tipo desconhecido (inclusive `application/octet-stream`) vira `bin`; sem
  // isso o arquivo caia no cache com uma extensao que a busca nao conhecia e o
  // mesmo anexo era baixado de novo a cada abertura da nota.
  return ext && /^[a-z0-9]+$/.test(ext) ? ext : 'bin';
}

/** Salva a imagem na pasta da nota e devolve o nome do arquivo. */
export async function saveLocalImage(
  noteId: string,
  bytes: Uint8Array,
  mime: string,
  name = `${newId('img_')}.${extensionOf(mime)}`,
): Promise<string> {
  const file = new File(sessionDirectory(noteId), name);
  if (!file.exists) file.create({ intermediates: true, overwrite: true });
  const handle = file.open(FileMode.Append);
  try {
    handle.writeBytes(bytes);
  } finally {
    handle.close();
  }
  return name;
}

/** Le a imagem local como bytes (para previa ou upload). */
export async function readLocalImage(noteId: string, name: string): Promise<Uint8Array> {
  const buffer = await new File(sessionDirectory(noteId), name).arrayBuffer();
  return new Uint8Array(buffer);
}

/** URI `file://` da imagem local, ou null quando o arquivo nao existe mais. */
export function localImageUri(noteId: string, name: string): string | null {
  try {
    const file = new File(sessionDirectory(noteId), name);
    return file.exists ? file.uri : null;
  } catch {
    return null;
  }
}

/** Diretorio de cache dos anexos do servidor. */
const CACHE_DIR = 'attachments';

function attachmentsDir(): Directory {
  const dir = new Directory(Paths.cache, CACHE_DIR);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Copia a imagem local para o cache do anexo (por id), para exibir sem baixar. */
async function cacheLocalCopy(noteId: string, name: string, id: string): Promise<void> {
  try {
    const dir = attachmentsDir();
    const extension = name.split('.').pop()?.toLowerCase() || 'jpg';
    const destination = new File(dir, `${id}.${extension}`);
    if (destination.exists) return;
    const source = new File(sessionDirectory(noteId), name);
    if (!source.exists) return;
    await source.copy(destination);
    invalidateAttachmentIndex();
  } catch {
    // cache best-effort: sem ele a exibicao cai no arquivo local ou no download
  }
}

const EXTENSION_BY_TYPE: Record<string, string> = {
  'audio/aac': 'aac',
  'audio/adts': 'aac',
  'audio/flac': 'flac',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/webm': 'weba',
  'audio/x-wav': 'wav',
  'image/avif': 'avif',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/**
 * Guarda no cache um byte (imagem ou audio) vindo do cofre ou do servidor.
 *
 * O markdown do web referencia `attachment:<id>`; com o arquivo no cache o app
 * mostra a imagem ou toca o audio sem servidor. A escrita vai para um `.tmp` e
 * so entra no nome final depois de completa, para uma queda no meio nao deixar
 * um arquivo truncado que a UI trataria como valido.
 */
export async function saveCachedAttachment(
  id: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id) || id.includes('..')) {
    throw new Error('id de anexo invalido');
  }
  if (bytes.length === 0) throw new Error('anexo vazio');
  const extension = EXTENSION_BY_TYPE[contentType.split(';')[0]?.trim().toLowerCase() ?? ''] ?? 'bin';

  const dir = attachmentsDir();
  const destination = new File(dir, `${id}.${extension}`);
  if (destination.exists) return;

  const temporary = new File(dir, `${id}.${extension}.tmp`);
  if (temporary.exists) temporary.delete();
  temporary.create({ intermediates: true, overwrite: true });
  const handle = temporary.open(FileMode.Append);
  try {
    handle.writeBytes(bytes);
  } finally {
    handle.close();
  }
  await temporary.move(destination);
  invalidateAttachmentIndex();
  cachedUris.set(id, destination.uri);
}


// Extensoes que o app grava no cache. A busca e por arquivo direto (poucos
// `exists`), nunca por `Directory.list()`: listar a pasta inteira na thread de
// JS travava a abertura da nota quando o cache crescia.
const ATTACHMENT_EXTENSIONS = [
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'heic',
  'avif',
  'bmp',
  'aac',
  'adts',
  'm4a',
  'mp3',
  'wav',
  'ogg',
  'weba',
  'flac',
  'webm',
  'mp4',
  'bin',
];
const cachedUris = new Map<string, string>();

export function invalidateAttachmentIndex(): void {
  cachedUris.clear();
}

/** Arquivo de cache ja existente para um anexo, ou null. */
export function cachedAttachmentUri(id: string): string | null {
  const known = cachedUris.get(id);
  if (known) {
    try {
      if (new File(known).exists) return known;
    } catch {
      // arquivo sumiu/ilegivel: procura de novo abaixo
    }
    cachedUris.delete(id);
  }

  const dir = attachmentsDir();
  for (const extension of ATTACHMENT_EXTENSIONS) {
    try {
      const file = new File(dir, `${id}.${extension}`);
      if (!file.exists) continue;
      cachedUris.set(id, file.uri);
      return file.uri;
    } catch {
      // extensao ilegivel: tenta a proxima
    }
  }
  return null;
}

/** Baixa o anexo do servidor para o cache e devolve a URI local. */
async function downloadAttachment(id: string): Promise<string | null> {
  const cached = cachedAttachmentUri(id);
  if (cached) return cached;
  // O anexo pode existir em qualquer ambiente conectado; o primario e so o
  // primeiro da lista. Tentar todos evita imagem quebrada quando a nota veio
  // de um ambiente secundario e ainda nao foi empurrada para o primario.
  const servers = await loadServers();
  for (const server of servers) {
    const url = `${server.baseUrl.replace(/\/+$/, '')}/api/v1/attachments/${id}`;
    const headers = { Authorization: `Bearer ${server.token}` };
    // O download e nativo e grava direto no disco: um anexo de 3 MB nao passa
    // pela thread de JS. O HEAD so descobre o tipo para o nome do cache.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const head = await fetch(url, { method: 'HEAD', headers, signal: controller.signal });
      if (!head.ok && head.status !== 405) continue;
      const type =
        head.headers.get('Content-Type') ?? 'application/octet-stream';
      const destination = new File(attachmentsDir(), `${id}.${extensionOf(type)}`);
      const startedAt = Date.now();
      const file = await File.downloadFileAsync(url, destination, {
        headers,
        idempotent: true,
        signal: controller.signal,
      });
      markSpan('attachment.download', 'file', startedAt, Date.now(), {
        bytes: file.size,
        tipo: extensionOf(type),
      });
      if (file.size > MAX_ATTACHMENT_BYTES) {
        file.delete();
        continue;
      }
      cachedUris.set(id, file.uri);
      return file.uri;
    } catch {
      // ambiente indisponivel, objeto ausente ou anexo grande demais: proximo
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/** URI local de um anexo do servidor: usa o cache e, se faltar, baixa uma vez. */
export async function attachmentUri(id: string): Promise<string | null> {
  return cachedAttachmentUri(id) ?? downloadAttachment(id);
}

/** Sobe a imagem local e devolve o id do anexo no servidor. */
export async function uploadLocalImage(entryId: string, noteId: string, name: string): Promise<string> {
  const config = await loadServerConfig();
  if (!config) throw new Error('sem servidor configurado');
  const api = new DyariumApi(config, doFetch);
  const bytes = await readLocalImage(noteId, name);
  const sha256 = sha256Hex(bytes);
  const attachment = await api.uploadAttachment(
    entryId,
    bytes,
    mimeFromName(name),
    stableAttachmentId(noteId, name),
    sha256,
  );
  // Deixa a copia local acessivel por id, para exibir sem baixar depois.
  await cacheLocalCopy(noteId, name, attachment.id);
  return attachment.id;
}

/**
 * Troca as referencias locais (`local:...`) por `attachment:<id>`, subindo o que
 * faltar. O que falhar permanece local para tentar no proximo sync.
 */
export async function resolveLocalAttachments(
  entryId: string | undefined,
  noteId: string,
  markdown: string,
  known: Record<string, string> = {},
): Promise<AttachmentResolution> {
  if (!entryId) return { markdown, attachments: { ...known }, pending: [] };
  return resolveLocalAttachmentRefs(markdown, known, (name) =>
    uploadLocalImage(entryId, noteId, name),
  );
}

/** URI `file://` de um audio local da nota, ou null quando o arquivo sumiu. */
export function localAudioUri(noteId: string, name: string): string | null {
  try {
    const file = new File(sessionDirectory(noteId), name);
    return file.exists ? file.uri : null;
  } catch {
    return null;
  }
}

/** Content-Type de um audio pela extensao do arquivo. */
export function audioMimeFromName(name: string): string {
  const extension = name.split('.').pop()?.toLowerCase();
  switch (extension) {
    case 'm4a':
    case 'mp4':
      return 'audio/mp4';
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    case 'ogg':
      return 'audio/ogg';
    case 'flac':
      return 'audio/flac';
    case 'webm':
      return 'audio/webm';
    case 'adts':
      return 'audio/aac';
    default:
      return 'audio/aac';
  }
}

/**
 * Sobe um audio que ainda esta `local:` para anexar a uma entrada existente.
 * Usa o mesmo upload resumivel do audio da nota, com `entry_id`: o servidor
 * adiciona o audio a entrada em vez de criar outra.
 */
export async function uploadLocalAudio(
  entryId: string,
  noteId: string,
  name: string,
  durationMs: number,
): Promise<string> {
  const config = await loadServerConfig();
  if (!config) throw new Error('sem servidor configurado');
  const uri = localAudioUri(noteId, name);
  if (!uri) throw new Error('arquivo de audio local indisponivel');
  const api = new DyariumApi(config, doFetch);
  const now = new Date().toISOString();
  const sizeBytes = new File(uri).size;
  const sha256 = await fileSha256(uri);
  const result = await uploadRecording(
    {
      clientKey: `audio:${noteId}:${name}`,
      filename: name,
      contentType: audioMimeFromName(name),
      title: name,
      recordedAt: now,
      createdAt: now,
      localPath: uri,
      sizeBytes,
      durationSeconds: durationMs > 0 ? durationMs / 1000 : undefined,
      entryId,
      attachmentId: stableAttachmentId(noteId, name),
      sha256,
    },
    { api, file: uploadFileIO },
  );
  if (!result.attachmentId) throw new Error('servidor nao devolveu o anexo do audio');
  return result.attachmentId;
}

/**
 * Troca os audios locais do documento por anexos do servidor. O mapa `known`
 * (nome -> id) evita reenviar o mesmo audio a cada edicao da nota.
 */
export async function resolveLocalAudioAttachments(
  entryId: string | undefined,
  noteId: string,
  markdown: string,
  known: Record<string, string> = {},
): Promise<AttachmentResolution> {
  if (!entryId) return { markdown, attachments: { ...known }, pending: [] };
  return resolveLocalAudioRefs(markdown, known, (name, durationMs) =>
    uploadLocalAudio(entryId, noteId, name, durationMs),
  );
}

/**
 * Mapa referencia -> fonte de exibicao apenas com o que ja esta no aparelho.
 * Nao toca na rede: o editor pode montar imediatamente e as imagens que faltam
 * entram depois, sem segurar a nota no preview de texto.
 */
export function resolveImageSourcesLocal(
  noteId: string,
  markdown: string,
  attachments: Record<string, string> = {},
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const ref of extractImageUrls(markdown)) {
    let uri: string | null = null;
    if (isLocalAttachment(ref)) {
      const name = localAttachmentName(ref);
      uri = localImageUri(noteId, name);
      // Arquivo local sumiu (ex.: liberou espaco): usa o anexo ja subido.
      if (!uri && attachments[name]) uri = cachedAttachmentUri(attachments[name]);
    } else if (ref.startsWith(ATTACHMENT_PREFIX)) {
      uri = cachedAttachmentUri(attachmentRefId(ref));
    } else {
      const id = attachmentIdFromUrl(ref);
      if (id) uri = cachedAttachmentUri(id);
    }
    if (uri) map[ref] = uri;
  }
  return map;
}

/**
 * Fonte de audio que ja esta no aparelho, sem tocar na rede: arquivo da nota,
 * arquivo local ja enviado (mapeado em `attachments`) ou cache por id. O
 * player usa isto para decidir se precisa buscar o anexo (Drive/servidor).
 */
export function localAudioSource(
  noteId: string,
  ref: string,
  attachments: Record<string, string> = {},
): string | null {
  const local = localAudioName(ref);
  if (local) {
    const uri = localAudioUri(noteId, local);
    if (uri) return uri;
    const uploaded = attachments[local];
    return uploaded ? cachedAttachmentUri(uploaded) : null;
  }
  if (ref.startsWith(ATTACHMENT_PREFIX)) {
    const id = attachmentRefId(ref);
    // Anexo que veio deste aparelho: o arquivo local ainda e a fonte mais
    // barata, mesmo depois de o marcador virar `attachment:<id>`.
    for (const [name, known] of Object.entries(attachments)) {
      if (known !== id) continue;
      const local = localAudioUri(noteId, name);
      if (local) return local;
    }
    return cachedAttachmentUri(id);
  }
  const id = attachmentIdFromUrl(ref);
  return id ? cachedAttachmentUri(id) : null;
}

/**
 * Fonte exibivel de um audio do documento: arquivo local da nota ou anexo do
 * servidor (cache local e, se faltar, download). Devolve null quando o audio
 * nao esta disponivel.
 */
export async function resolveAudioSource(
  noteId: string,
  ref: string,
  attachments: Record<string, string> = {},
): Promise<string | null> {
  const local = localAudioSource(noteId, ref, attachments);
  if (local) return local;
  const uploaded = localAudioName(ref);
  if (uploaded) {
    const id = attachments[uploaded];
    return id ? attachmentUri(id) : null;
  }
  if (ref.startsWith(ATTACHMENT_PREFIX)) return attachmentUri(attachmentRefId(ref));
  const id = attachmentIdFromUrl(ref);
  return id ? attachmentUri(id) : null;
}

/** Busca um anexo que nao esta no aparelho, quando o chamador tem outra fonte. */
export type MissingAttachmentSource = (id: string) => Promise<string | null>;

/**
 * Baixa em segundo plano as imagens que ainda nao estao no aparelho e avisa o
 * chamador a cada uma que chega, para o editor trocar o placeholder na hora.
 * `missing` cobre a fonte que nao e o servidor (o cofre do Drive).
 */
export async function downloadMissingImageSources(
  noteId: string,
  markdown: string,
  attachments: Record<string, string>,
  onFound: (ref: string, uri: string) => void,
  missing?: MissingAttachmentSource,
): Promise<void> {
  const wanted = new Map<string, string[]>(); // attachment id -> refs
  for (const ref of extractImageUrls(markdown)) {
    let id: string | null = null;
    if (isLocalAttachment(ref)) {
      const name = localAttachmentName(ref);
      if (localImageUri(noteId, name)) continue;
      id = attachments[name] ?? null;
    } else if (ref.startsWith(ATTACHMENT_PREFIX)) {
      id = attachmentRefId(ref);
    } else {
      id = attachmentIdFromUrl(ref) ?? null;
    }
    if (!id || cachedAttachmentUri(id)) continue;
    const refs = wanted.get(id) ?? [];
    refs.push(ref);
    wanted.set(id, refs);
  }
  await Promise.all(
    [...wanted.entries()].map(async ([id, refs]) => {
      const uri = (await attachmentUri(id)) ?? (missing ? await missing(id) : null);
      if (!uri) return;
      for (const ref of refs) onFound(ref, uri);
    }),
  );
}

/**
 * Mapa referencia -> fonte de exibicao (`file://`) para as imagens do markdown:
 * `local:` sai da pasta da nota; `attachment:<id>` (ou URL de anexo) sai do
 * cache local e so baixa do servidor quando ainda nao existe no aparelho.
 */
export async function resolveImageSources(
  noteId: string,
  markdown: string,
  attachments: Record<string, string> = {},
  missing?: MissingAttachmentSource,
): Promise<Record<string, string>> {
  const map = resolveImageSourcesLocal(noteId, markdown, attachments);
  await downloadMissingImageSources(
    noteId,
    markdown,
    attachments,
    (ref, uri) => {
      map[ref] = uri;
    },
    missing,
  );
  return map;
}
