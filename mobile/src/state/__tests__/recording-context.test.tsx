import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import type { Recording } from '@/core/types';
import { upsertRecording } from '@/services/db';
import { storeSegment } from '@/services/files';

import { RecordingProvider, useRecording, useRecordingLive } from '../RecordingContext';

/**
 * O microfone pode falhar no preparo (ocupado por outro app, por exemplo).
 * Nesse caso a sessao nao pode ficar presa: o proximo toque em gravar tem de
 * tentar de novo.
 */

const mockPrepare = jest.fn();
const mockRecord = jest.fn();
const mockStop = jest.fn(async () => undefined);
const mockPause = jest.fn();
const mockListRecordings = jest.fn(async () => [] as Recording[]);
const mockEnqueue = jest.fn(async () => undefined);
const mockConcat = jest.fn(async () => 32_000);
const mockNewestRecorderFile = jest.fn<unknown, []>(() => null);

jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: { android: {} } },
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
  setAudioModeAsync: jest.fn(async () => undefined),
  useAudioRecorder: () => ({
    prepareToRecordAsync: mockPrepare,
    record: mockRecord,
    stop: mockStop,
    pause: mockPause,
    uri: 'file:///rec.aac',
    getStatus: () => ({ metering: -20 }),
  }),
}));

jest.mock('@/services/db', () => ({
  listRecordings: () => mockListRecordings(),
  upsertRecording: jest.fn(async () => undefined),
  // O stop le a linha para preservar o texto do ao vivo; sem linha, nada muda.
  getRecording: jest.fn(async () => null),
}));

jest.mock('@/services/localTranscription', () => ({
  startLiveTranscription: jest.fn(async () => undefined),
  stopLiveTranscription: jest.fn(async () => undefined),
}));

jest.mock('@/services/files', () => ({
  sessionDirUri: (id: string) => `file:///rec-${id}`,
  storeSegment: jest.fn(async () => null),
  newestRecorderFile: () => mockNewestRecorderFile(),
  verifySessionAudio: jest.fn(() => ({ files: 1, bytes: 32_000 })),
  outputFileUri: (id: string) => `file:///out-${id}.aac`,
  concatIO: {},
}));

jest.mock('@/services/notifications', () => ({
  ensureNotificationPermission: jest.fn(async () => true),
  notificationPermissionGranted: jest.fn(async () => true),
}));

jest.mock('@/state/LibraryContext', () => ({
  useLibrary: () => ({
    refresh: jest.fn(async () => undefined),
    enqueue: mockEnqueue,
  }),
}));

jest.mock('@/core/concat', () => ({
  concatenateSegments: () => mockConcat(),
}));

jest.mock('@/dev/perf', () => ({
  bumpRender: jest.fn(),
  mark: jest.fn(),
}));

function Probe() {
  const { active, error, paused, start, stop, pause, unpause, finalizeInterrupted } =
    useRecording();
  const { elapsedMs } = useRecordingLive();
  return (
    <>
      <Text testID="active">{active ? active.id : 'none'}</Text>
      <Text testID="error">{error ?? 'none'}</Text>
      <Text testID="paused">{paused ? 'true' : 'false'}</Text>
      <Text testID="elapsed">{String(elapsedMs)}</Text>
      <Pressable testID="start" onPress={() => void start()}>
        <Text>iniciar</Text>
      </Pressable>
      <Pressable testID="pause" onPress={() => void pause()}>
        <Text>pausar</Text>
      </Pressable>
      <Pressable testID="unpause" onPress={() => void unpause()}>
        <Text>retomar</Text>
      </Pressable>
      <Pressable testID="stop" onPress={() => void stop()}>
        <Text>parar</Text>
      </Pressable>
      <Pressable testID="finalize" onPress={() => void finalizeInterrupted('rec1')}>
        <Text>finalizar</Text>
      </Pressable>
    </>
  );
}

async function settle(times = 8) {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}

function interrupted(id: string, updatedAt: string): Recording {
  return {
    id,
    title: 'interrompida',
    recordedAt: updatedAt,
    dir: `file:///rec-${id}`,
    segmentCount: 1,
    status: 'interrupted',
    offset: 0,
    attempts: 0,
    createdAt: updatedAt,
    updatedAt,
  };
}

describe('RecordingProvider', () => {
  beforeEach(() => {
    mockPrepare.mockReset();
    mockPrepare.mockResolvedValue(undefined);
    mockRecord.mockReset();
    mockStop.mockReset();
    mockStop.mockResolvedValue(undefined);
    mockPause.mockReset();
    mockListRecordings.mockReset();
    mockListRecordings.mockResolvedValue([]);
    mockEnqueue.mockReset();
    mockEnqueue.mockResolvedValue(undefined);
    mockConcat.mockReset();
    mockConcat.mockResolvedValue(32_000);
    mockNewestRecorderFile.mockReset();
    mockNewestRecorderFile.mockReturnValue(null);
    jest.mocked(storeSegment).mockReset();
    jest.mocked(storeSegment).mockResolvedValue(null);
    jest.mocked(upsertRecording).mockReset();
    jest.mocked(upsertRecording).mockResolvedValue(undefined);
  });

  it('recupera a duracao pelo tamanho quando o banco nao a tinha', async () => {
    mockListRecordings.mockResolvedValue([
      {
        id: 'rec1',
        title: 'interrompida',
        recordedAt: '2026-12-06T09:00:00.000Z',
        dir: 'file:///rec-rec1',
        segmentCount: 1,
        status: 'interrupted',
        offset: 0,
        attempts: 0,
        createdAt: '2026-12-06T09:00:00.000Z',
        updatedAt: '2026-12-06T09:01:00.000Z',
      },
    ]);

    render(
      <RecordingProvider>
        <Probe />
      </RecordingProvider>,
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('finalize'));
      await Promise.resolve();
      await Promise.resolve();
    });

    const finished = jest.mocked(upsertRecording).mock.calls.at(-1)?.[0];
    expect(finished).toMatchObject({ status: 'recorded', durationMs: 2_000 });
    expect(mockEnqueue).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 2_000 }));
  });

  it('adota o arquivo vivo quando a sessao e a interrompida mais recente', async () => {
    mockListRecordings.mockResolvedValue([interrupted('rec1', '2026-12-06T09:00:00.000Z')]);
    mockNewestRecorderFile.mockReturnValue({ uri: 'file:///live.aac' });
    jest.mocked(storeSegment).mockResolvedValue('file:///rec-rec1/seg-1.aac');

    render(
      <RecordingProvider>
        <Probe />
      </RecordingProvider>,
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('finalize'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(storeSegment).toHaveBeenCalledWith('rec1', 1, 'file:///live.aac', false);
  });

  it('nao move o arquivo vivo de uma sessao interrompida mais nova', async () => {
    mockListRecordings.mockResolvedValue([
      interrupted('rec1', '2026-12-06T09:00:00.000Z'),
      interrupted('rec2', '2026-12-06T10:00:00.000Z'),
    ]);
    mockNewestRecorderFile.mockReturnValue({ uri: 'file:///live.aac' });

    render(
      <RecordingProvider>
        <Probe />
      </RecordingProvider>,
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('finalize'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(storeSegment).not.toHaveBeenCalled();
  });

  it('mostra a sessao ativa antes de esperar a escrita no banco', async () => {
    let release: () => void = () => undefined;
    jest.mocked(upsertRecording).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );

    render(
      <RecordingProvider>
        <Probe />
      </RecordingProvider>,
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('start'));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // O microfone ja esta gravando e a tela ja tem cronometro/waveform; o
    // registro da sessao entra logo atras.
    expect(screen.getByTestId('active')).not.toHaveTextContent('none');
    expect(screen.getByTestId('error')).toHaveTextContent('none');

    await act(async () => {
      release();
      await Promise.resolve();
    });
  });

  it('libera uma nova tentativa quando o preparo do microfone falha', async () => {
    mockPrepare.mockRejectedValueOnce(new Error('microfone ocupado'));

    render(
      <RecordingProvider>
        <Probe />
      </RecordingProvider>,
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('start'));
    });

    // A sessao nao pode ficar ativa: o aparelho nao esta gravando.
    expect(screen.getByTestId('active')).toHaveTextContent('none');
    expect(screen.getByTestId('error')).toHaveTextContent(
      'Não foi possível iniciar a gravação.',
    );

    // A segunda tentativa tem de chegar ao preparo de novo.
    mockPrepare.mockResolvedValueOnce(undefined);
    await act(async () => {
      fireEvent.press(screen.getByTestId('start'));
    });

    expect(mockPrepare).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('active')).not.toHaveTextContent('none');
  });

  it('pausar fecha o segmento e nao usa recorder.pause', async () => {
    render(
      <RecordingProvider>
        <Probe />
      </RecordingProvider>,
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('start'));
      await settle();
    });
    expect(screen.getByTestId('active')).not.toHaveTextContent('none');

    await act(async () => {
      fireEvent.press(screen.getByTestId('pause'));
      await settle();
    });

    // Pause de verdade: o MediaRecorder para (libera o microfone) e o trecho
    // vira segmento; `recorder.pause` nao e mais usado.
    expect(mockPause).not.toHaveBeenCalled();
    expect(mockStop).toHaveBeenCalledTimes(1);
    expect(storeSegment).toHaveBeenCalledWith(expect.any(String), 0, 'file:///rec.aac', true);
    expect(screen.getByTestId('paused')).toHaveTextContent('true');
  });

  it('retomar reabre o microfone com prepare e record', async () => {
    render(
      <RecordingProvider>
        <Probe />
      </RecordingProvider>,
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('start'));
      await settle();
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('pause'));
      await settle();
    });

    mockPrepare.mockClear();
    mockRecord.mockClear();

    await act(async () => {
      fireEvent.press(screen.getByTestId('unpause'));
      await settle();
    });

    expect(mockPrepare).toHaveBeenCalledTimes(1);
    expect(mockRecord).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('paused')).toHaveTextContent('false');
  });

  it('parar enquanto pausado nao fecha o segmento uma segunda vez', async () => {
    render(
      <RecordingProvider>
        <Probe />
      </RecordingProvider>,
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('start'));
      await settle();
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('pause'));
      await settle();
    });
    expect(mockStop).toHaveBeenCalledTimes(1);
    expect(storeSegment).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.press(screen.getByTestId('stop'));
      await settle(12);
    });

    // O segmento ja foi fechado na pausa: nada de stop de novo nem outra
    // gravacao do mesmo trecho.
    expect(mockStop).toHaveBeenCalledTimes(1);
    expect(storeSegment).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('active')).toHaveTextContent('none');
  });

  it('mantem o tempo ao pausar e ao parar pausado', async () => {
    jest.useFakeTimers();
    try {
      render(
        <RecordingProvider>
          <Probe />
        </RecordingProvider>,
      );

      await act(async () => {
        fireEvent.press(screen.getByTestId('start'));
        await settle();
      });

      await act(async () => {
        jest.advanceTimersByTime(3_000);
      });
      const beforePause = Number(screen.getByTestId('elapsed').props.children);
      expect(beforePause).toBeGreaterThanOrEqual(2_000);

      await act(async () => {
        fireEvent.press(screen.getByTestId('pause'));
        await settle();
      });
      // O tempo para de contar no instante da pausa.
      await act(async () => {
        jest.advanceTimersByTime(5_000);
        await settle();
      });
      const duringPause = Number(screen.getByTestId('elapsed').props.children);
      expect(duringPause).toBe(beforePause);

      await act(async () => {
        fireEvent.press(screen.getByTestId('stop'));
        await settle(12);
      });
      const finished = jest.mocked(upsertRecording).mock.calls.at(-1)?.[0];
      // A duracao final e o tempo ate a pausa, sem o tempo parado.
      expect(Math.abs((finished?.durationMs ?? -1) - beforePause)).toBeLessThan(1_000);
    } finally {
      jest.useRealTimers();
    }
  });
});
