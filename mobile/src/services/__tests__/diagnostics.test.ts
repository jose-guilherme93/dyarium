/**
 * Diagnostico: sem DSN nada sai; com DSN, o evento vai sem identidade e a
 * opcao do usuario desliga o cliente.
 */

import { AppState } from 'react-native';

const mockInit = jest.fn();
const mockClose = jest.fn(async () => true);
const mockSetTag = jest.fn();
const mockAddBreadcrumb = jest.fn();
const mockStartNav = jest.fn();
const mockCaptureMessage = jest.fn();
const mockWithScope = jest.fn();
const mockCaptureException = jest.fn();
const mockFlags = new Map<string, string>();

jest.mock('@sentry/react-native', () => ({
  init: (options: unknown) => mockInit(options),
  close: () => mockClose(),
  setTag: (key: string, value: string) => mockSetTag(key, value),
  addBreadcrumb: (crumb: unknown) => mockAddBreadcrumb(crumb),
  startIdleNavigationSpan: (options: unknown) => mockStartNav(options),
  startInactiveSpan: () => ({ end: jest.fn() }),
  captureMessage: (...args: unknown[]) => mockCaptureMessage(...args),
  captureException: (...args: unknown[]) => mockCaptureException(...args),
  withScope: (run: (scope: unknown) => void) => mockWithScope(run),
  logger: { info: jest.fn() },
  metrics: { count: jest.fn() },
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: {} } },
}));

jest.mock('../db', () => ({
  getAppFlag: jest.fn(async (key: string) => mockFlags.get(key) ?? null),
  setAppFlag: jest.fn(async (key: string, value: string) => {
    mockFlags.set(key, value);
  }),
}));

type Diagnostics = typeof import('../diagnostics');

function load(): Diagnostics {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../diagnostics') as Diagnostics;
}

beforeEach(() => {
  jest.resetModules();
  mockInit.mockClear();
  mockClose.mockClear();
  mockSetTag.mockClear();
  mockAddBreadcrumb.mockClear();
  mockStartNav.mockClear();
  mockFlags.clear();
  delete process.env.EXPO_PUBLIC_SENTRY_DSN;
});

afterEach(() => {
  // O vigia de travamento usa timer real fora dos testes com fake timers;
  // sem encerrar, ele dispara depois do teardown do Jest.
  load().stopDiagnostics();
});

describe('diagnostico anonimo', () => {
  it('sem DSN nao inicia nada', async () => {
    const diagnostics = load();
    await diagnostics.initDiagnostics();
    expect(diagnostics.diagnosticsConfigured()).toBe(false);
    expect(mockInit).not.toHaveBeenCalled();
  });

  it('inicia sem PII, com trilha so de navegacao e sem request', async () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@sentry.example/1';
    const diagnostics = load();
    await diagnostics.initDiagnostics();

    expect(mockInit).toHaveBeenCalledTimes(1);
    const options = mockInit.mock.calls[0][0] as {
      dsn: string;
      sendDefaultPii: boolean;
      maxBreadcrumbs: number;
      tracesSampleRate: number;
      environment: string;
      enableLogs: boolean;
      beforeBreadcrumb: (crumb: { category?: string }) => unknown;
      beforeSend: (event: Record<string, unknown>) => Record<string, unknown> | null;
    };
    expect(options.dsn).toBe('https://public@sentry.example/1');
    expect(options.sendDefaultPii).toBe(false);
    expect(options.maxBreadcrumbs).toBe(50);
    expect(options.tracesSampleRate).toBe(1);
    expect(options.environment).toBe('development');
    expect(options.enableLogs).toBe(true);

    // Console, fetch, toque: nada entra. Navegacao entra.
    expect(options.beforeBreadcrumb({ category: 'console' })).toBeNull();
    expect(options.beforeBreadcrumb({ category: 'fetch' })).toBeNull();
    const navigation = { category: 'navigation', message: 'note/[id]' };
    expect(options.beforeBreadcrumb(navigation)).toBe(navigation);

    const event = options.beforeSend({
      user: { id: 'user-1' },
      request: { url: 'https://exemplo/segredo' },
      message: 'falhou',
    });
    expect(event).toEqual({ message: 'falhou' });
  });

  it('respeita a opcao salva desligada', async () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@sentry.example/1';
    mockFlags.set('diagnostics.enabled', '0');
    const diagnostics = load();
    await diagnostics.initDiagnostics();
    expect(await diagnostics.readDiagnosticsEnabled()).toBe(false);
    expect(mockInit).not.toHaveBeenCalled();
  });

  it('desligar fecha o cliente e grava a opcao; ligar inicia de novo', async () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@sentry.example/1';
    const diagnostics = load();
    await diagnostics.initDiagnostics();
    expect(mockInit).toHaveBeenCalledTimes(1);

    await diagnostics.setDiagnosticsEnabled(false);
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(mockFlags.get('diagnostics.enabled')).toBe('0');

    await diagnostics.setDiagnosticsEnabled(true);
    expect(mockFlags.get('diagnostics.enabled')).toBe('1');
    expect(mockInit).toHaveBeenCalledTimes(2);
  });

  it('o toggle desligado tambem bloqueia um beforeSend atrasado', async () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@sentry.example/1';
    const diagnostics = load();
    await diagnostics.initDiagnostics();
    const options = mockInit.mock.calls[0][0] as {
      beforeSend: (event: Record<string, unknown>) => Record<string, unknown> | null;
    };
    await diagnostics.setDiagnosticsEnabled(false);
    expect(options.beforeSend({ message: 'erro' })).toBeNull();
  });

  it('travamento de mais de 3s vira evento com a rota', async () => {
    jest.useFakeTimers();
    try {
      Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
      process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@sentry.example/1';
      const diagnostics = load();
      await diagnostics.initDiagnostics();
      diagnostics.setDiagnosticsRoute('note/[id]');

      // JS bloqueado por 4 s: o relogio anda, mas o timer de 500 ms nao roda.
      jest.setSystemTime(Date.now() + 4_000);
      jest.advanceTimersByTime(500);

      expect(mockCaptureMessage).toHaveBeenCalledWith(
        'thread de JS travada',
        expect.objectContaining({
          level: 'warning',
          tags: { rota: 'note/[id]' },
          extra: expect.objectContaining({ ms: 4_000 }),
          fingerprint: ['js-stall', 'note/[id]'],
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('em producao amostra todo trace e marca a rota sem id de nota', async () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@sentry.example/1';
    const globals = globalThis as unknown as { __DEV__: boolean };
    const original = globals.__DEV__;
    globals.__DEV__ = false;
    try {
      const diagnostics = load();
      await diagnostics.initDiagnostics();
      const options = mockInit.mock.calls[0][0] as {
        tracesSampleRate: number;
        environment: string;
      };
      expect(options.environment).toBe('production');
      expect(options.tracesSampleRate).toBe(1);

      diagnostics.setDiagnosticsRoute('note/[id]');
      expect(mockSetTag).toHaveBeenCalledWith('rota', 'note/[id]');
      expect(mockAddBreadcrumb).toHaveBeenCalledWith({
        category: 'navigation',
        level: 'info',
        message: 'note/[id]',
      });
      expect(mockStartNav).toHaveBeenCalledWith({
        name: 'note/[id]',
        op: 'navigation',
      });

      // Navegar de novo para a mesma rota nao repete a tag nem a trilha.
      diagnostics.setDiagnosticsRoute('note/[id]');
      expect(mockSetTag).toHaveBeenCalledTimes(1);
      expect(mockAddBreadcrumb).toHaveBeenCalledTimes(1);
      expect(mockStartNav).toHaveBeenCalledTimes(1);
    } finally {
      globals.__DEV__ = original;
    }
  });
});
