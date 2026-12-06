import { applyMigrations, LATEST_SCHEMA_VERSION, MIGRATIONS, migrationsToRun, type SchemaDb } from '../schema';

/** Banco de mentira: guarda o SQL e responde o que a migracao pergunta. */
function recordingDb(): { db: SchemaDb; sql: string[] } {
  const sql: string[] = [];
  const db: SchemaDb = {
    execAsync: async (source) => {
      sql.push(source);
    },
    runAsync: async (source) => {
      sql.push(source);
      return { lastInsertRowId: 0, changes: 0 };
    },
    getFirstAsync: async () => null,
    getAllAsync: async () => [],
  };
  return { db, sql };
}

describe('schema local', () => {
  it('tem versao 1 na frente e so cresce', () => {
    expect(MIGRATIONS.length).toBeGreaterThan(0);
    expect(MIGRATIONS[0].version).toBe(1);
    for (let i = 1; i < MIGRATIONS.length; i += 1) {
      expect(MIGRATIONS[i].version).toBeGreaterThan(MIGRATIONS[i - 1].version);
    }
  });

  it('nao repete versao e todas tem passo', () => {
    const versoes = MIGRATIONS.map((migration) => migration.version);
    expect(new Set(versoes).size).toBe(versoes.length);
    for (const migration of MIGRATIONS) expect(typeof migration.run).toBe('function');
  });

  it('LATEST_SCHEMA_VERSION e a ultima da lista', () => {
    expect(LATEST_SCHEMA_VERSION).toBe(MIGRATIONS[MIGRATIONS.length - 1].version);
  });

  it('entrega so o que falta aplicar, em ordem', () => {
    expect(migrationsToRun(0)).toHaveLength(MIGRATIONS.length);
    expect(migrationsToRun(LATEST_SCHEMA_VERSION)).toHaveLength(0);
    const pendentes = migrationsToRun(LATEST_SCHEMA_VERSION - 1);
    expect(pendentes.map((migration) => migration.version)).toEqual([LATEST_SCHEMA_VERSION]);
    expect(migrationsToRun(3).every((migration) => migration.version > 3)).toBe(true);
  });

  it('aplica a lista inteira sem tocar em plataforma', async () => {
    const { db, sql } = recordingDb();
    for (const migration of migrationsToRun(0)) await migration.run(db);

    const all = sql.join('\n');
    for (const tabela of [
      'recordings',
      'notebooks',
      'analyses',
      'analysis_chunks',
      'entities',
      'entity_outbox',
      'server_instance',
      'entry_sync',
      'notebook_sync',
      'tombstones',
      'transcript_sync_env',
      'analysis_sync_env',
    ]) {
      expect(all).toMatch(new RegExp(`CREATE TABLE (IF NOT EXISTS )?${tabela}\\b`));
    }
  });

  it('nenhuma migracao usa SQL vazio', async () => {
    const { db, sql } = recordingDb();
    for (const migration of migrationsToRun(0)) await migration.run(db);
    expect(sql.length).toBeGreaterThan(0);
    for (const statement of sql) expect(statement.trim().length).toBeGreaterThan(0);
  });

  /** Banco de mentira com `user_version` de verdade, para testar a aplicacao. */
  function versionedDb(start: number) {
    let version = start;
    const stamps: number[] = [];
    const db: SchemaDb = {
      execAsync: async (source) => {
        const match = /PRAGMA user_version\s*=\s*(\d+)/.exec(source);
        if (match) {
          version = Number(match[1]);
          stamps.push(version);
        }
      },
      runAsync: async () => ({ lastInsertRowId: 0, changes: 0 }),
      getFirstAsync: async () => ({ user_version: version }) as never,
      getAllAsync: async () => [],
    };
    return { db, stamps, current: () => version };
  }

  const inTransaction = async (task: () => Promise<void>) => task();

  it('nao toca em banco mais novo que o codigo (update antigo abrindo banco migrado)', async () => {
    const { db, stamps, current } = versionedDb(LATEST_SCHEMA_VERSION + 3);
    const applied = await applyMigrations(db, inTransaction);
    expect(applied).toBe(LATEST_SCHEMA_VERSION + 3);
    expect(current()).toBe(LATEST_SCHEMA_VERSION + 3);
    expect(stamps).toEqual([]);
  });

  it('migracao que falha nao carimba a versao', async () => {
    const { db, stamps, current } = versionedDb(0);
    const migrations = [
      { version: 1, run: async () => undefined },
      {
        version: 2,
        run: async () => {
          throw new Error('falhou');
        },
      },
    ];
    await expect(applyMigrations(db, inTransaction, migrations)).rejects.toThrow('falhou');
    expect(current()).toBe(1);
    expect(stamps).toEqual([1]);
  });

  it('aplicar de novo nao repete o que ja rodou', async () => {
    const { db, stamps } = versionedDb(0);
    await applyMigrations(db, inTransaction);
    const first = stamps.length;
    await applyMigrations(db, inTransaction);
    expect(stamps.length).toBe(first);
    expect(first).toBe(MIGRATIONS.length);
  });
});
