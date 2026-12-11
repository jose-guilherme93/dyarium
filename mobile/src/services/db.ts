/**
 * Driver local: abre o SQLite (expo-sqlite), aplica migracoes e liga o
 * repositorio do nucleo a esta conexao.
 *
 * Todo o SQL vive em `@/core/repo`. Este arquivo existe so para o que depende
 * de plataforma: abrir o banco, escolher o modo de transacao, contar bytes e
 * encaminhar os efeitos que moram em servico.
 */

import * as SQLite from 'expo-sqlite';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import {
  registerActivityCancel,
  registerDatabase,
  registerDeviceIdentity,
} from '@/core/port';
import { resetRepositoryState } from '@/core/repo';
import { applyMigrations } from '@/core/schema';

import { perfEnabled } from '@/dev/perf';

import { deviceIdentity } from './device';
import { instrumentDb, type SlowQuery } from './dbSpans';
import { markBoot, markSpan, traced } from './trace';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Consulta acima disto vira span. Abaixo, o custo de medir nao paga o evento:
 * a lista sai com centenas de leituras curtas por abertura.
 */
const SLOW_QUERY_MS = 80;
/** Teto por execucao: uma consulta patologica nao pode inundar o painel. */
const SLOW_QUERY_BUDGET = 40;
/** Repeticoes da mesma consulta sao agrupadas; so as primeiras viram span. */
const SLOW_QUERY_REPEAT = 3;

const slowSeen = new Map<string, number>();
let slowSent = 0;

/**
 * Registra a consulta lenta como span com o horario real da execucao.
 *
 * O nome leva verbo e tabela (`SELECT recordings`): diz onde esta o custo sem
 * levar id, texto ou qualquer valor da nota.
 */
function reportSlowQuery({ method, label, ms }: SlowQuery): void {
  if (slowSent >= SLOW_QUERY_BUDGET) return;
  const seen = slowSeen.get(label) ?? 0;
  if (seen >= SLOW_QUERY_REPEAT) return;
  slowSeen.set(label, seen + 1);
  slowSent += 1;
  const endedAt = Date.now();
  markSpan('db.slow', 'db', endedAt - ms, endedAt, { sql: label, ms, metodo: method });
}

/**
 * Embrulha a conexao com rede de seguranca.
 *
 * Uma consulta trivial atravessa o embrulho antes de valer: driver que nao
 * aceitasse o proxy devolveria "SELECT 1" com erro aqui, e o app seguiria com a
 * conexao crua. Perder o medidor e melhor do que perder o banco.
 */
async function instrumentSafe(db: SQLite.SQLiteDatabase): Promise<SQLite.SQLiteDatabase> {
  // O medidor embrulha TODA consulta. Em dev, com a instrumentacao desligada,
  // a conexao vai crua: a lista sai com centenas de leituras curtas e o proxy
  // em cada uma nao paga o proprio custo.
  if (!perfEnabled()) return db;
  const wrapped = instrumentDb(db, reportSlowQuery, SLOW_QUERY_MS);
  try {
    await wrapped.getFirstAsync('SELECT 1');
    return wrapped;
  } catch {
    return db;
  }
}


export async function migrate(db: SQLite.SQLiteDatabase): Promise<void> {
  // O SQLite web nao suporta transacao exclusiva; a comum serve para migrar e
  // tambem mantem o banco consistente se algo falhar.
  await traced('db.migrate', 'db', () =>
    applyMigrations(db, (task) =>
      Platform.OS === 'web'
        ? db.withTransactionAsync(task)
        : db.withExclusiveTransactionAsync(async () => task()),
    ),
  );
  markBoot('db.migrate');
}


export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  return getDb();
}

function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = openWithRetry().catch((error) => {
      // Uma falha ao abrir (reload deixando a conexao anterior presa, WAL
      // travado por um instante) NAO pode ficar guardada: sem isto, toda
      // leitura seguinte recebia o mesmo erro e o app abria sem nenhuma nota,
      // mesmo com os dados intactos no arquivo. A proxima chamada tenta de novo.
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

/** Conexao dedicada para leituras de UI (mapa, painel de entidade).
 *
 * Usa busy_timeout baixo (1s): se o pull ou outra escrita estiver segurando a
 * trava do banco, a leitura de UI nao fica esperando segundos. Falha rapido e
 * o painel mostra os dados que ja tem do snapshot enquanto isso.
 */
let dbUiPromise: Promise<SQLite.SQLiteDatabase> | null = null;
function getDbForUI(): Promise<SQLite.SQLiteDatabase> {
  if (!dbUiPromise) {
    dbUiPromise = openDatabaseForUI().catch((error) => {
      dbUiPromise = null;
      throw error;
    });
  }
  return dbUiPromise;
}

async function openDatabaseForUI(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('dyarium.db');
  try {
    if (Platform.OS !== 'web') {
      await db.execAsync('PRAGMA journal_mode = WAL;').catch(() => undefined);
    }
    // Leitura de UI nao pode esperar 30s pelo lock do pull. Espera no maximo
    // 1s e segue com o que tem.
    await db.execAsync('PRAGMA busy_timeout = 1000;');
    return await instrumentSafe(db);
  } catch (error) {
    await db.closeAsync().catch(() => undefined);
    throw error;
  }
}

const DB_OPEN_ATTEMPTS = 3;

async function openWithRetry(): Promise<SQLite.SQLiteDatabase> {
  let lastError: unknown;
  for (let attempt = 0; attempt < DB_OPEN_ATTEMPTS; attempt += 1) {
    try {
      return await openDatabase();
    } catch (error) {
      lastError = error;
      if (attempt < DB_OPEN_ATTEMPTS - 1) {
        await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

async function openDatabase(): Promise<SQLite.SQLiteDatabase> {
  return traced('db.open', 'db', async () => {
    const db = await SQLite.openDatabaseAsync('dyarium.db');
    try {
      // O SQLite web (wasm) nao implementa WAL; no aparelho ele e essencial.
      // Melhor-esforco: num reload a conexao anterior pode estar viva por um
      // instante e este PRAGMA pede trava exclusiva. A base ja esta em WAL, entao
      // falhar aqui nao pode impedir o app de abrir e ler as notas.
      if (Platform.OS !== 'web') {
        await db.execAsync('PRAGMA journal_mode = WAL;').catch(() => undefined);
      }
      // Espera a trava liberar em vez de falhar na hora: em desenvolvimento um
      // reload pode deixar a conexao anterior presa por um instante, o que
      // antes virava "database is locked" ao iniciar a gravacao.
      await db.execAsync('PRAGMA busy_timeout = 30000;');
      await migrate(db);
      markBoot('db.open');
      // Toda leitura e escrita do app passa por aqui: e o unico ponto em que
      // uma consulta lenta e vista mesmo em tela que ninguem instrumentou.
      return await instrumentSafe(db);
    } catch (error) {
      // Nao deixa a conexao aberta segurando o arquivo: a proxima tentativa abriria
      // a mesma base e o WAL continuaria travado.
      await db.closeAsync().catch(() => undefined);
      throw error;
    }
  });
}


/**
 * Apaga o banco local inteiro (notas, cadernos, analises e flags). Usado no
 * "sair da conta" do Drive, depois de o retrato ser sincronizado e conferido.
 *
 * Fecha as duas conexoes antes de remover o arquivo: no Android um descritor
 * aberto mantem o WAL e o `deleteDatabaseAsync` falharia. Os caches de memoria
 * do repositorio sao zerados para a proxima leitura nao devolver dados do
 * arquivo que nao existe mais.
 */
export async function wipeLocalDatabase(): Promise<void> {
  const main = dbPromise;
  const ui = dbUiPromise;
  dbPromise = null;
  dbUiPromise = null;

  for (const pending of [main, ui]) {
    if (!pending) continue;
    try {
      const db = await pending;
      await db.closeAsync();
    } catch {
      // Conexao que nunca abriu ou ja fechada: o arquivo ainda pode ser apagado.
    }
  }

  await SQLite.deleteDatabaseAsync('dyarium.db');
  resetRepositoryState();
}


/**
 * Tamanho do banco local (arquivo principal + WAL/SHM, quando existirem).
 * Cai para as paginas do SQLite se o caminho do arquivo nao for encontrado.
 */
export async function databaseBytes(): Promise<number> {
  try {
    const dir = new Directory(Paths.document, 'SQLite');
    if (dir.exists) {
      let total = 0;
      for (const name of ['dyarium.db', 'dyarium.db-wal', 'dyarium.db-shm']) {
        const file = new File(dir, name);
        if (file.exists) total += file.size;
      }
      if (total > 0) return total;
    }
  } catch {
    // cai para a leitura pelas paginas do SQLite
  }

  const db = await getDb();
  const pageCount = await db.getFirstAsync<{ page_count: number }>('PRAGMA page_count');
  const pageSize = await db.getFirstAsync<{ page_size: number }>('PRAGMA page_size');
  return (pageCount?.page_count ?? 0) * (pageSize?.page_size ?? 0);
}


registerDatabase(getDb, getDbForUI);
registerDeviceIdentity(deviceIdentity);
registerActivityCancel((key, reason) => {
  void import('./activity')
    .then((m) => m.cancelActivity(key, reason))
    .catch(() => undefined);
});

// O repositorio e o nucleo; aqui ele so ganha a conexao deste ambiente.
export * from '@/core/repo';
