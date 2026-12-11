/**
 * Span: nome fixo, valor e erro passam direto. Sem isso o instrumento sumiria
 * silenciosamente do trace.
 */

const mockStartSpan = jest.fn();
const mockStartSpanInactive = jest.fn();
const mockGetClient = jest.fn();
const mockEnd = jest.fn();

jest.mock('@sentry/react-native', () => ({
  startSpan: (options: unknown, run: () => unknown) => mockStartSpan(options, run),
  startInactiveSpan: (options: unknown) => mockStartSpanInactive(options),
  getClient: () => mockGetClient(),
}));

type Trace = typeof import('../trace');

function load(): Trace {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../trace') as Trace;
}

beforeEach(() => {
  jest.resetModules();
  mockStartSpan.mockReset();
  mockStartSpanInactive.mockReset();
  mockGetClient.mockReset();
  mockEnd.mockReset();
  mockStartSpanInactive.mockReturnValue({ end: mockEnd, setAttribute: jest.fn() });
  mockGetClient.mockReturnValue({});
  mockStartSpan.mockImplementation(async (_options: unknown, run: () => unknown) => run());
});

describe('span de performance', () => {
  it('roda o trabalho dentro do span com nome e operacao fixos', async () => {
    const { traced } = load();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require('../routeStore') as typeof import('../routeStore')).setCurrentRoute('');
    const result = await traced('db.open', 'db', async () => 42);

    expect(result).toBe(42);
    expect(mockStartSpan).toHaveBeenCalledWith(
      { name: 'db.open', op: 'db' },
      expect.any(Function),
    );
  });

  it('leva a rota como atributo quando ela existe', async () => {
    const { traced } = load();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const store = require('../routeStore') as typeof import('../routeStore');
    store.setCurrentRoute('note/[id]');
    await traced('llama.load', 'model', async () => undefined);

    expect(mockStartSpan).toHaveBeenCalledWith(
      { name: 'llama.load', op: 'model', attributes: { rota: 'note/[id]' } },
      expect.any(Function),
    );
    store.setCurrentRoute('');
  });

  it('propaga a falha sem trocar o erro', async () => {
    const { traced } = load();
    const failure = new Error('banco travado');
    mockStartSpan.mockImplementation(async (_options: unknown, run: () => unknown) => {
      await run();
    });

    await expect(traced('db.migrate', 'db', () => Promise.reject(failure))).rejects.toBe(failure);
  });

  it('marca com inicio e fim reais, sem esperar o SDK para medir', () => {
    const { markSpan } = load();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require('../routeStore') as typeof import('../routeStore')).setCurrentRoute('note/[id]');

    markSpan('db.slow', 'db', 1000, 1300, { sql: 'SELECT recordings', ms: 300 });

    expect(mockStartSpanInactive).toHaveBeenCalledWith({
      name: 'db.slow',
      op: 'db',
      startTime: 1000,
      attributes: { rota: 'note/[id]', sql: 'SELECT recordings', ms: 300 },
    });
    expect(mockEnd).toHaveBeenCalledWith(1300);
  });

  it('guarda as fases do boot ate o SDK ligar e envia uma vez so', () => {
    const { markBoot, flushBootMarks } = load();

    mockGetClient.mockReturnValue(undefined);
    markBoot('db.open');
    flushBootMarks();
    expect(mockStartSpanInactive).not.toHaveBeenCalled();

    mockGetClient.mockReturnValue({});
    flushBootMarks();
    expect(mockStartSpanInactive).toHaveBeenCalledTimes(1);
    const options = mockStartSpanInactive.mock.calls[0][0] as {
      name: string;
      attributes: Record<string, number>;
    };
    expect(options.name).toBe('app.boot');
    expect(typeof options.attributes['boot.db.open']).toBe('number');

    // Ja enviado: nao repete.
    flushBootMarks();
    expect(mockStartSpanInactive).toHaveBeenCalledTimes(1);
  });
});
