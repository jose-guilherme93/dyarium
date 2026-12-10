import { act, render, screen } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Text } from 'react-native';

import { runUploadQueueOnce } from '@/services/uploaderLoop';
import type { Recording } from '@/core/types';

import { LibraryProvider, useLibrary } from '../LibraryContext';

/**
 * `refresh` devolve a lista ja mesclada, nao a que veio do banco.
 *
 * Quem aquece cache com ela (o Painel de metricas) precisa dos mesmos objetos
 * que a tela desenha; se a lista devolvida fosse a do banco, cada refresh
 * criaria objetos novos e o cache por identidade nunca acertaria.
 */

const mockListRecordings = jest.fn();
const mockUpsertRecording = jest.fn<Promise<void>, [Recording]>(async () => undefined);
const mockGetRecording = jest.fn<Promise<Recording | null>, [string]>();
const mockUpdateRecordingNote = jest.fn<
  Promise<void>,
  [string, { title?: string; text?: string }]
>(async () => undefined);
const mockNotifyLocalChange = jest.fn();
const mockListTrashed = jest.fn<Promise<Recording[]>, []>(async () => []);

jest.mock('@/services/db', () => ({
  listRecordings: (...args: unknown[]) => mockListRecordings(...args),
  listTrashedRecordings: () => mockListTrashed(),
  upsertRecording: (recording: Recording) => mockUpsertRecording(recording),
  getRecording: (id: string) => mockGetRecording(id),
  updateRecordingNote: (id: string, patch: { title?: string; text?: string }) =>
    mockUpdateRecordingNote(id, patch),
  deleteRecordingRow: jest.fn(async () => undefined),
  // O estado de sync por ambiente vive no mesmo banco; os testes de contexto
  // nao precisam de SQLite real, so da escrita dos tombstones.
  getDatabase: jest.fn(async () => ({ runAsync: jest.fn(async () => undefined) })),
}));

jest.mock('@/services/notebooks', () => ({
  listNotebooks: jest.fn(async () => []),
  deleteLocalNotebook: jest.fn(async () => undefined),
  insertLocalNotebook: jest.fn(async () => undefined),
  updateLocalNotebook: jest.fn(async () => undefined),
}));

jest.mock('@/services/uploaderLoop', () => ({
  observeUploads: () => () => undefined,
  emitRecording: jest.fn(),
  runUploadQueueOnce: jest.fn(async () => undefined),
}));

jest.mock('@/services/notebookSync', () => ({ pushNotebooks: jest.fn(async () => undefined) }));
jest.mock('@/services/entries', () => ({
  deleteServerEntry: jest.fn(async () => undefined),
  restoreServerEntry: jest.fn(async () => undefined),
}));
jest.mock('@/services/localChange', () => ({ notifyLocalChange: () => mockNotifyLocalChange() }));
jest.mock('@/services/trash', () => ({ purgeExpiredTrash: jest.fn(async () => 0) }));
jest.mock('@/services/files', () => ({
  deleteSessionAudioFiles: jest.fn(async () => 0),
  deleteSessionFiles: jest.fn(async () => undefined),
}));
jest.mock('@/services/clock', () => ({ clockNode: jest.fn(async () => 'dev_teste') }));
jest.mock('@/services/noteVisibility', () => ({ backgroundPaused: () => false, noteIsOpen: () => false }));
jest.mock('@/services/pull', () => ({ pullServerEntries: jest.fn(async () => 0) }));
jest.mock('@/services/transcripts', () => ({ fetchTranscriptsOnce: jest.fn(async () => 0) }));
jest.mock('@/dev/perf', () => ({ bumpRender: jest.fn() }));
jest.mock('../SettingsContext', () => ({ useSettings: () => ({ config: null }) }));

const base: Recording = {
  id: 'nota-1',
  title: 'Nota',
  text: 'um',
  createdAt: '2026-10-01T10:00:00.000Z',
  updatedAt: '2026-10-01T10:00:00.000Z',
  recordedAt: '2026-10-01T10:00:00.000Z',
  dir: 'file:///nota',
  segmentCount: 0,
  offset: 0,
  attempts: 0,
  status: 'completed',
  source: 'text',
  tags: [],
  notebookId: 'notas-ao-acaso',
};

function note(patch: Partial<Recording>): Recording {
  return { ...base, ...patch };
}

let latest: {
  recordings: Recording[];
  ready: boolean;
  loadError: boolean;
  reload: () => Promise<void>;
  refresh: () => Promise<Recording[]>;
  updateNote: (id: string, patch: { title?: string; text?: string }) => Promise<void>;
  kick: () => void;
  remove: (id: string) => Promise<void>;
  restoreFromTrash: (id: string) => Promise<void>;
} | null = null;

function Probe() {
  const { recordings, ready, loadError, reload, refresh, remove, restoreFromTrash, updateNote, kick } =
    useLibrary();
  useEffect(() => {
    latest = { recordings, ready, loadError, reload, refresh, remove, restoreFromTrash, updateNote, kick };
  }, [recordings, ready, loadError, reload, refresh, remove, restoreFromTrash, updateNote, kick]);
  return <Text>{recordings.map((item) => item.text).join('|')}</Text>;
}

async function mount(initial: Recording[]) {
  mockListRecordings.mockResolvedValue(initial);
  render(
    <LibraryProvider>
      <Probe />
    </LibraryProvider>,
  );
  await act(async () => {});
}

describe('LibraryProvider boot', () => {
  beforeEach(() => {
    latest = null;
    mockListRecordings.mockReset();
  });

  it('marca erro de leitura em vez de biblioteca vazia quando o SQLite falha', async () => {
    mockListRecordings.mockRejectedValue(new Error('database is locked'));
    render(
      <LibraryProvider>
        <Probe />
      </LibraryProvider>,
    );
    await act(async () => {});

    expect(latest!.ready).toBe(true);
    expect(latest!.loadError).toBe(true);
  });

  it('limpa o erro quando a nova tentativa consegue ler', async () => {
    mockListRecordings
      .mockRejectedValueOnce(new Error('database is locked'))
      .mockResolvedValueOnce([note({ id: 'a', text: 'voltou' })]);
    render(
      <LibraryProvider>
        <Probe />
      </LibraryProvider>,
    );
    await act(async () => {});
    expect(latest!.loadError).toBe(true);

    await act(async () => {
      await latest!.reload();
    });

    expect(latest!.loadError).toBe(false);
    expect(screen.getByText('voltou')).toBeTruthy();
  });
});

describe('LibraryProvider.refresh', () => {
  beforeEach(() => {
    latest = null;
    mockListRecordings.mockReset();
  });

  it('reaproveita o objeto que a tela ja desenha quando a nota nao mudou', async () => {
    const first = note({ id: 'a', text: 'um' });
    await mount([first]);
    expect(screen.getByText('um')).toBeTruthy();

    // O banco devolve objetos novos a cada leitura; a nota nao mudou.
    const reread = note({ id: 'a', text: 'um' });
    mockListRecordings.mockResolvedValueOnce([reread]);

    let returned: Recording[] = [];
    await act(async () => {
      returned = await latest!.refresh();
    });

    expect(returned).toHaveLength(1);
    expect(returned[0]).toBe(first);
    expect(latest!.recordings[0]).toBe(returned[0]);
    expect(screen.getByText('um')).toBeTruthy();
  });

  it('kick sem item na fila nao rele a biblioteca inteira', async () => {
    await mount([note({ id: 'a', text: 'um' })]);
    mockListRecordings.mockClear();

    await act(async () => {
      await latest!.kick();
    });

    expect(mockListRecordings).not.toHaveBeenCalled();
  });

  it('autosave identico nao grava nem acorda o auto-sync do Drive', async () => {
    await mount([note({ id: 'a', text: 'um' })]);

    await act(async () => {
      await latest!.updateNote('a', { title: 'Nota', text: 'um' });
    });

    expect(mockUpdateRecordingNote).not.toHaveBeenCalled();
    expect(mockNotifyLocalChange).not.toHaveBeenCalled();

    await act(async () => {
      await latest!.updateNote('a', { text: 'dois' });
    });

    expect(mockUpdateRecordingNote).toHaveBeenCalledWith('a', { text: 'dois' });
    expect(mockNotifyLocalChange).toHaveBeenCalledTimes(1);
  });

  it('apaga para a lixeira sem liberar o audio na hora', async () => {
    const first = note({ id: 'a', text: 'um' });
    await mount([first]);
    mockGetRecording.mockResolvedValue(first);

    await act(async () => {
      await latest!.remove('a');
    });

    const trashed = mockUpsertRecording.mock.calls.at(-1)?.[0] as Recording;
    expect(trashed.deletedAt).toBeTruthy();
    expect(latest!.recordings).toEqual([]);
  });

  it('restaura a nota apagada e esquece a data da lixeira', async () => {
    const trashed = note({ id: 'a', text: 'um', deletedAt: '2026-10-27T10:00:00.000Z' });
    await mount([]);
    mockGetRecording.mockResolvedValue(trashed);
    mockListRecordings.mockResolvedValueOnce([note({ id: 'a', text: 'um' })]);

    await act(async () => {
      await latest!.restoreFromTrash('a');
    });

    const restored = mockUpsertRecording.mock.calls.at(-1)?.[0] as Recording;
    expect(restored.deletedAt).toBeUndefined();
    expect(latest!.recordings.map((item) => item.id)).toEqual(['a']);
  });

  it('devolve o objeto novo quando a nota mudou', async () => {
    const first = note({ id: 'a', text: 'um' });
    await mount([first]);

    const changed = note({ id: 'a', text: 'dois', updatedAt: '2026-10-02T10:00:00.000Z' });
    mockListRecordings.mockResolvedValueOnce([changed]);

    let returned: Recording[] = [];
    await act(async () => {
      returned = await latest!.refresh();
    });

    expect(returned).toEqual([changed]);
    expect(returned[0]).toBe(changed);
    expect(latest!.recordings[0]).toBe(changed);
    expect(screen.getByText('dois')).toBeTruthy();
  });

  it('sem servidor nao tenta enviar a fila a cada 15 s', async () => {
    jest.useFakeTimers();
    try {
      const queued = note({
        id: 'fila',
        status: 'queued',
        source: 'microphone',
        filePath: 'file:///nota/original.m4a',
        sizeBytes: 1024,
      });
      await mount([queued]);

      const upload = runUploadQueueOnce as jest.Mock;
      // Deixa a cadeia do boot (6 s) e a espera do trabalho pesado (10 s)
      // terminarem: ela roda uma vez mesmo sem servidor para retomar a fila do
      // aparelho. O que este teste mede e o worker de 15 s depois disso.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(17_000);
      });
      upload.mockClear();

      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });

      // Sem config o worker nao tem para onde enviar: nada de reler o SQLite
      // e re-renderizar a home a cada ciclo.
      expect(upload).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
