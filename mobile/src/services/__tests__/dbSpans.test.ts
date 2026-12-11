/**
 * Medidor de consulta lenta: so o que passa do limite vira evento, e o evento
 * leva verbo e tabela, nunca o parametro.
 */

import { instrumentDb, queryLabel, type SlowQuery } from '../dbSpans';

/** Conexao falsa: o medidor nao depende do driver. */
type Db = {
  runAsync: (sql: string, args?: unknown[]) => Promise<unknown>;
  getAllAsync: (sql: string, args?: unknown[]) => Promise<unknown>;
  getFirstAsync: (sql: string, args?: unknown[]) => Promise<unknown>;
  closeAsync: () => Promise<void>;
};

describe('rotulo da consulta', () => {
  it('extrai verbo e tabela sem o resto do SQL', () => {
    expect(queryLabel('SELECT * FROM recordings WHERE id = ?')).toBe('SELECT recordings');
    expect(queryLabel('  insert into transcript_sync (entry_id, source_at) values (?, ?)')).toBe(
      'INSERT transcript_sync',
    );
    expect(queryLabel('UPDATE recordings SET title = ? WHERE id = ?')).toBe('UPDATE recordings');
    expect(queryLabel('DELETE FROM entry_entities WHERE entry_id = ?')).toBe(
      'DELETE entry_entities',
    );
  });

  it('nunca devolve parametro nem literal do SQL', () => {
    const label = queryLabel("SELECT id FROM recordings WHERE title = 'segredo do diario'");
    expect(label).toBe('SELECT recordings');
    expect(label).not.toContain('segredo');
  });

  it('cai para o verbo quando nao ha tabela', () => {
    expect(queryLabel('PRAGMA journal_mode = WAL;')).toBe('PRAGMA');
  });
});

describe('cronometro da conexao', () => {
  let report: jest.Mock<void, [SlowQuery]>;

  beforeEach(() => {
    report = jest.fn();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('nao reporta consulta abaixo do limite e ainda devolve o resultado', async () => {
    const db = instrumentDb({ runAsync: async () => ({ changes: 2 }) }, report, 80) as unknown as Db;
    const result = await db.runAsync('UPDATE recordings SET title = ? WHERE id = ?', ['a', 'b']);

    expect(result).toEqual({ changes: 2 });
    expect(report).not.toHaveBeenCalled();
  });

  it('reporta consulta acima do limite com verbo, tabela e duracao', async () => {
    jest.spyOn(Date, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(1250);

    const db = instrumentDb({ getAllAsync: async () => [] }, report, 80) as unknown as Db;
    await db.getAllAsync('SELECT * FROM recordings');

    expect(report).toHaveBeenCalledWith({
      method: 'getAllAsync',
      label: 'SELECT recordings',
      ms: 250,
    });
  });

  it('reporta mesmo quando a consulta falha, e propaga o erro', async () => {
    jest.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(300);
    const failure = new Error('database is locked');

    const db = instrumentDb(
      {
        getFirstAsync: async () => {
          throw failure;
        },
      },
      report,
      80,
    ) as unknown as Db;

    await expect(db.getFirstAsync('SELECT * FROM recordings')).rejects.toBe(failure);
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ label: 'SELECT recordings', ms: 300 }),
    );
  });

  it('instrumenta as consultas de dentro da transacao exclusiva', async () => {
    jest.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(200);
    type Fake = {
      runAsync: (sql: string, args?: unknown[]) => Promise<void>;
      withExclusiveTransactionAsync: (task: (txn: Fake) => Promise<void>) => Promise<void>;
    };
    const target = {
      runAsync: async () => undefined,
      withExclusiveTransactionAsync: async (task: (txn: Fake) => Promise<void>) => task(target),
    } as Fake;

    const db = instrumentDb(target, report, 80) as unknown as Fake;
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.runAsync('DELETE FROM recordings WHERE id = ?', ['x']);
    });

    expect(report).toHaveBeenCalledWith(expect.objectContaining({ label: 'DELETE recordings' }));
  });

  it('repassa metodos que nao sao de SQL sem medir', async () => {
    const db = instrumentDb({ closeAsync: async () => undefined }, report, 80);
    await db.closeAsync();
    expect(report).not.toHaveBeenCalled();
  });
});
