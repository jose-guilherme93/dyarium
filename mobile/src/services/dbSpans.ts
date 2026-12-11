/**
 * Medidor de consulta lenta do SQLite.
 *
 * O pull, a biblioteca e a nota leem o banco pelos mesmos metodos. Em vez de
 * instrumentar cada tela (e esquecer metade delas), este modulo embrulha a
 * conexao uma vez e cronometra toda chamada. So o que passa do limite vira
 * span: consulta rapida nao gera evento nenhum.
 *
 * Regra de privacidade: o span leva verbo e tabela (`SELECT recordings`),
 * nunca parametro, valor ou texto de nota.
 *
 * Sem import de plataforma: quem liga ao Sentry e `db.ts`.
 */

/** Uma consulta que passou do limite de tempo. */
export interface SlowQuery {
  method: string;
  label: string;
  ms: number;
}

const SQL_METHODS = new Set([
  'runAsync',
  'getAsync',
  'getFirstAsync',
  'getAllAsync',
  'execAsync',
]);

/**
 * Verbo e tabela do SQL, sem parametros.
 *
 * `INSERT INTO transcript_sync (entry_id, ...) VALUES (?, ?)` vira
 * `INSERT transcript_sync`; o que vem depois do nome da tabela nunca e lido.
 */
export function queryLabel(sql: string): string {
  const verb = /^[\s(]*([a-z]+)/i.exec(sql)?.[1]?.toUpperCase() ?? 'SQL';
  const table = /\b(?:from|into|update|join)\s+([a-z_][a-z0-9_]*)/i.exec(sql)?.[1];
  return table ? `${verb} ${table}` : verb;
}

function isThenable(value: unknown): value is Promise<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

/**
 * Embrulha a conexao para cronometrar as chamadas de SQL.
 *
 * `report` recebe apenas o que passou de `thresholdMs`; a funcao nao decide
 * destinatario nem amostragem. A transacao exclusiva entrega a transacao ja
 * instrumentada, senao as consultas de dentro dela escapariam da medicao.
 */
export function instrumentDb<T extends object>(
  db: T,
  report: (query: SlowQuery) => void,
  thresholdMs = 80,
): T {
  const wrappers = new Map<PropertyKey, unknown>();

  const time = (method: string, fn: (...args: unknown[]) => unknown) => {
    return (...args: unknown[]) => {
      const startedAt = Date.now();
      const finish = () => {
        const ms = Date.now() - startedAt;
        const sql = args[0];
        if (ms < thresholdMs || typeof sql !== 'string') return;
        report({ method, label: queryLabel(sql), ms });
      };
      let result: unknown;
      try {
        result = fn(...args);
      } catch (error) {
        finish();
        throw error;
      }
      if (isThenable(result)) {
        return result.then(
          (value) => {
            finish();
            return value;
          },
          (error) => {
            finish();
            throw error;
          },
        );
      }
      finish();
      return result;
    };
  };

  return new Proxy(db, {
    get(target, prop) {
      if (wrappers.has(prop)) return wrappers.get(prop);
      const value = (target as Record<PropertyKey, unknown>)[prop];
      if (typeof value !== 'function') return value;
      const name = String(prop);
      let next: unknown;
      if (name === 'withExclusiveTransactionAsync') {
        next = (task: (txn: T) => Promise<void>) =>
          (value as (fn: (txn: T) => Promise<void>) => Promise<void>).call(
            target,
            (txn: T) => task(instrumentDb(txn, report, thresholdMs)),
          );
      } else if (SQL_METHODS.has(name)) {
        next = time(name, value as (...args: unknown[]) => unknown);
      } else {
        next = (value as (...args: unknown[]) => unknown).bind(target);
      }
      wrappers.set(prop, next);
      return next;
    },
  });
}
