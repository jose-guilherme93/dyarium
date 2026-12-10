/**
 * Vigia de requisicoes HTTP do app.
 *
 * O Sentry mede spans de rede, mas um span nao responde "por que abrir esta
 * nota baixou 1,5 MB?" nem chega como problema. Este vigia conta requisicoes e
 * bytes numa janela de um segundo e manda um evento com os caminhos quando a
 * rajada passa do limite. Caminho vai sem id e sem query: nenhum conteudo de
 * nota, token ou parametro sai daqui.
 */

export interface HttpSample {
  method: string;
  /** Caminho normalizado (`/api/v1/entries/:id`), nunca com id ou query. */
  path: string;
  status: number;
  /** `Content-Length` da resposta; 0 quando o servidor nao informa. */
  bytes: number;
  ms: number;
}

export interface HttpBurstPath {
  path: string;
  count: number;
  bytes: number;
}

export interface HttpBurstReport {
  count: number;
  bytes: number;
  paths: HttpBurstPath[];
  slowestMs: number;
  windowMs: number;
}

export type HttpBurstReporter = (report: HttpBurstReport) => void;

const WINDOW_MS = 1_000;
/** Rajada: muitas requisicoes curtas na mesma janela. */
const MAX_REQUESTS = 10;
/** Uma resposta grande sozinha ja e o problema que se quer ver. */
const MAX_BYTES = 1_000_000;
/** Uma rajada a cada 10 s: o suficiente para achar o padrao sem inundar. */
const COOLDOWN_MS = 10_000;
const MAX_PATHS = 8;
const GAUGE = '__dyariumHttpMonitor';

/**
 * Caminho sem identidade: ids hex, ULIDs `rec_`/`note_` viram `:id`.
 *
 * A query fica de fora de proposito: ela pode carregar busca, cursor e outros
 * valores que nao precisam sair do aparelho.
 */
export function normalizeRequestPath(input: RequestInfo | URL): string {
  let path = '';
  try {
    if (typeof input === 'string') {
      path = new URL(input, 'http://local').pathname;
    } else if (input instanceof URL) {
      path = input.pathname;
    } else {
      path = new URL(input.url, 'http://local').pathname;
    }
  } catch {
    return '/?';
  }
  return path
    .replace(/\/[0-9a-f]{16,}(?=\/|$)/gi, '/:id')
    .replace(/\/(rec|note)_[0-9a-z]{10,}(?=\/|$)/gi, '/:id')
    .replace(/\/$/g, '')
    || '/';
}

function methodOf(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof input !== 'string' && !(input instanceof URL) && input.method) {
    return input.method.toUpperCase();
  }
  return 'GET';
}

function bytesOf(response: Response): number {
  const raw = response.headers.get('content-length');
  if (!raw) return 0;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Acumula amostras e chama o reporter quando a janela passa do limite.
 *
 * O relogio e injetavel para o teste nao depender de tempo real.
 */
export function createHttpBurstCollector(
  report: HttpBurstReporter,
  now: () => number = Date.now,
): { record(sample: HttpSample): void } {
  let windowStart = now();
  let samples: HttpSample[] = [];
  let lastReportAt = -Infinity;

  const close = (at: number, burst: boolean): void => {
    if (samples.length === 0) return;
    if (burst && at - lastReportAt >= COOLDOWN_MS) {
      const bytes = samples.reduce((sum, sample) => sum + sample.bytes, 0);
      const slowestMs = samples.reduce((max, sample) => Math.max(max, sample.ms), 0);
      const paths = new Map<string, HttpBurstPath>();
      for (const sample of samples) {
        const item = paths.get(sample.path) ?? { path: sample.path, count: 0, bytes: 0 };
        item.count += 1;
        item.bytes += sample.bytes;
        paths.set(sample.path, item);
      }
      lastReportAt = at;
      report({
        count: samples.length,
        bytes,
        paths: [...paths.values()].sort((a, b) => b.bytes - a.bytes).slice(0, MAX_PATHS),
        slowestMs,
        windowMs: Math.max(1, at - windowStart),
      });
    }
    // Janela fechada sem rajada (ou dentro do cooldown): descarta.
    samples = [];
    windowStart = at;
  };

  return {
    record(sample: HttpSample): void {
      const at = now();
      if (at - windowStart >= WINDOW_MS && samples.length > 0) {
        close(at, false);
      }
      samples.push(sample);
      const bytes = samples.reduce((sum, item) => sum + item.bytes, 0);
      if (samples.length >= MAX_REQUESTS || bytes >= MAX_BYTES) {
        close(at, true);
      }
    },
  };
}

/**
 * Envolve o `fetch` global uma vez por processo.
 *
 * Nao muda a resposta nem o erro: so observa tempo, status e tamanho. O
 * `Sentry` continua vendo a mesma chamada.
 */
export function installHttpMonitor(report: HttpBurstReporter): void {
  const flag = globalThis as unknown as Record<string, unknown>;
  if (flag[GAUGE]) return;
  const original = globalThis.fetch;
  if (typeof original !== 'function') return;
  flag[GAUGE] = true;
  const collector = createHttpBurstCollector(report);

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const started = Date.now();
    try {
      const response = await original(input, init);
      collector.record({
        method: methodOf(input, init),
        path: normalizeRequestPath(input),
        status: response.status,
        bytes: bytesOf(response),
        ms: Date.now() - started,
      });
      return response;
    } catch (error) {
      collector.record({
        method: methodOf(input, init),
        path: normalizeRequestPath(input),
        status: 0,
        bytes: 0,
        ms: Date.now() - started,
      });
      throw error;
    }
  };
}

/** Para os testes: permite instalar de novo no mesmo processo. */
export function resetHttpMonitorForTests(): void {
  delete (globalThis as unknown as Record<string, unknown>)[GAUGE];
}
