import { AppState } from 'react-native';

import type { Recording } from '@/core/types';

import * as activity from '../activity';
import {
  maybeTranscribeLocally,
  releaseTranscriptionContexts,
  stopTranscription,
  transcribeLocally,
  transcribePendingLocally,
} from '../localTranscription';
import { acquireHeavyWork, holdMicrophone, releaseMicrophone, resetHeavyWorkForTests } from '../heavyWork';

const mockListRecordings = jest.fn<Promise<Recording[]>, []>();
const mockGetRecording = jest.fn<Promise<Recording | null>, [string]>();
const mockUpsertRecording = jest.fn<Promise<void>, [Recording]>();
const mockLoadPrefs = jest.fn();
const mockWillTranscribeLocally = jest.fn<Promise<boolean>, []>();
const mockLoadWhisper = jest.fn();
const mockDecode = jest.fn();
const mockCaptureFailure = jest.fn();

jest.mock('expo-file-system', () => {
  const WAV_MS = 60_000;
  class MockFile {
    uri: string;
    exists = true;
    constructor(base: string | { uri: string }, name?: string) {
      this.uri = typeof base === 'string' ? base : `${base.uri}/${name ?? ''}`;
    }
    get size() {
      // WAV de trabalho simulado com tres janelas de um minuto.
      return this.uri.endsWith('.chunk.wav') ? 0 : 44 + 3 * WAV_MS * 32;
    }
    open() {
      return {
        offset: 0,
        get size() {
          return 0;
        },
        readBytes: (length: number) => new Uint8Array(Math.max(0, length)),
        writeBytes: () => undefined,
        close: () => undefined,
      };
    }
    create() {}
    delete() {
      this.exists = false;
    }
  }
  return {
    Directory: class {
      uri: string;
      exists = true;
      constructor(base: string | { uri: string }, name: string) {
        this.uri = typeof base === 'string' ? `${base}/${name}` : `${base.uri}/${name}`;
      }
      create() {}
      list() {
        return [];
      }
    },
    File: MockFile,
    FileMode: { ReadOnly: 'r', Append: 'wa' },
    Paths: { document: '/doc', cache: '/cache' },
  };
});

jest.mock('../../../modules/audio-decode', () => ({
  audioDecodeAvailable: () => true,
  decodeToWav: (...args: unknown[]) => mockDecode(...args),
}));

jest.mock('../../../modules/foreground-task', () => ({
  startForegroundTask: jest.fn(),
  stopForegroundTask: jest.fn(),
  updateForegroundTask: jest.fn(),
}));

jest.mock('../activity', () => ({
  startActivity: jest.fn(),
  updateActivity: jest.fn(),
  finishActivity: jest.fn(),
  failActivity: jest.fn(),
  cancelActivity: jest.fn(),
}));

jest.mock('../db', () => ({
  listRecordings: () => mockListRecordings(),
  getRecording: (...args: [string]) => mockGetRecording(...args),
  upsertRecording: (...args: [Recording]) => mockUpsertRecording(...args),
}));

jest.mock('../notifications', () => ({
  ensureNotificationPermission: jest.fn(),
  notifyIfHidden: jest.fn(),
  notifyActivity: jest.fn(),
}));

jest.mock('../uploaderLoop', () => ({ emitRecording: jest.fn() }));
jest.mock('../secure', () => ({ loadPrefs: () => mockLoadPrefs() }));
jest.mock('../transcriptionModels', () => ({
  modelFilePath: () => '/models/tiny.bin',
  resolveTranscriptionModel: () => ({ id: 'tiny', label: 'Tiny', fileName: 'ggml-tiny.bin', sizeBytes: 1, rank: 1 }),
  installedModels: () => [{ id: 'tiny', bytes: 1 }],
}));
jest.mock('../transcriptSync', () => ({ pushTranscript: jest.fn(async () => true) }));
jest.mock('../diagnostics', () => ({
  captureTranscriptionFailure: (...args: unknown[]) => mockCaptureFailure(...args),
}));

// Sem o modulo nativo a transcricao para antes de tocar no audio: o teste
// observa quais notas sequer foram lidas.
jest.mock('../whisper', () => ({
  loadWhisper: () => mockLoadWhisper(),
  localTranscriptionAvailable: () => true,
  willTranscribeLocally: () => mockWillTranscribeLocally(),
  transcriptionPlace: async () => ({
    place: 'device',
    runsHere: true,
    runsOnDevice: true,
    needsModel: false,
    needsKey: false,
    needsServer: false,
    blocked: false,
  }),
}));

function base(overrides: Partial<Recording> = {}): Recording {
  return {
    id: 'r1',
    title: 'nota',
    recordedAt: '2026-10-20T10:00:00.000Z',
    dir: '',
    segmentCount: 1,
    status: 'completed',
    offset: 0,
    attempts: 0,
    filePath: '/audio/r1.aac',
    createdAt: '2026-10-20T10:00:00.000Z',
    updatedAt: '2026-10-20T10:00:00.000Z',
    ...overrides,
  };
}

const serverNote = base({
  id: 'srv',
  entryId: 'e1',
  transcript: 'texto do servidor',
  transcriptStatus: 'ready',
  transcriptOrigin: 'server',
});
const readyWithoutFlag = base({ id: 'srv2', entryId: 'e2', transcriptStatus: 'ready' });
const localPending = base({
  id: 'loc',
  entryId: 'e3',
  transcriptStatus: 'pending',
  transcriptOrigin: 'local',
});
const notUploaded = base({ id: 'novo' });

const byId: Record<string, Recording> = {
  srv: serverNote,
  srv2: readyWithoutFlag,
  loc: localPending,
  novo: notUploaded,
};

beforeEach(() => {
  jest.clearAllMocks();
  // A fila so inicia trabalho pesado com o app na frente.
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
  resetHeavyWorkForTests();
  mockWillTranscribeLocally.mockResolvedValue(true);
  mockLoadWhisper.mockReturnValue(null);
  mockDecode.mockReset();
  mockLoadPrefs.mockResolvedValue({ transcriptionModel: 'tiny' });
  mockGetRecording.mockImplementation(async (id) => byId[id] ?? null);
  mockListRecordings.mockResolvedValue([serverNote, readyWithoutFlag, localPending, notUploaded]);
});

/**
 * O defeito: ligar a transcricao local e baixar o modelo fazia a fila varrer o
 * acervo e refazer tudo o que o servidor tinha transcrito enquanto a opcao
 * estava desligada.
 */
describe('transcribePendingLocally', () => {
  it('nao refaz nota que o servidor transcreveu', async () => {
    await transcribePendingLocally();

    const ids = mockGetRecording.mock.calls.map(([id]) => id);
    expect(ids).not.toContain('srv');
    expect(ids).not.toContain('srv2');
    // O que e nosso continua: a passada local interrompida e a nota nova.
    expect(ids).toContain('loc');
    expect(ids).toContain('novo');
  });

  it('nao reabre o audio de nota pendente que pertence ao servidor', async () => {
    const uploadingAtServer = base({ id: 'srv3', entryId: 'e9', transcriptStatus: 'pending' });
    mockListRecordings.mockResolvedValue([uploadingAtServer]);

    await transcribePendingLocally();

    expect(mockGetRecording).not.toHaveBeenCalledWith('srv3');
  });

  it('nao comeca trabalho pesado com o app em segundo plano', async () => {
    Object.defineProperty(AppState, 'currentState', { value: 'background', configurable: true });

    await transcribePendingLocally();

    expect(mockGetRecording).not.toHaveBeenCalled();
  });

  it('nao faz nada com a transcricao local desligada', async () => {
    mockWillTranscribeLocally.mockResolvedValue(false);

    await transcribePendingLocally();

    expect(mockListRecordings).not.toHaveBeenCalled();
  });
});

describe('transcribeLocally', () => {
  it('parada manual nao e refeita sozinha no boot da mesma sessao', async () => {
    mockListRecordings.mockResolvedValue([localPending]);

    // O usuario parou a passada: o boot nao pode reabrir a mesma nota em loop.
    await stopTranscription('loc');
    await transcribePendingLocally();

    expect(mockLoadPrefs).not.toHaveBeenCalled();
  });

  it('o botao Transcrever vence a parada manual anterior', async () => {
    mockLoadWhisper.mockReturnValue({});
    mockDecode.mockRejectedValueOnce(new Error('sem audio'));

    await stopTranscription('loc');
    await transcribeLocally('loc');

    expect(mockLoadPrefs).toHaveBeenCalled();
  });

  it('retomar a passada nao apaga o texto que ja estava na nota', async () => {
    const withText = { ...localPending, transcript: 'texto antigo' };
    mockGetRecording.mockResolvedValue(withText);
    mockLoadWhisper.mockReturnValue({});
    mockDecode.mockRejectedValueOnce(new Error('sem audio'));

    await transcribeLocally('loc');

    const first = mockUpsertRecording.mock.calls[0]?.[0];
    expect(first?.transcript).toBe('texto antigo');
    // O timer de ociosidade do contexto nao deve segurar a suite aberta.
    await releaseTranscriptionContexts();
  });

  it('diz que o formato do audio importado nao e suportado', async () => {
    mockLoadWhisper.mockReturnValue({});
    mockDecode.mockRejectedValueOnce(new Error('nenhum frame AAC encontrado'));

    const outcome = await transcribeLocally('loc');

    expect(outcome).toEqual({ status: 'failed', reason: 'decode' });
    expect(activity.failActivity as jest.Mock).toHaveBeenCalledWith(
      expect.any(String),
      'Formato de áudio não suportado',
    );
    // A falha fica gravada: a proxima abertura nao reabre o audio para falhar
    // de novo, e o poll do servidor para.
    expect(mockUpsertRecording).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'loc', transcriptStatus: 'failed' }),
    );
    // Sem isto o travamento existiria sem aparecer no Sentry.
    expect(mockCaptureFailure).toHaveBeenCalledWith(
      expect.objectContaining({ engine: 'device', reason: 'decode' }),
      expect.any(Error),
    );
    await releaseTranscriptionContexts();
  });

  it('falha gravada nao e refeita sozinha no boot seguinte', async () => {
    const failed = { ...localPending, transcriptStatus: 'failed' as const };
    mockListRecordings.mockResolvedValue([failed]);

    await transcribePendingLocally();

    expect(mockLoadPrefs).not.toHaveBeenCalled();
  });

  it('parada manual fica gravada como falha para o proximo boot', async () => {
    await stopTranscription('loc');

    expect(mockUpsertRecording).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'loc', transcriptStatus: 'failed' }),
    );
  });
});

describe('maybeTranscribeLocally', () => {
  it('nao refaz uma transcricao pronta nem pelo caminho do botao', async () => {
    await maybeTranscribeLocally('srv');

    expect(mockGetRecording).toHaveBeenCalledWith('srv');
    expect(mockLoadPrefs).not.toHaveBeenCalled();
  });

  it('transcreve a nota nova quando o usuario pede', async () => {
    await maybeTranscribeLocally('novo');

    expect(mockLoadPrefs).toHaveBeenCalled();
  });
});

describe('microfone reservado pela gravacao', () => {
  it('nao inicia a passada quando o microfone e segurado depois do lease', async () => {
    // Outro trabalho segura a fila para a transcorrencia ficar esperando.
    const blocker = await acquireHeavyWork('transcription');
    mockLoadWhisper.mockReturnValue({});
    const pending = transcribeLocally('loc');
    // Deixa a transcorrencia chegar na fila.
    await new Promise((resolve) => setTimeout(resolve, 0));

    // O lease sai e, no mesmo instante, a gravacao reserva o microfone: a
    // passada nao pode comecar a decodificar/transcrever.
    blocker.release();
    holdMicrophone();

    const outcome = await pending;
    expect(outcome).toEqual({ status: 'pending', reason: 'engine' });
    expect(mockDecode).not.toHaveBeenCalled();
    releaseMicrophone();
  });
});

describe('audio longo', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('nao para por prazo total: tres janelas passam de cinco minutos e concluem', async () => {
    jest.useFakeTimers();
    let chunks = 0;
    mockLoadWhisper.mockReturnValue({
      initWhisper: async () => ({
        transcribe: (_path: string, options: { onProgress?: (value: number) => void }) => {
          chunks += 1;
          const promise = new Promise<{
            result: string;
            language: string;
            segments: { text: string; t0: number; t1: number }[];
          }>((resolve) => {
            // Cada janela leva 120 s e segue reportando progresso: antes disso
            // o watchdog total de 5 min matava a passada no terceiro trecho.
            let tick = 0;
            const progress = setInterval(() => {
              tick += 1;
              options.onProgress?.(Math.min(90, tick * 10));
            }, 20_000);
            setTimeout(() => {
              clearInterval(progress);
              resolve({
                result: 'trecho',
                language: 'pt',
                segments: [{ text: `trecho ${chunks}`, t0: 0, t1: 1000 }],
              });
            }, 120_000);
          });
          return { promise, stop: async () => undefined };
        },
        release: async () => undefined,
      }),
    });
    mockLoadPrefs.mockResolvedValue({ transcriptionModel: 'tiny', transcriptionLanguage: 'pt' });
    mockGetRecording.mockResolvedValue(
      base({ transcriptStatus: 'pending', transcriptCheckpointMs: 0 }),
    );

    const pending = transcribeLocally('r1');
    await jest.advanceTimersByTimeAsync(400_000);
    const outcome = await pending;
    expect(outcome.status).toBe('ready');
    expect(chunks).toBe(3);
    expect(mockUpsertRecording).toHaveBeenCalledWith(
      expect.objectContaining({ transcriptStatus: 'ready', hasTranscript: true }),
    );
  });
});
