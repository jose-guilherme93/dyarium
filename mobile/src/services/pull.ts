/**
 * Pull das notas do servidor para o app.
 *
 * - Adiciona entradas que ainda nao existem localmente (casadas por id local e
 *   por entryId), com o corpo da nota convertido em markdown.
 * - Atualiza as que ja existem quando o servidor mudou o texto, o titulo, a data
 *   ou o arquivamento (edicao feita no dashboard). A ultima edicao vence: nota
 *   limpa aceita a versao nova; nota com edicao pendente so perde o campo que o
 *   servidor gravou depois da ultima edicao local.
 * - Remove do app as notas que o servidor confirma como apagadas (a lixeira dele).
 *   Uma entrada ausente da lista NAO apaga nada: e o que protege o aparelho de um
 *   servidor novo, reinstalado ou restaurado.
 *
 * Best-effort e idempotente. Devolve quantas mudancas houve.
 */

import { DyariumApi, type FetchLike, type ServerEntry } from '@/core/api';
import {
  chapterFieldsDiffer,
  chapterFieldsOf,
  duplicateEntryRecordings,
  entryToRecording,
  isBlankServerEntry,
  mergeServerNote,
  recordingsDeletedOnServer,
} from '@/core/pull';
import type { Recording } from '@/core/types';

import { observeVersion } from './clock';
import {
  deleteRecordingRow,
  listRecordings,
  updateChapterFields,
  upsertRecording,
} from './db';
import { refreshAuthorSettings } from './authorSettings';
import { syncServerAnalyses } from './analysis';
import { syncServerTranscripts } from './transcripts';
import { deleteSessionFiles } from './files';
import { syncEntities } from './entitySync';
import { pullNotebooks } from './notebookSync';
import { loadServerConfig } from './secure';
import { traced } from './trace';

const doFetch = globalThis.fetch as unknown as FetchLike;

/** Evita dois pulls ao mesmo tempo (o periodico e o de foco podem se cruzar). */
let pulling = false;

export async function pullServerEntries(): Promise<number> {
  if (pulling) return 0;
  pulling = true;
  try {
    return await traced('sync.pull', 'sync', pullOnce);
  } finally {
    pulling = false;
  }
}

const PULL_PAGE_SIZE = 500;
// Teto de seguranca: uma biblioteca absurda nao pode prender o app num laco.
const PULL_MAX_PAGES = 100;

interface PagedResult {
  items: ServerEntry[];
  /** false quando o teto de paginas foi atingido: a lista veio incompleta. */
  complete: boolean;
  /** O servidor respondeu 304: nada mudou desde o ultimo pull. */
  notModified?: boolean;
  /** ETag da unica pagina, quando a lista coube numa so. */
  etag?: string;
}

/**
 * ETag da ultima lista completa de uma pagina. Vive no modulo porque cada pull
 * cria um `DyariumApi` novo; sem isso o servidor devolveria o JSON inteiro a
 * cada 20 s. So vale quando a lista coube numa pagina (sem `next_cursor`).
 */
let entriesEtag: string | null = null;

async function listAllPages(
  load: (
    cursor?: string,
    etag?: string,
  ) => Promise<{
    entries: ServerEntry[];
    next_cursor?: string;
    notModified?: boolean;
    etag?: string;
  }>,
  firstEtag?: string | null,
): Promise<PagedResult> {
  const items: ServerEntry[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < PULL_MAX_PAGES; page += 1) {
    const result = await load(cursor, cursor ? undefined : firstEtag ?? undefined);
    if (result.notModified) {
      return { items, complete: true, notModified: true, etag: result.etag };
    }
    items.push(...result.entries);
    if (!result.next_cursor) return { items, complete: true, etag: result.etag };
    cursor = result.next_cursor;
  }
  return { items, complete: false };
}

async function pullOnce(): Promise<number> {
  const config = await loadServerConfig();
  if (!config) return 0;
  // Cadernos primeiro: a entrada pode apontar para um caderno novo, e a lista
  // local precisa dele para exibir nome/cor.
  await traced('sync.pull.notebooks', 'sync', () => pullNotebooks()).catch(() => undefined);
  // Nome do dono e o padrao das notas viajam juntos: a analise local precisa
  // deles mesmo sem rede e sem reabrir as configuracoes.
  await traced('sync.pull.settings', 'sync', () => refreshAuthorSettings()).catch(
    () => undefined,
  );
  // Nomes, icones e "sou eu" do mapa: a outbox local sobe e o catalogo do
  // servidor desce antes das notas, para a lista ja refletir as duas pontas.
  await traced('sync.pull.entities', 'sync', () => syncEntities()).catch(() => undefined);
  const api = new DyariumApi(config, doFetch);
  // Pagina ate o fim: antes o pull parava em 2000 notas e as mais antigas
  // nunca chegavam ao aparelho.
  const entriesPage = await traced('sync.pull.entries', 'sync', () =>
    listAllPages(
      (cursor, etag) => api.listEntriesPage(PULL_PAGE_SIZE, cursor, etag),
      entriesEtag,
    ),
  );
  let entries = entriesPage.items;
  let deletedPage: PagedResult | null = null;
  if (entriesPage.notModified) {
    // 304 na lista viva. A lixeira ainda pode ter mudado (nota arquivada
    // apagada no dashboard nao aparece na lista viva), entao ela e lida; sem
    // tombstone novo, o pull inteiro para aqui e nao custa os 400 KB de antes.
    deletedPage = await traced('sync.pull.deleted', 'sync', () =>
      listAllPages((cursor) => api.listDeletedEntriesPage(PULL_PAGE_SIZE, cursor)),
    ).catch(() => null);
    if (!deletedPage?.complete || deletedPage.items.length === 0) {
      entriesEtag = entriesPage.etag ?? entriesEtag;
      return 0;
    }
    entries = [];
  }
  // So reaproveita o ETag quando a lista inteira veio numa pagina. Com mais de
  // uma, um 304 na primeira esconderia mudanca numa pagina seguinte.
  entriesEtag = entriesPage.complete && entriesPage.etag ? entriesPage.etag : null;
  // pull enquanto o servidor ainda nao confirmou a exclusao.
  const local = await traced('sync.pull.local', 'sync', () => listRecordings(true));

  let changed = 0;
  const removed = new Set<string>();

  // O mesmo audio importado duas vezes vira uma unica entrada no servidor
  // (dedupe por SHA-256), mas o aparelho ficava com duas linhas e dois cartoes.
  for (const recording of duplicateEntryRecordings(local.filter((r) => !r.deletedAt))) {
    deleteSessionFiles(recording.id);
    await deleteRecordingRow(recording.id);
    removed.add(recording.id);
    changed += 1;
  }

  // Exclusoes: so o que o servidor confirma como apagado, e so quando a lista
  // veio completa (nao truncada). Se a lixeira nao puder ser lida, nao apagamos
  // nada: na duvida, o dado fica. A nota entra na lixeira local pelo mesmo
  // prazo, em vez de sumir de vez.
  deletedPage ??= await traced('sync.pull.deleted', 'sync', () =>
    listAllPages((cursor) => api.listDeletedEntriesPage(PULL_PAGE_SIZE, cursor)),
  ).catch(() => null);
  if (deletedPage?.complete) {
    const deletedAt = new Map<string, string>();
    for (const entry of deletedPage.items) {
      if (entry.id) deletedAt.set(entry.id, entry.deleted_at ?? entry.updated_at);
    }
    for (const recording of recordingsDeletedOnServer(
      local.filter((r) => !r.deletedAt),
      deletedAt,
    )) {
      const when = recording.entryId ? deletedAt.get(recording.entryId) : undefined;
      await upsertRecording({ ...recording, deletedAt: when ?? new Date().toISOString() });
      changed += 1;
    }
  }

  const known = new Set<string>();
  const localById = new Map<string, Recording>();
  const localByEntry = new Map<string, Recording>();
  for (const recording of local) {
    if (removed.has(recording.id)) continue;
    // Notas na lixeira entram no `known` para o pull nao criar uma copia ativa,
    // mas nao sao mescladas: quem manda nelas e a restauracao do usuario.
    known.add(recording.id);
    localById.set(recording.id, recording);
    if (recording.entryId) {
      known.add(recording.entryId);
      if (!recording.deletedAt) localByEntry.set(recording.entryId, recording);
    }
  }

  await traced('sync.pull.apply', 'sync', async () => {
  for (const entry of entries) {
    if (!entry.id) continue;
    // O relogio local aprende as versoes antes de o merge decidir: o carimbo de
    // uma edicao feita agora fica depois de tudo o que o servidor ja mostrou.
    await observeVersion(
      entry.versions?.title,
      entry.versions?.recorded_at,
      entry.versions?.body,
      entry.updated_at,
    );

    let existing = localByEntry.get(entry.id);
    let adopted = false;
    if (!existing) {
      // Nota que veio de um cofre do Drive: o id local e o id da entrada no
      // servidor, mas o vinculo `entryId` nunca existiu. Sem adotar aqui, o
      // `known.has(entry.id)` abaixo pulava a entrada para sempre e a nota
      // ficava sem transcricao nem analise do servidor.
      const candidate = localById.get(entry.id);
      if (candidate && !candidate.deletedAt && !candidate.entryId) {
        existing = { ...candidate, entryId: entry.id };
        localByEntry.set(entry.id, existing);
        localById.set(existing.id, existing);
        adopted = true;
      }
    }
    if (existing) {
      let note;
      // A listagem traz a versao do corpo; so busca o texto quando ela mudou.
      if (entry.versions?.body && entry.versions.body !== existing.bodyVersion) {
        try {
          note = (await api.listNotes(entry.id))[0];
        } catch {
          continue;
        }
      }
      const merged = mergeServerNote(existing, entry, note);
      const chapterFields = chapterFieldsOf(entry);
      // Nota adotada: mesmo sem merge de campo, o vinculo precisa ser gravado
      // para o sync buscar transcricao e analise nas proximas passadas.
      const next = merged ?? (adopted ? { ...existing, noteId: existing.noteId ?? note?.id } : null);
      if (next) {
        await upsertRecording(next);
        // O planejamento do capitulo e editado no dashboard: o servidor vence.
        if (chapterFieldsDiffer(next, chapterFields)) {
          await updateChapterFields(next.id, chapterFields);
        }
        changed += 1;
      } else if (chapterFieldsDiffer(existing, chapterFields)) {
        // Instalacao antiga: a versao da entrada nao mudou, mas o capitulo
        // nunca chegou ao SQLite. Grava so quando o planejamento difere.
        await updateChapterFields(existing.id, chapterFields);
        changed += 1;
      }
      continue;
    }

    if (known.has(entry.id)) {
      continue;
    }
    let note;
    try {
      const notes = await api.listNotes(entry.id);
      note = notes[0];
    } catch {
      // sem nota associada: segue so com o titulo
    }
    if (isBlankServerEntry(entry, note)) {
      continue;
    }
    const recording = entryToRecording(entry, note);
    await upsertRecording(recording);
    await updateChapterFields(recording.id, chapterFieldsOf(entry));
    changed += 1;
  }
  });

  // Transcricoes e analises novas do servidor: `transcript_at` e `analysis_at`
  // sao os sinais. Guarda no banco e avisa a nota aberta; nao e o caminho de
  // exibicao.
  await traced('sync.pull.transcripts', 'sync', () =>
    syncServerTranscripts(entries, [...localById.values()]),
  ).catch(() => undefined);
  await traced('sync.pull.analyses', 'sync', () => syncServerAnalyses(entries)).catch(
    () => undefined,
  );

  return changed;
}
