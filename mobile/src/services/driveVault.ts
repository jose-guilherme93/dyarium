/**
 * O cofre do Drive visto pelo app.
 *
 * Le o formato que o web ja grava (`key.txt`, `backup.enc` v1, `state.enc` v2,
 * `manifest.json` e os `.enc` por arquivo), aplica as notas e os cadernos no
 * banco do aparelho e sobe de volta o retrato unido. Nao reescreve o layout do
 * web: o app nao e dono do `manifest.json` nem dos arquivos por nota, e sim um
 * segundo leitor e escritor do retrato.
 *
 * Regras duras:
 * - nada e apagado por ausencia;
 * - abrir o cofre nao baixa anexo: o login so aplica os metadados e a midia de
 *   uma nota chega sob demanda (`ensureAttachmentFromDrive`), quando o usuario
 *   toca no audio ou abre a imagem;
 * - a uniao e por id (nota e caderno): o `updated_at` mais novo vence, ids
 *   diferentes coexistem;
 * - o v1 (`backup.enc`) continua existindo para o app antigo; o v2
 *   (`state.enc`) leva notas completas, cadernos e preserva analises/ajustes
 *   que o app nao interpreta;
 * - a chave do Drive precisa pertencer ao mesmo cofre ja usado neste aparelho;
 * - o retrato so e gravado quando existe diferenca;
 * - nenhum token, codigo ou caminho de conta aparece em erro ou log.
 */

import { getRandomBytes } from 'expo-crypto';

import type { VaultErrorKind, VaultFailure } from '@/core/vaultError';
import { baseName, filterKnowledge, type BackupKnowledge } from '@/core/backup';
import { stableAttachmentId } from '@/core/id';
import { sha256Hex } from '@/core/sha256';
import { storageFileKind } from '@/core/storage';
import type { Recording } from '@/core/types';

import {
  deriveVaultKey,
  formatRecoveryCode,
  isValidRecoveryCode,
  newRecoveryCode,
  normalizeRecoveryCode,
  openBytes,
  sealBytes,
  vaultIdFromCode,
  type RandomBytes,
} from '@/core/vaultCode';
import {
  attachmentKind,
  parseVaultManifest,
  restoreAttachments as listVaultAttachments,
  type VaultFileEntry,
  type VaultManifest,
} from '@/core/vaultManifest';
import { planVaultRestore } from '@/core/vaultRestore';
import {
  MAX_STATE_BYTES,
  mergeStateNotebooks,
  mergeStateNotes,
  notebookFromState,
  notebooksToState,
  notesSnapshotNoteFromState,
  parseVaultState,
  parseVaultSnapshot,
  recordingFromSnapshotNote,
  stateNotesFromRecordings,
  type VaultSnapshot,
  type VaultSnapshotNote,
  type VaultState,
  type VaultStateAnalysis,
  type VaultStateNotebook,
  type VaultStateNote,
} from '@/core/vaultSnapshot';
import { DEFAULT_NOTEBOOK_ID, type Notebook } from '@/core/notebooks';

import {
  clockNow,
  exportBackupKnowledge,
  getAppFlag,
  importBackupKnowledge,
  listRecordings,
  setAppFlag,
  upsertRecording,
} from './db';
import { DriveClient, DriveError } from './driveClient';
import { getDriveAccessToken } from './driveAuth';
import { cachedAttachmentUri, saveCachedAttachment } from './attachments';
import { fileHasBytes, readFileBytes, sessionFiles } from './files';
import { listNotebooks, mergeNotebookFromDrive, restoreLocalNotebook } from './notebooks';

export const VAULT_FOLDER = 'Dyarium';
export const KEY_FILE = 'key.txt';
export const BACKUP_FILE = 'backup.enc';
export const STATE_FILE = 'state.enc';
export const MANIFEST_FILE = 'manifest.json';
export const SUMMARY_FLAG = 'drive.summary';
export const VAULT_ID_FLAG = 'drive.vaultId';
/** Assinatura dos arquivos remotos do ultimo retrato lido/aplicado. */
const REMOTE_REVISION_FLAG = 'drive.remoteRevision';
/** Hora da ultima assinatura; evita reutilizar um retrato velho no envio. */
const REMOTE_REVISION_AT_FLAG = 'drive.remoteRevisionAt';
/** Janela em que reutilizar o retrato local no envio e seguro. */
const REUSE_REMOTE_MS = 15 * 60_000;

const MAX_KEY_BYTES = 4096;
const MAX_BACKUP_BYTES = 32 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 16 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 64 * 1024 * 1024;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const randomBytes: RandomBytes = (length) => getRandomBytes(length);

export type VaultStage = 'reading' | 'decrypting' | 'applying' | 'sending';

export interface VaultProgress {
  stage: VaultStage;
  done: number;
  total: number;
}

export interface VaultOptions {
  onStage?: (stage: VaultStage) => void;
  onProgress?: (progress: VaultProgress) => void;
}

export interface VaultSummary {
  notes: number;
  attachments: number;
  bytes: number;
  at: string;
}

export interface VaultRestoreCounts {
  notes: number;
  skipped: number;
  notebooks: number;
  /** Anexos baixados no proprio open; hoje sempre 0 (midia vem sob demanda). */
  attachments: number;
  /** Anexos que falharam no open; hoje sempre 0 (a nota avisa por anexo). */
  failedAttachments: number;
}

export interface VaultOpenResult {
  summary: VaultSummary;
  restored: VaultRestoreCounts;
  pushed: { notes: number; bytes: number } | null;
  created: boolean;
  /** Nada mudou no Drive: nao houve download nem aplicacao. */
  unchanged?: boolean;
}

export type { VaultErrorKind } from '@/core/vaultError';

/** Ultima falha de abertura/envio, para a tela e o diagnostico. */
let lastFailure: VaultFailure | null = null;

export function lastVaultFailure(): VaultFailure | null {
  return lastFailure;
}

export function clearVaultFailure(): void {
  lastFailure = null;
}

export class VaultSyncError extends Error {
  readonly kind: VaultErrorKind;

  constructor(kind: VaultErrorKind, message: string) {
    super(message);
    this.name = 'VaultSyncError';
    this.kind = kind;
  }
}

function notifyStage(options: VaultOptions, stage: VaultStage): void {
  try {
    options.onStage?.(stage);
  } catch {
    // a tela e so aviso; um callback quebrado nao derruba o sync
  }
}

function notifyProgress(options: VaultOptions, progress: VaultProgress): void {
  try {
    options.onProgress?.(progress);
  } catch {
    // idem
  }
}

function asVaultError(error: unknown): VaultSyncError {
  if (error instanceof VaultSyncError) return error;
  if (error instanceof DriveError) {
    if (error.kind === 'auth') return new VaultSyncError('auth', 'sessao do Google vencida');
    if (error.kind === 'config') return new VaultSyncError('config', 'Google nao configurado');
    if (error.kind === 'limit') return new VaultSyncError('limit', 'arquivo grande demais');
    if (error.kind === 'network') return new VaultSyncError('network', 'sem conexao com o Drive');
    return new VaultSyncError('http', error.message || `Drive HTTP ${error.status ?? '?'}`);
  }
  if (error instanceof Error && /codigo de recuperacao invalido/.test(error.message)) {
    return new VaultSyncError('corrupt', 'o cofre do Drive esta corrompido');
  }
  if (error instanceof Error && /Drive nao conectado/.test(error.message)) {
    return new VaultSyncError('auth', 'sessao do Google vencida');
  }
  if (
    error instanceof Error &&
    /FileNotFound|FileSystemFile\.open|ENOENT/i.test(error.message)
  ) {
    // Arquivo restaurado de um backup antigo que nao existe neste aparelho.
    // Nao e cofre corrompido; a nota em si continua valida.
    return new VaultSyncError('local', 'midia local indisponivel');
  }
  // Erro inesperado: guarda o motivo real (curto) em vez de esconder atras de
  // um texto generico. E o que permite dizer o que aconteceu na tela.
  const reason =
    error instanceof Error && error.message.trim()
      ? error.message.trim().slice(0, 140)
      : 'falha desconhecida';
  return new VaultSyncError('corrupt', reason);
}

interface VaultFiles {
  rootId: string;
  code: string;
  key: Uint8Array;
  vaultId: string;
  /** Uniao das notas do v2 com as do v1, para aplicar e regravar. */
  notes: VaultStateNote[];
  /** Notas exatamente como estavam no `backup.enc` (v1), para comparar. */
  legacyNotes: VaultSnapshotNote[];
  notebooks: VaultStateNotebook[];
  analyses: VaultState['analyses'];
  settings: VaultState['settings'];
  mobileKnowledge?: BackupKnowledge;
  manifest: VaultManifest | null;
  /** O manifest existia mas nao pode ser lido: nunca sobrescrever as cegas. */
  manifestCorrupt: boolean;
  created: boolean;
  keyWritten: boolean;
  backupWritten: boolean;
  stateWritten: boolean;
  legacyBytes: number;
  stateBytes: number;
  /** Os tres arquivos remotos estao iguais ao ultimo retrato aplicado. */
  unchanged?: boolean;
  /** Assinatura (id:modifiedTime:size) dos arquivos remotos lidos. */
  remoteRevision?: string;
}

function sortNotes<T extends { id: string }>(notes: readonly T[]): T[] {
  return [...notes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function sortNotebooks(notebooks: readonly VaultStateNotebook[]): VaultStateNotebook[] {
  return [...notebooks].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

async function readKey(
  client: DriveClient,
  rootId: string,
): Promise<{ code: string; key: Uint8Array; created: boolean }> {
  const file = await client.findChild(rootId, KEY_FILE);
  if (!file) {
    const code = newRecoveryCode(randomBytes);
    return { code, key: deriveVaultKey(code), created: true };
  }
  const bytes = await client.download(file.id, MAX_KEY_BYTES);
  const code = normalizeRecoveryCode(decoder.decode(bytes).trim());
  if (!isValidRecoveryCode(code)) throw new VaultSyncError('corrupt', 'o cofre do Drive esta corrompido');
  return { code, key: deriveVaultKey(code), created: false };
}

/**
 * A pasta do cofre na raiz. Com o escopo antigo (`drive.file`) um build podia
 * criar uma segunda `Dyarium` sem enxergar a do web. A regra do produto e uma
 * pasta so: se houver duplicata, vale a que tem `key.txt`; sem nenhuma, a mais
 * antiga. Nada e apagado.
 */
async function resolveVaultFolder(client: DriveClient): Promise<string> {
  const matches = await client.findFolders('root', VAULT_FOLDER);
  if (matches.length === 0) return client.ensureFolder(VAULT_FOLDER);

  const ordered = [...matches].sort((a, b) =>
    (a.createdTime ?? '').localeCompare(b.createdTime ?? ''),
  );
  let chosen = ordered[0].id;
  if (ordered.length > 1) {
    for (const folder of ordered) {
      if (await client.findChild(folder.id, KEY_FILE)) {
        chosen = folder.id;
        break;
      }
    }
    // Duplicata vazia e sobra de um build que nao enxergava a pasta do web.
    // So some a pasta sem nenhum filho; pasta com arquivo fica intacta.
    for (const folder of ordered) {
      if (folder.id === chosen) continue;
      try {
        if ((await client.list(folder.id)).length === 0) await client.delete(folder.id);
      } catch {
        // sem permissao para remover: fica como esta
      }
    }
  }
  return chosen;
}

/** Assinatura dos tres arquivos do cofre, sem baixar nenhum deles. */
async function remoteRevision(client: DriveClient, rootId: string): Promise<string> {
  const [backup, state, manifest] = await Promise.all([
    client.findChild(rootId, BACKUP_FILE),
    client.findChild(rootId, STATE_FILE),
    client.findChild(rootId, MANIFEST_FILE),
  ]);
  return [backup, state, manifest]
    .map((file) => (file ? `${file.id}:${file.modifiedTime ?? ''}:${file.size ?? ''}` : '-'))
    .join('|');
}

async function readFiles(
  client: DriveClient,
  rootId: string,
  options: VaultOptions,
  adoptRemote = false,
  skipUnchanged = false,
  reuseRemoteIfUnchanged = false,
): Promise<VaultFiles> {
  // Metadados primeiro, antes ate de ler a chave: o Drive devolve
  // `modifiedTime` e `size` sem baixar o corpo. Se os tres arquivos estao
  // iguais ao ultimo retrato lido, o primeiro plano nao faz nenhum download.
  const backup = await client.findChild(rootId, BACKUP_FILE);
  const stateFile = await client.findChild(rootId, STATE_FILE);
  const manifestFile = await client.findChild(rootId, MANIFEST_FILE);
  const revision = [backup, stateFile, manifestFile]
    .map((file) => (file ? `${file.id}:${file.modifiedTime ?? ''}:${file.size ?? ''}` : '-'))
    .join('|');
  const lastRevision = await getAppFlag(REMOTE_REVISION_FLAG);
  const lastRevisionAt = Number((await getAppFlag(REMOTE_REVISION_AT_FLAG)) ?? 0);
  const revisionIsCurrent =
    revision !== '-|-' &&
    lastRevision === revision &&
    Date.now() - lastRevisionAt < REUSE_REMOTE_MS;
  if (skipUnchanged && revision !== '-|-' && lastRevision === revision) {
    return {
      rootId,
      code: '',
      key: new Uint8Array(),
      vaultId: '',
      notes: [],
      legacyNotes: [],
      notebooks: [],
      analyses: undefined,
      settings: undefined,
      mobileKnowledge: undefined,
      manifest: null,
      manifestCorrupt: false,
      created: false,
      keyWritten: false,
      backupWritten: Boolean(backup),
      stateWritten: Boolean(stateFile),
      legacyBytes: 0,
      stateBytes: 0,
      unchanged: true,
      remoteRevision: revision,
    };
  }

  const { code, key, created } = await readKey(client, rootId);
  const vaultId = vaultIdFromCode(code);
  const known = await getAppFlag(VAULT_ID_FLAG);
  if (known && known !== vaultId && !adoptRemote) {
    // O aparelho ja pertence a outro cofre. Misturar os dois mandaria notas
    // deste diario para o Drive de outra conta; a tela oferece "usar este
    // cofre" quando o usuario confirma que a conta e a certa.
    throw new VaultSyncError('mismatch', 'este Drive tem outro cofre');
  }
  if (created && known) {
    throw new VaultSyncError('mismatch', 'o cofre deste aparelho nao esta neste Drive');
  }

  notifyStage(options, 'decrypting');
  notifyProgress(options, { stage: 'decrypting', done: 0, total: 1 });

  if (reuseRemoteIfUnchanged && revisionIsCurrent) {
    // Envio local com o Drive inalterado desde a ultima leitura: o banco local
    // ja contem o retrato remoto, entao nao baixa 3 MB para juntar de novo.
    // O manifest continua sendo lido porque ele descreve a midia do cofre.
    let manifest: VaultManifest | null = null;
    let manifestCorrupt = false;
    if (manifestFile) {
      try {
        manifest = parseVaultManifest(
          decoder.decode(await client.download(manifestFile.id, MAX_MANIFEST_BYTES)),
        );
      } catch {
        manifest = null;
        manifestCorrupt = true;
      }
    }
    return {
      rootId,
      code,
      key,
      vaultId,
      notes: [],
      legacyNotes: [],
      notebooks: [],
      analyses: undefined,
      settings: undefined,
      mobileKnowledge: undefined,
      manifest,
      manifestCorrupt,
      created,
      keyWritten: !created,
      backupWritten: Boolean(backup),
      stateWritten: Boolean(stateFile),
      legacyBytes: 0,
      stateBytes: 0,
      remoteRevision: revision,
    };
  }

  // O v1 e o arquivo que o app antigo entende. Le primeiro para o caso de o
  // `state.enc` ainda nao existir (cofre criado por uma versao anterior).
  let legacyNotes: VaultSnapshotNote[] = [];
  let legacyBytes = 0;
  if (backup) {
    const sealed = await client.download(backup.id, MAX_BACKUP_BYTES);
    legacyBytes = sealed.length;
    const opened = openBytes(sealed, key);
    const snapshot = parseVaultSnapshot(decoder.decode(opened));
    if (snapshot.vaultId && snapshot.vaultId !== vaultId) {
      throw new VaultSyncError('corrupt', 'o retrato do Drive e de outro cofre');
    }
    legacyNotes = snapshot.notes;
  }

  // O `state.enc` e o retrato completo do web (notas com transcricao, cadernos,
  // analises e ajustes). Ele manda quando existe; o v1 entra junto na uniao para
  // nao perder o que o app antigo escreveu depois da ultima vez.
  let state: VaultState | null = null;
  let stateBytes = 0;
  if (stateFile) {
    const sealed = await client.download(stateFile.id, MAX_STATE_BYTES);
    stateBytes = sealed.length;
    state = parseVaultState(decoder.decode(openBytes(sealed, key)));
    if (state.vaultId && state.vaultId !== vaultId) {
      throw new VaultSyncError('corrupt', 'o retrato do Drive e de outro cofre');
    }
  }

  const notes = mergeStateNotes(state?.notes ?? [], legacyNotes);
  const notebooks = state?.notebooks ?? [];

  let manifest: VaultManifest | null = null;
  let manifestCorrupt = false;
  if (manifestFile) {
    try {
      manifest = parseVaultManifest(decoder.decode(await client.download(manifestFile.id, MAX_MANIFEST_BYTES)));
    } catch {
      // Sem manifest ainda da para restaurar as notas do retrato; o envio,
      // porem, nao pode sobrescrever um manifesto que nao entendeu.
      manifest = null;
      manifestCorrupt = true;
    }
  }

  notifyProgress(options, { stage: 'decrypting', done: 1, total: 1 });
  return {
    rootId,
    code,
    key,
    vaultId,
    notes,
    legacyNotes,
    notebooks,
    analyses: state?.analyses,
    settings: state?.settings,
    mobileKnowledge: state?.mobileKnowledge,
    manifest,
    manifestCorrupt,
    created,
    keyWritten: !created,
    backupWritten: backup !== undefined,
    stateWritten: stateFile !== undefined,
    legacyBytes,
    stateBytes,
    remoteRevision: revision,
  };
}

async function applyPlan(
  plan: ReturnType<typeof planVaultRestore>,
  localNotes: Map<string, Recording>,
  options: VaultOptions,
): Promise<VaultRestoreCounts> {
  let notebooks = 0;
  for (const item of plan.notebooks) {
    try {
      await restoreLocalNotebook({
        id: item.id,
        name: item.name,
        color: '',
        isDefault: false,
        kind: item.kind,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } satisfies Notebook);
      notebooks += 1;
    } catch {
      // Caderno que falhou nao impede as notas; a nota cai no padrao.
    }
  }

  notifyStage(options, 'applying');
  notifyProgress(options, { stage: 'applying', done: 0, total: plan.notes.length });
  let applied = 0;
  for (const [index, note] of plan.notes.entries()) {
    const existing = localNotes.get(note.id) ?? null;
    await upsertRecording(recordingFromSnapshotNote(note, existing, await clockNow()));
    applied += 1;
    notifyProgress(options, { stage: 'applying', done: index + 1, total: plan.notes.length });
  }
  return {
    notes: applied,
    skipped: plan.skippedNotes,
    notebooks,
    attachments: 0,
    failedAttachments: 0,
  };
}

/**
 * Midia do cofre disponivel para uma nota. A midia nunca entra no caminho do
 * login: `ensureAttachmentFromDrive` le a chave e o manifest e baixa somente o
 * anexo pedido, quando o usuario toca no audio ou abre a imagem.
 */
interface VaultMedia {
  vaultId: string;
  key: Uint8Array;
  manifest: VaultManifest;
  /** Nome do arquivo em `attachments/` -> id no Drive. */
  driveIds: Map<string, string>;
}

/**
 * O manifest e claro e pequeno; guardar por alguns segundos evita baixa-lo de
 * novo quando a nota abre varias imagens de uma vez. Curto de proposito: um
 * anexo enviado agora pelo outro cliente precisa aparecer na proxima abertura.
 */
const MEDIA_TTL_MS = 15_000;

let mediaCache: { at: number; value: VaultMedia } | null = null;
let mediaPending: Promise<VaultMedia | null> | null = null;

/** Esquece a chave e o manifest guardados (sair da conta, trocar de cofre). */
export function resetVaultMediaCache(): void {
  mediaCache = null;
  mediaPending = null;
}

async function loadVaultMedia(client: DriveClient): Promise<VaultMedia | null> {
  const root = await client.findChild('root', VAULT_FOLDER);
  if (!root) return null;

  const keyFile = await client.findChild(root.id, KEY_FILE);
  // Sem `key.txt` nao ha cofre para ler: a criacao e papel do login.
  if (!keyFile) return null;
  const code = normalizeRecoveryCode(decoder.decode(await client.download(keyFile.id, MAX_KEY_BYTES)).trim());
  if (!isValidRecoveryCode(code)) throw new VaultSyncError('corrupt', 'o cofre do Drive esta corrompido');
  const key = deriveVaultKey(code);
  const vaultId = vaultIdFromCode(code);
  const known = await getAppFlag(VAULT_ID_FLAG);
  if (known && known !== vaultId) {
    throw new VaultSyncError('mismatch', 'este Drive tem outro cofre');
  }

  const manifestFile = await client.findChild(root.id, MANIFEST_FILE);
  if (!manifestFile) return null;
  let manifest: VaultManifest;
  try {
    manifest = parseVaultManifest(decoder.decode(await client.download(manifestFile.id, MAX_MANIFEST_BYTES)));
  } catch {
    // Manifest ilegivel nao vira erro de player: a nota avisa que o audio nao
    // carregou e tenta de novo na proxima abertura.
    return null;
  }

  // O `id` do manifest e o id do anexo no produto, nao o id do arquivo no
  // Drive. O que liga os dois e o nome do arquivo dentro de `attachments/`.
  const folder = await client.findChild(root.id, 'attachments');
  const listed = folder ? await client.list(folder.id) : [];
  const driveIds = new Map(listed.map((file) => [file.name, file.id]));

  return { vaultId, key, manifest, driveIds };
}

/** Uma leitura de chave/manifest por vez; os anexos de uma nota dividem a mesma. */
async function mediaFor(client: DriveClient): Promise<VaultMedia | null> {
  if (mediaCache && Date.now() - mediaCache.at < MEDIA_TTL_MS) return mediaCache.value;
  if (!mediaPending) {
    const pending = loadVaultMedia(client).then((value) => {
      if (value) mediaCache = { at: Date.now(), value };
      return value;
    });
    mediaPending = pending;
    pending
      .catch(() => undefined)
      .finally(() => {
        if (mediaPending === pending) mediaPending = null;
      });
  }
  return mediaPending;
}

/**
 * Baixa o anexo do cofre, decifra e grava no cache local com o id do produto.
 * O `<id>.<ext>` e exatamente o que `attachmentUri` procura, entao o player e o
 * editor encontram o arquivo sem saber que ele veio do Drive.
 */
async function storeVaultAttachment(
  client: DriveClient,
  media: VaultMedia,
  entry: VaultFileEntry,
): Promise<string> {
  const cached = cachedAttachmentUri(entry.id);
  if (cached) return cached;
  if (!attachmentKind(entry.content_type)) throw new Error('anexo sem tipo conhecido');

  const name = entry.path.split('/').pop() ?? '';
  const driveId = media.driveIds.get(name);
  if (!driveId) throw new Error('anexo ausente no Drive');

  const downloaded = await client.download(driveId, MAX_ATTACHMENT_BYTES);
  // v5 grava em claro; v3/v4 guardam um envelope `.enc` por arquivo.
  const plain = entry.path.endsWith('.enc')
    ? openBytes(downloaded, media.key)
    : downloaded;
  if (plain.length !== entry.size || sha256Hex(plain) !== entry.sha256) {
    throw new VaultSyncError('corrupt', 'anexo do Drive nao confere com o manifest');
  }
  // O aparelho pode ter trocado de cofre entre o toque e o fim do download.
  // Sem esta conferencia, um anexo do cofre antigo cairia no cache do novo.
  const known = await getAppFlag(VAULT_ID_FLAG);
  if (known && known !== media.vaultId) {
    throw new VaultSyncError('mismatch', 'este Drive tem outro cofre');
  }
  await saveCachedAttachment(entry.id, plain, entry.content_type ?? '');
  const uri = cachedAttachmentUri(entry.id);
  if (!uri) throw new Error('anexo nao gravado no aparelho');
  return uri;
}

export interface DriveAttachmentResult {
  /** Anexos que ficaram disponiveis no aparelho agora. */
  downloaded: number;
  /** Anexos do cofre que nao puderam ser baixados (a nota mostra o aviso). */
  failed: number;
  /** URI local do anexo pedido, quando `attachmentId` foi informado. */
  uri: string | null;
}

/** Um pedido identico em andamento e compartilhado; a falha nao fica guardada. */
const attachmentLoads = new Map<string, Promise<DriveAttachmentResult>>();

/**
 * Traz do cofre o anexo de uma nota, so quando ele e preciso.
 *
 * Com `attachmentId`, baixa somente aquele anexo (o audio que o usuario tocou).
 * Sem, baixa os anexos daquela nota (as imagens do corpo). Nada aqui toca no
 * banco de notas nem na fila do cofre: abrir o app e o login nao esperam por
 * isto, e uma falha de um anexo nao derruba os outros.
 */
export function ensureAttachmentFromDrive(
  entryId: string,
  attachmentId?: string,
): Promise<DriveAttachmentResult> {
  const cached = attachmentId ? cachedAttachmentUri(attachmentId) : null;
  if (cached) return Promise.resolve({ downloaded: 0, failed: 0, uri: cached });
  const key = `${entryId}\n${attachmentId ?? ''}`;
  const running = attachmentLoads.get(key);
  if (running) return running;
  const task = loadVaultAttachments(entryId, attachmentId);
  attachmentLoads.set(key, task);
  void task
    .catch(() => undefined)
    .finally(() => {
      if (attachmentLoads.get(key) === task) attachmentLoads.delete(key);
    });
  return task;
}

async function loadVaultAttachments(
  entryId: string,
  attachmentId?: string,
): Promise<DriveAttachmentResult> {
  try {
    const client = new DriveClient((force) => getDriveAccessToken(force));
    const media = await mediaFor(client);
    if (!media) return { downloaded: 0, failed: 0, uri: null };

    const entries = listVaultAttachments(media.manifest).filter(
      (entry) =>
        entry.entry_id === entryId && (attachmentId === undefined || entry.id === attachmentId),
    );

    let downloaded = 0;
    let failed = 0;
    let uri: string | null = null;
    for (const entry of entries) {
      try {
        const saved = await storeVaultAttachment(client, media, entry);
        downloaded += 1;
        if (entry.id === attachmentId) uri = saved;
      } catch (error) {
        // Sessao ou cofre trocado sao do app inteiro; arquivo ausente,
        // corrompido ou que nao confere com o manifest e so daquele anexo.
        const vaultKind = error instanceof VaultSyncError ? error.kind : null;
        if (
          vaultKind === 'auth' ||
          vaultKind === 'mismatch' ||
          (error instanceof DriveError && error.kind === 'auth')
        ) {
          throw error;
        }
        failed += 1;
      }
    }
    return { downloaded, failed, uri };
  } catch (error) {
    throw asVaultError(error);
  }
}

function summarize(
  manifest: VaultManifest | null,
  notes: number,
  backupBytes: number,
): VaultSummary {
  if (!manifest) {
    return { notes, attachments: 0, bytes: backupBytes, at: new Date().toISOString() };
  }
  let layoutNotes = 0;
  let attachments = 0;
  let bytes = 0;
  for (const file of manifest.files) {
    if (file.kind === 'note' || file.kind === 'chapter') layoutNotes += 1;
    if (file.kind === 'attachment') attachments += 1;
    bytes += file.size;
  }
  return {
    // O retrato e a verdade do que esta no Drive; o layout pode estar um passo
    // atras (o app acabou de subir notas que o web ainda nao reorganizou).
    notes: Math.max(notes, layoutNotes),
    attachments,
    bytes: Math.max(bytes, backupBytes),
    at: new Date().toISOString(),
  };
}

/** Contagem por caderno para o retrato, igual ao que o web deriva do banco. */
function notebookCounts(
  notes: readonly VaultStateNote[],
): Map<string, { notes: number; chapters: number }> {
  const counts = new Map<string, { notes: number; chapters: number }>();
  for (const note of notes) {
    const id = note.notebookId ?? DEFAULT_NOTEBOOK_ID;
    const current = counts.get(id) ?? { notes: 0, chapters: 0 };
    current.notes += 1;
    if (note.chapterKind) current.chapters += 1;
    counts.set(id, current);
  }
  return counts;
}

interface PushResult {
  pushed: { notes: number; bytes: number } | null;
  mergedNotes: VaultStateNote[];
  mergedNotebooks: VaultStateNotebook[];
  legacyBytes: number;
  stateBytes: number;
}

interface PlannedVaultMedia {
  id: string;
  entryId: string;
  uri: string;
  contentType: string;
}

const MEDIA_TYPE_BY_EXTENSION: Record<string, string> = {
  aac: 'audio/aac',
  adts: 'audio/aac',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  webm: 'audio/webm',
  weba: 'audio/webm',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  avif: 'image/avif',
};

function extensionOf(path: string): string {
  return path.split('?')[0].split('.').pop()?.toLowerCase() ?? '';
}

function mediaContentType(name: string): string | null {
  return MEDIA_TYPE_BY_EXTENSION[extensionOf(name)] ?? null;
}

function extensionForContentType(contentType: string): string {
  const base = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  const known = Object.entries(MEDIA_TYPE_BY_EXTENSION).find(([, type]) => type === base)?.[0];
  if (known) return known;
  return extensionOf(contentType) || 'bin';
}

/**
 * Planeja os bytes locais que precisam ir para o Drive e reescreve o markdown
 * para usar o id portatil do anexo. Nada e lido do disco aqui: o URI apenas
 * indica o que sera carregado, um arquivo por vez, no envio.
 */
export function planVaultMedia(
  recordings: readonly Recording[],
): { media: PlannedVaultMedia[]; markdownById: Record<string, string> } {
  const media = new Map<string, PlannedVaultMedia>();
  const markdownById: Record<string, string> = {};

  // Um arquivo restaurado de backup antigo pode nao existir mais no aparelho.
  // A nota continua valendo e sobe mesmo assim: a midia ausente fica de fora,
  // nunca derruba o envio inteiro nem perde o texto.
  const add = (
    entryId: string,
    id: string,
    uri: string | null | undefined,
    contentType: string | null,
  ): boolean => {
    if (media.has(id)) return true;
    if (!contentType || !fileHasBytes(uri)) return false;
    media.set(id, { id, entryId, uri: uri as string, contentType });
    return true;
  };

  for (const recording of recordings) {
    let markdown = recording.text ?? '';
    const files = new Map(sessionFiles(recording.id).map((file) => [file.name, file.uri]));
    const attachments = recording.attachments ?? {};
    const idFor = (name: string) =>
      attachments[name] ?? stableAttachmentId(recording.id, name);

    const localNames = new Set<string>();
    for (const match of markdown.matchAll(/!\[[^\]]*\]\(local:([^)\s]+)\)/g)) {
      if (match[1]) localNames.add(match[1]);
    }
    for (const match of markdown.matchAll(/!audio\[local:([^\]\s]+)\]/g)) {
      if (match[1]) localNames.add(match[1]);
    }
    for (const name of localNames) {
      const id = idFor(name);
      const added = add(
        recording.id,
        id,
        files.get(name) ?? cachedAttachmentUri(id),
        mediaContentType(name),
      );
      // Sem o arquivo, a referencia `local:` fica como esta: trocar por um id
      // de anexo que nao subiu criaria um link quebrado no web.
      if (added) markdown = markdown.split(`local:${name}`).join(`attachment:${id}`);
    }

    // Anexos que ja tem id no corpo mas continuam no cache local tambem precisam
    // de uma copia no Drive: perder o cache sem essa copia perderia a midia.
    for (const match of markdown.matchAll(/attachment:([A-Za-z0-9_-]+)/g)) {
      const id = match[1];
      if (!id || media.has(id)) continue;
      const name = Object.entries(attachments).find(([, value]) => value === id)?.[0];
      const uri = (name ? files.get(name) : undefined) ?? cachedAttachmentUri(id);
      const contentType = name ? mediaContentType(name) : uri ? mediaContentType(uri) : null;
      add(recording.id, id, uri, contentType);
    }

    // O audio principal pode viver fora do corpo (nota antiga). O byte ainda e
    // do aparelho e precisa entrar no cofre junto com os demais.
    const primaryName = baseName(recording.filePath);
    if (primaryName && storageFileKind(primaryName) === 'audio') {
      const id =
        recording.serverAttachmentId ??
        attachments[primaryName] ??
        stableAttachmentId(recording.id, primaryName);
      add(recording.id, id, recording.filePath, mediaContentType(primaryName));
    }

    markdownById[recording.id] = markdown;
  }

  return { media: [...media.values()], markdownById };
}

/** Sobe um anexo local por vez, em claro, no formato v5 do cofre. */
async function uploadVaultMedia(
  client: DriveClient,
  rootId: string,
  media: readonly PlannedVaultMedia[],
  manifest: VaultManifest | null,
): Promise<VaultFileEntry[]> {
  if (media.length === 0) return [];
  const existing = new Set(
    (manifest?.files ?? [])
      .filter((file) => file.kind === 'attachment')
      .map((file) => file.id),
  );
  const folderId = await client.ensureFolder('attachments', rootId);
  const added: VaultFileEntry[] = [];
  for (const item of media) {
    // O anexo e imutavel: um id que ja esta no manifest nao precisa ser reenviado.
    if (existing.has(item.id)) continue;
    let bytes: Uint8Array;
    try {
      bytes = await readFileBytes(item.uri);
    } catch {
      // O arquivo sumiu entre o planejamento e a leitura. A nota ainda sobe;
      // a midia fica para a proxima se o arquivo voltar.
      continue;
    }
    if (bytes.length === 0) continue;
    const extension = extensionForContentType(item.contentType);
    const path = `attachments/${item.id}.${extension}`;
    await client.put(folderId, `${item.id}.${extension}`, bytes, item.contentType);
    added.push({
      path,
      id: item.id,
      kind: 'attachment',
      sha256: sha256Hex(bytes),
      size: bytes.length,
      updated_at: new Date().toISOString(),
      entry_id: item.entryId,
      content_type: item.contentType,
    });
    existing.add(item.id);
  }
  return added;
}

function mergeKnowledge(
  local: BackupKnowledge,
  remote: BackupKnowledge | undefined,
): BackupKnowledge {
  if (!remote) return local;
  const byKey = <T>(left: readonly T[], right: readonly T[], key: (item: T) => string): T[] => {
    const merged = new Map<string, T>();
    for (const item of right) merged.set(key(item), item);
    for (const item of left) merged.set(key(item), item);
    return [...merged.values()];
  };
  return {
    analyses: byKey(local.analyses, remote.analyses, (item) => item.entryId),
    analysisChunks: byKey(
      local.analysisChunks,
      remote.analysisChunks,
      (item) => `${item.entryId}\n${item.blockIndex}`,
    ),
    entities: byKey(local.entities, remote.entities, (item) => item.id),
    entityAliases: byKey(local.entityAliases, remote.entityAliases, (item) => item.id),
    entryEntities: byKey(
      local.entryEntities,
      remote.entryEntities,
      (item) => `${item.entryId}\n${item.entityId}`,
    ),
    ownerAliases: byKey(local.ownerAliases, remote.ownerAliases, (item) => item.name),
    entityRejections: byKey(
      local.entityRejections,
      remote.entityRejections,
      (item) => `${item.kind}\n${item.nameKey}`,
    ),
    graphLayout: byKey(local.graphLayout, remote.graphLayout, (item) => item.key),
    transcriptSync: byKey(local.transcriptSync, remote.transcriptSync, (item) => item.entryId),
    analysisSync: byKey(local.analysisSync, remote.analysisSync, (item) => item.entryId),
    transcriptSyncEnv: byKey(
      local.transcriptSyncEnv,
      remote.transcriptSyncEnv,
      (item) => `${item.serverId}\n${item.entryId}`,
    ),
    analysisSyncEnv: byKey(
      local.analysisSyncEnv,
      remote.analysisSyncEnv,
      (item) => `${item.serverId}\n${item.entryId}`,
    ),
    ...((local.author ?? remote.author)
      ? { author: local.author ?? remote.author }
      : {}),
  };
}

function analysesFromKnowledge(knowledge: BackupKnowledge): VaultStateAnalysis[] {
  const rows: VaultStateAnalysis[] = [];
  for (const item of knowledge.analyses) {
    try {
      rows.push({
        entry_id: item.entryId,
        analysis: JSON.parse(item.payload) as Record<string, unknown>,
        origin: item.origin,
        ...(item.contentHash ? { contentHash: item.contentHash } : {}),
      });
    } catch {
      // Payload local invalido nao impede o resto do cofre de subir.
    }
  }
  return rows;
}

const EMPTY_KNOWLEDGE: BackupKnowledge = {
  analyses: [],
  analysisChunks: [],
  entities: [],
  entityAliases: [],
  entryEntities: [],
  ownerAliases: [],
  entityRejections: [],
  graphLayout: [],
  transcriptSync: [],
  analysisSync: [],
  transcriptSyncEnv: [],
  analysisSyncEnv: [],
};

function hasKnowledgeContent(knowledge: BackupKnowledge): boolean {
  return (
    knowledge.analyses.length > 0 ||
    knowledge.analysisChunks.length > 0 ||
    knowledge.entities.length > 0 ||
    knowledge.entityAliases.length > 0 ||
    knowledge.entryEntities.length > 0 ||
    knowledge.ownerAliases.length > 0 ||
    knowledge.entityRejections.length > 0 ||
    knowledge.graphLayout.length > 0 ||
    knowledge.author !== undefined
  );
}

function knowledgeFromFiles(files: VaultFiles): BackupKnowledge {
  const base = files.mobileKnowledge ?? EMPTY_KNOWLEDGE;
  const analyses = new Map(base.analyses.map((item) => [item.entryId, item]));
  for (const row of files.analyses ?? []) {
    if (analyses.has(row.entry_id)) continue;
    analyses.set(row.entry_id, {
      entryId: row.entry_id,
      title: '',
      recordedAt: '',
      payload: JSON.stringify(row.analysis),
      fetchedAt: '',
      origin: row.origin ?? 'server',
      ...(row.contentHash ? { contentHash: row.contentHash } : {}),
    });
  }
  return { ...base, analyses: [...analyses.values()] };
}

/**
 * Sobe o retrato unido: o v1 (so notas, para o app antigo) e o v2 completo no
 * `state.enc`. Analises e ajustes que ja estavam no Drive voltam intactos e o
 * conhecimento do aparelho vai junto no bloco `mobileKnowledge`.
 */
async function pushVault(
  client: DriveClient,
  files: VaultFiles,
  options: VaultOptions,
): Promise<PushResult> {
  notifyStage(options, 'sending');
  notifyProgress(options, { stage: 'sending', done: 0, total: 1 });
  if (files.manifestCorrupt) {
    throw new VaultSyncError('corrupt', 'manifest do Drive invalido; nada foi sobrescrito');
  }

  const localRecordings = await listRecordings(false);
  const mediaPlan = planVaultMedia(localRecordings);
  const localNotes = stateNotesFromRecordings(localRecordings).map((note) => ({
    ...note,
    text: mediaPlan.markdownById[note.id] ?? note.text,
  }));
  const mergedNotes = mergeStateNotes(localNotes, files.notes);
  const localNotebooks = notebooksToState(
    await listNotebooks(),
    notebookCounts(localNotes),
  );
  const mergedNotebooks = mergeStateNotebooks(localNotebooks, files.notebooks);

  const entryKeys = new Set(mergedNotes.map((note) => note.id));
  for (const recording of localRecordings) {
    entryKeys.add(recording.id);
    if (recording.entryId) entryKeys.add(recording.entryId);
  }
  const localKnowledge = mergeKnowledge(
    filterKnowledge(await exportBackupKnowledge(), entryKeys),
    files.mobileKnowledge,
  );
  const knowledgeHasContent = hasKnowledgeContent(localKnowledge);
  const analyses = new Map<string, VaultStateAnalysis>();
  for (const row of files.analyses ?? []) analyses.set(row.entry_id, row);
  for (const row of analysesFromKnowledge(localKnowledge)) analyses.set(row.entry_id, row);
  const mergedAnalyses = [...analyses.values()].sort((a, b) =>
    a.entry_id.localeCompare(b.entry_id),
  );

  const legacy = sortNotes(mergedNotes.map(notesSnapshotNoteFromState));
  const remoteLegacy = sortNotes(files.legacyNotes);
  const legacyChanged =
    !files.backupWritten || JSON.stringify(legacy) !== JSON.stringify(remoteLegacy);

  const remoteCanonical = JSON.stringify({
    notes: sortNotes(files.notes),
    notebooks: sortNotebooks(files.notebooks),
    analyses: files.analyses ?? [],
    mobileKnowledge: files.mobileKnowledge ?? null,
  });
  const localCanonical = JSON.stringify({
    notes: mergedNotes,
    notebooks: mergedNotebooks,
    analyses: mergedAnalyses,
    mobileKnowledge: knowledgeHasContent ? localKnowledge : null,
  });
  const stateChanged = !files.stateWritten || remoteCanonical !== localCanonical;

  if (!files.keyWritten) {
    await client.put(
      files.rootId,
      KEY_FILE,
      encoder.encode(formatRecoveryCode(files.code)),
      'text/plain',
    );
    files.keyWritten = true;
  }

  const addedMedia = await uploadVaultMedia(
    client,
    files.rootId,
    mediaPlan.media,
    files.manifest,
  );
  if (addedMedia.length > 0) {
    const filesById = new Map<string, VaultFileEntry>();
    for (const entry of files.manifest?.files ?? []) filesById.set(`${entry.path}\n${entry.id}`, entry);
    for (const entry of addedMedia) filesById.set(`${entry.path}\n${entry.id}`, entry);
    const manifest: VaultManifest = {
      version: 5,
      vault_id: files.vaultId,
      updated_at: new Date().toISOString(),
      files: [...filesById.values()].sort((a, b) => a.path.localeCompare(b.path)),
    };
    await client.put(
      files.rootId,
      MANIFEST_FILE,
      encoder.encode(JSON.stringify(manifest)),
      'application/json',
    );
    files.manifest = manifest;
  }

  let legacyBytes = files.legacyBytes;
  let stateBytes = files.stateBytes;

  if (legacyChanged) {
    const snapshot: VaultSnapshot = {
      version: 1,
      vaultId: files.vaultId,
      createdAt: new Date().toISOString(),
      notes: legacy,
    };
    const plain = encoder.encode(JSON.stringify(snapshot));
    if (plain.length > MAX_BACKUP_BYTES) {
      throw new VaultSyncError('limit', 'o retrato de notas e grande demais');
    }
    const sealed = sealBytes(plain, files.key, randomBytes);
    await client.put(files.rootId, BACKUP_FILE, sealed);
    legacyBytes = sealed.length;
    files.backupWritten = true;
    files.legacyNotes = legacy;
  }

  if (stateChanged) {
    const state: VaultState = {
      version: 2,
      vaultId: files.vaultId,
      createdAt: new Date().toISOString(),
      notes: mergedNotes,
      notebooks: mergedNotebooks,
      ...(mergedAnalyses.length > 0 ? { analyses: mergedAnalyses } : {}),
      ...(knowledgeHasContent ? { mobileKnowledge: localKnowledge } : {}),
      ...(files.settings !== undefined ? { settings: files.settings } : {}),
    };
    const plain = encoder.encode(JSON.stringify(state));
    if (plain.length > MAX_STATE_BYTES) {
      throw new VaultSyncError('limit', 'o retrato completo e grande demais');
    }
    const sealed = sealBytes(plain, files.key, randomBytes);
    await client.put(files.rootId, STATE_FILE, sealed);
    stateBytes = sealed.length;
    files.stateWritten = true;
  }

  notifyProgress(options, { stage: 'sending', done: 1, total: 1 });
  return {
    pushed:
      legacyChanged || stateChanged
        ? { notes: mergedNotes.length, bytes: legacyBytes + stateBytes }
        : null,
    mergedNotes,
    mergedNotebooks,
    legacyBytes,
    stateBytes,
  };
}

/**
 * Aplica os cadernos do retrato antes das notas: a nota restaurada precisa de
 * um caderno que exista. O mais novo por `updated_at` vence; caderno local mais
 * novo (ou apagado depois) fica como esta.
 */
async function applyVaultNotebooks(
  remote: readonly VaultStateNotebook[],
  known: Set<string>,
): Promise<number> {
  if (remote.length === 0) return 0;
  const local = new Map((await listNotebooks()).map((notebook) => [notebook.id, notebook]));
  let applied = 0;
  for (const item of remote) {
    const existing = local.get(item.id);
    if (existing && Date.parse(existing.updatedAt) >= Date.parse(item.updated_at)) {
      known.add(existing.id);
      continue;
    }
    try {
      await mergeNotebookFromDrive(notebookFromState(item));
      known.add(item.id);
      applied += 1;
    } catch {
      // Caderno que falhou nao impede as notas; a nota cai no padrao.
    }
  }
  return applied;
}

/** Etapas do passo de sincronizacao; auto-sync sobe sem reaplicar o retrato. */
export interface VaultOpenOptions extends VaultOptions {
  /** Falso no envio automatico: le, une e grava, sem reaplicar no aparelho. */
  apply?: boolean;
  /**
   * Nao baixa o retrato quando `state.enc`, `backup.enc` e o manifest estao
   * iguais ao ultimo lido. O auto-sync de primeiro plano usa isto para nao
   * puxar a biblioteca inteira a cada abertura.
   */
  skipUnchanged?: boolean;
  /**
   * Num envio local, se os arquivos remotos estao iguais aos do ultimo retrato
   * lido ha menos de 15 min, sobe a uniao local sem baixar `state.enc` e
   * `backup.enc` de novo. O banco local ja contem o retrato anterior.
   */
  reuseRemoteIfUnchanged?: boolean;
  /**
   * Espera o envio do retrato antes de voltar. O login passa `false`: a tela
   * abre com as notas e o envio (com o resumo novo) segue no auto-sync.
   */
  push?: boolean;
  /**
   * O aparelho tinha outro cofre (conta/troca de chave) e o usuario confirmou
   * que este Drive e o certo. A uniao local entra neste cofre e a marca antiga
   * e trocada no fim da abertura.
   */
  adoptRemote?: boolean;
}

/**
 * Fila unica das operacoes do cofre. Duas leituras seguidas de gravacao (auto e
 * manual) precisam ver o que a outra deixou; em paralelo, a uniao calculada por
 * uma poderia nao incluir a mudanca da outra.
 */
let vaultQueue: Promise<unknown> = Promise.resolve();

function withVaultLock<T>(task: () => Promise<T>): Promise<T> {
  const run = vaultQueue.then(task, task);
  vaultQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Aplica cadernos e notas do retrato. Anexo nenhum e baixado aqui: a midia de
 * uma nota vem sob demanda, quando o usuario toca no audio ou abre a imagem.
 */
async function applyVaultNotes(
  files: VaultFiles,
  options: VaultOptions,
): Promise<VaultRestoreCounts> {
  const allNotes = await listRecordings(true);
  const localNotes = new Map(allNotes.map((note) => [note.id, note]));
  const knownNotebooks = new Set((await listNotebooks()).map((notebook) => notebook.id));
  const notebooks = await applyVaultNotebooks(files.notebooks, knownNotebooks);

  const plan = planVaultRestore({
    // A uniao v2+v1 e a lista de notas vivas do cofre.
    snapshot: {
      version: 1,
      vaultId: files.vaultId,
      createdAt: new Date().toISOString(),
      notes: files.notes,
    },
    manifest: files.manifest,
    localNotes,
    knownNotebooks,
    // O cache local so e consultado quando o usuario pede um anexo.
    existingAttachmentIds: new Set(),
  });

  const counts = await applyPlan(plan, localNotes, options);
  counts.notebooks += notebooks;

  // Analises e curadoria do mapa voltam junto com as notas. Sem isso, sair e
  // entrar de novo devolvia as notas mudas e com o mapa zerado.
  const entryKeys = new Set<string>([
    ...files.notes.map((note) => note.id),
    ...localNotes.keys(),
  ]);
  const knowledge = filterKnowledge(knowledgeFromFiles(files), entryKeys);
  if (hasKnowledgeContent(knowledge)) await importBackupKnowledge(knowledge);
  return counts;
}

/**
 * Abre o cofre: le, aplica e (por padrao) sobe a uniao. Tambem cria o cofre
 * quando o Drive ainda nao tem `key.txt` (primeiro login de todos).
 *
 * Uma fila unica serializa abertura, envio automatico e o "sair": dois clientes
 * do mesmo aparelho lendo e gravando o mesmo retrato ao mesmo tempo poderiam
 * gravar por cima da uniao que o outro acabou de calcular.
 *
 * O login usa `push: false`: a tela abre assim que as notas sao aplicadas e o
 * envio do retrato continua em segundo plano.
 */
export async function openDriveVault(options: VaultOpenOptions = {}): Promise<VaultOpenResult> {
  return withVaultLock(() => openDriveVaultLocked(options));
}

async function openDriveVaultLocked(options: VaultOpenOptions): Promise<VaultOpenResult> {
  let stage: string = 'reading';
  // Encapsula o onStage para saber onde falhou sem mudar cada chamada.
  const tracked: VaultOpenOptions = {
    ...options,
    onStage: (next) => {
      stage = next;
      options.onStage?.(next);
    },
  };
  try {
    const client = new DriveClient((force) => getDriveAccessToken(force));
    notifyStage(tracked, 'reading');
    notifyProgress(tracked, { stage: 'reading', done: 0, total: 0 });
    const rootId = await resolveVaultFolder(client);
    const files = await readFiles(
      client,
      rootId,
      tracked,
      options.adoptRemote === true,
      options.skipUnchanged === true,
      options.reuseRemoteIfUnchanged === true,
    );

    let restored: VaultRestoreCounts = {
      notes: 0,
      skipped: 0,
      notebooks: 0,
      attachments: 0,
      failedAttachments: 0,
    };
    if (files.unchanged) {
      // Nada mudou no Drive: devolve o resumo guardado sem aplicar nem subir.
      await setAppFlag(REMOTE_REVISION_AT_FLAG, String(Date.now()));
      const stored = await getAppFlag(SUMMARY_FLAG).catch(() => null);
      let summary: VaultSummary = {
        notes: 0,
        attachments: 0,
        bytes: 0,
        at: new Date().toISOString(),
      };
      if (stored) {
        try {
          summary = JSON.parse(stored) as VaultSummary;
        } catch {
          // resumo antigo ilegivel: o zero e inofensivo, nada foi aplicado
        }
      }
      return { summary, restored, pushed: null, created: false, unchanged: true };
    }
    const apply = options.apply !== false;
    if (apply) {
      restored = await applyVaultNotes(files, tracked);
    }

    // O cofre lido pertence a outro id? A midia guardada nao serve mais.
    if (mediaCache && mediaCache.value.vaultId !== files.vaultId) resetVaultMediaCache();

    let pushed: VaultOpenResult['pushed'] = null;
    let notesInVault = files.notes.length;
    let bytes = files.legacyBytes + files.stateBytes;

    if (options.push === false) {
      // Caminho do login: nada de esperar o retrato inteiro subir. O envio de
      // fundo (auto-sync) grava o retrato e atualiza o resumo.
      if (files.created) {
        // A chave e a identidade do cofre e custa uma requisicao pequena; sem
        // ela, um login novo criaria outro cofre a cada abertura.
        await client.put(
          rootId,
          KEY_FILE,
          encoder.encode(formatRecoveryCode(files.code)),
          'text/plain',
        );
        files.keyWritten = true;
      }
      if (apply) {
        notesInVault = Math.max(notesInVault, (await listRecordings(false)).length);
      }
    } else {
      const result = await pushVault(client, files, tracked);
      pushed = result.pushed;
      notesInVault = result.mergedNotes.length;
      bytes = result.legacyBytes + result.stateBytes;
    }

    const summary = summarize(files.manifest, notesInVault, bytes);
    await setAppFlag(VAULT_ID_FLAG, files.vaultId);
    await setAppFlag(SUMMARY_FLAG, JSON.stringify(summary));
    // Depois de um envio os arquivos remotos mudaram: a assinatura gravada tem
    // que ser a nova, senao o proximo primeiro plano baixa tudo de novo.
    const revision = pushed
      ? await remoteRevision(client, rootId).catch(() => null)
      : files.remoteRevision;
    if (revision) await setAppFlag(REMOTE_REVISION_FLAG, revision);
    if (revision) await setAppFlag(REMOTE_REVISION_AT_FLAG, String(Date.now()));

    lastFailure = null;
    return { summary, restored, pushed, created: files.created };
  } catch (error) {
    const failure = asVaultError(error);
    lastFailure = {
      kind: failure.kind,
      stage,
      reason: failure.message,
      at: new Date().toISOString(),
    };
    throw failure;
  }
}

/**
 * Antes de sair da conta: sobe o retrato completo, le de volta e confere que
 * toda nota e caderno locais chegaram. Qualquer falha vira erro e nada e
 * apagado; a verificacao e o que permite apagar o cache com seguranca.
 */
export async function ensureVaultBackedUp(): Promise<{ notes: number; notebooks: number }> {
  return withVaultLock(() => ensureVaultBackedUpLocked());
}

async function ensureVaultBackedUpLocked(): Promise<{ notes: number; notebooks: number }> {
  try {
    const client = new DriveClient((force) => getDriveAccessToken(force));
    const rootId = await resolveVaultFolder(client);
    const files = await readFiles(client, rootId, {});
    const pushed = await pushVault(client, files, {});

    const check = await readFiles(client, rootId, {});
    const localRecordings = await listRecordings(false);
    const localStateNotes = stateNotesFromRecordings(localRecordings);
    const remoteNotes = new Map(check.notes.map((note) => [note.id, note]));
    for (const note of localStateNotes) {
      const remote = remoteNotes.get(note.id);
      if (!remote || Date.parse(remote.updatedAt) < Date.parse(note.updatedAt)) {
        throw new VaultSyncError('http', 'o Drive nao confirmou o retrato');
      }
    }
    const remoteNotebooks = new Map(check.notebooks.map((notebook) => [notebook.id, notebook]));
    for (const notebook of notebooksToState(await listNotebooks())) {
      const remote = remoteNotebooks.get(notebook.id);
      if (!remote || Date.parse(remote.updated_at) < Date.parse(notebook.updated_at)) {
        throw new VaultSyncError('http', 'o Drive nao confirmou os cadernos');
      }
    }

    // Um retrato sem os bytes nao autoriza apagar o aparelho. Confere o
    // manifesto e a pasta de anexos, nao so a lista de notas.
    const localMedia = planVaultMedia(localRecordings).media;
    if (localMedia.length > 0) {
      const manifest = check.manifest;
      if (!manifest) {
        throw new VaultSyncError('http', 'o Drive nao confirmou o manifesto das midias');
      }
      const folder = await client.findChild(rootId, 'attachments');
      const names = new Set(
        folder ? (await client.list(folder.id)).map((file) => file.name) : [],
      );
      for (const item of localMedia) {
        const entry = manifest.files.find(
          (file) => file.kind === 'attachment' && file.id === item.id,
        );
        const name = entry?.path.split('/').pop();
        if (!entry || !name || !names.has(name)) {
          throw new VaultSyncError('http', 'o Drive nao confirmou uma midia local');
        }
      }
    }

    // O que o aparelho sabe alem das notas tambem precisa estar no retrato.
    const keys = new Set(localStateNotes.map((note) => note.id));
    for (const recording of localRecordings) {
      keys.add(recording.id);
      if (recording.entryId) keys.add(recording.entryId);
    }
    const localKnowledge = filterKnowledge(await exportBackupKnowledge(), keys);
    if (hasKnowledgeContent(localKnowledge)) {
      const remote = check.mobileKnowledge;
      if (
        !remote ||
        localKnowledge.analyses.some(
          (item) => !remote.analyses.some((other) => other.entryId === item.entryId),
        ) ||
        localKnowledge.entities.some(
          (item) => !remote.entities.some((other) => other.id === item.id),
        ) ||
        localKnowledge.entityAliases.some(
          (item) => !remote.entityAliases.some((other) => other.id === item.id),
        ) ||
        localKnowledge.entityRejections.some(
          (item) =>
            !remote.entityRejections.some(
              (other) => other.kind === item.kind && other.nameKey === item.nameKey,
            ),
        ) ||
        localKnowledge.graphLayout.some(
          (item) => !remote.graphLayout.some((other) => other.key === item.key),
        ) ||
        (localKnowledge.author !== undefined && remote.author === undefined)
      ) {
        throw new VaultSyncError('http', 'o Drive nao confirmou o conhecimento local');
      }
    }
    return { notes: pushed.mergedNotes.length, notebooks: pushed.mergedNotebooks.length };
  } catch (error) {
    throw asVaultError(error);
  }
}

/** Ultimo resumo conhecido; nao toca na rede. */
export async function readVaultSummary(): Promise<VaultSummary | null> {
  try {
    const raw = await getAppFlag(SUMMARY_FLAG);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VaultSummary;
    if (
      typeof parsed?.notes !== 'number' ||
      typeof parsed?.attachments !== 'number' ||
      typeof parsed?.bytes !== 'number' ||
      typeof parsed?.at !== 'string'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
