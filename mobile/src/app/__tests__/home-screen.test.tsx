import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { FlatList, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { Notebook } from '@/core/notebooks';
import type { Recording } from '@/core/types';

import HomeScreen from '../index';

const mockRefresh = jest.fn(async () => undefined);
const mockPull = jest.fn();
const mockPush = jest.fn();
const mockKick = jest.fn();
const mockCreateDraftNote = jest.fn(async () => ({ id: 'draft' }));
const mockArchiveNote = jest.fn();
const mockUnarchiveNote = jest.fn();
const mockRemove = jest.fn();
const mockStartRecording = jest.fn();
const mockSetLastNotebookId = jest.fn(async () => undefined);
const mockSetNoteOrder = jest.fn(async () => undefined);

jest.mock('expo-router', () => ({
  useLocalSearchParams: jest.fn(() => ({})),
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('@/services/appNavigation', () => ({
  back: jest.fn(),
  push: (...args: unknown[]) => mockPush(...args),
}));

jest.mock('@/services/files', () => ({
  directoryBytes: jest.fn(() => 0),
  sessionDirectory: jest.fn(() => ''),
}));

jest.mock('@/state/LibraryContext', () => ({
  useLibrary: () => ({
    recordings: mockRecordings,
    notebooks: NOTEBOOKS,
    ready: true,
    loadError: mockLoadError,
    reload: mockReload,
    refresh: mockRefresh,
    pull: mockPull,
    kick: mockKick,
    createDraftNote: mockCreateDraftNote,
    archiveNote: mockArchiveNote,
    unarchiveNote: mockUnarchiveNote,
    remove: mockRemove,
  }),
}));

jest.mock('@/state/RecordingContext', () => ({
  useRecording: () => ({ start: mockStartRecording }),
}));

jest.mock('@/state/SettingsContext', () => ({
  useSettings: () => ({
    swipeAction: 'archive',
    lastNotebookId: undefined,
    setLastNotebookId: mockSetLastNotebookId,
    noteOrder: 'newest',
    setNoteOrder: mockSetNoteOrder,
  }),
}));

jest.mock('@/state/useActivities', () => ({
  useActivities: () => [],
}));

jest.mock('@/state/useDrive', () => ({
  useDrive: () => ({ status: 'off' }),
}));

jest.mock('@/state/useTranscriptionProgress', () => ({
  useTranscriptionProgress: jest.fn(() => 0),
  useTranscriptionRunning: jest.fn(() => false),
}));

jest.mock('@/dev/perf', () => ({
  useRenderCount: jest.fn(),
  bumpRender: jest.fn(),
}));

jest.mock('expo-haptics', () => ({
  ImpactFeedbackStyle: { Medium: 'Medium' },
  impactAsync: jest.fn(() => Promise.resolve()),
}));

let mockRecordings: Recording[] = [];
let mockLoadError = false;
const mockReload = jest.fn(async () => undefined);

const NOTEBOOKS: Notebook[] = [
  {
    id: 'notas-ao-acaso',
    name: 'Notas ao acaso',
    color: '',
    isDefault: true,
    createdAt: '2026-10-01T10:00:00.000Z',
    updatedAt: '2026-10-01T10:00:00.000Z',
  },
  {
    id: 'nb-book',
    name: 'O nome do vento',
    color: '',
    isDefault: false,
    kind: 'book',
    createdAt: '2026-10-01T10:00:00.000Z',
    updatedAt: '2026-11-07T21:10:00.000Z',
  },
  {
    id: 'nb-mcp',
    name: 'Projetos',
    color: '',
    isDefault: false,
    kind: 'mcp',
    createdAt: '2026-10-01T10:00:00.000Z',
    updatedAt: '2026-10-01T10:00:00.000Z',
  },
];

function rec(id: string, over: Partial<Recording> = {}): Recording {
  return {
    id,
    title: over.title ?? id,
    recordedAt: over.recordedAt ?? '2026-10-01T10:00:00.000Z',
    dir: '',
    segmentCount: 0,
    status: 'completed',
    offset: 0,
    attempts: 0,
    createdAt: over.createdAt ?? '2026-10-01T10:00:00.000Z',
    updatedAt: over.updatedAt ?? '2026-10-01T10:00:00.000Z',
    ...over,
  };
}

function projectBody(date: string, time: string): string {
  return [
    '```dyarium-json',
    `{"v":1,"project":"dyarium","date":"${date}","time":"${time}","host":"vps-dev","detail":"concise","items":[{"kind":"feat","title":"item"}]}`,
    '```',
  ].join('\n');
}

function fullSet(): Recording[] {
  return [
    rec('note-common', {
      notebookId: 'notas-ao-acaso',
      text: 'fechamos o fluxo de selecao',
      recordedAt: '2026-11-09T14:00:00.000Z',
    }),
    rec('note-mcp-1', {
      notebookId: 'nb-mcp',
      title: 'dyarium',
      text: projectBody('2026-11-07', '14:58'),
      recordedAt: '2026-11-07T14:58:00.000Z',
    }),
    rec('note-mcp-2', {
      notebookId: 'nb-mcp',
      title: 'dyarium',
      text: projectBody('2026-11-08', '18:02'),
      recordedAt: '2026-11-08T18:02:00.000Z',
    }),
    rec('chapter-1', {
      notebookId: 'nb-book',
      title: 'Capitulo um',
      text: 'era uma vez',
      recordedAt: '2026-11-07T21:10:00.000Z',
      chapterKind: 'chapter',
    }),
  ];
}

async function drain() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function renderScreen() {
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 34 },
      }}
    >
      <HomeScreen />
    </SafeAreaProvider>,
  );
  await drain();
}

beforeEach(() => {
  mockPush.mockClear();
  mockReload.mockClear();
  mockCreateDraftNote.mockClear();
  mockStartRecording.mockClear();
  mockRecordings = [];
  mockLoadError = false;
});

describe('home misturada (Recentes)', () => {
  it('deixa a virtualizacao montar poucas linhas, sem recortar celulas', async () => {
    mockRecordings = Array.from({ length: 90 }, (_, index) =>
      rec(`n${String(index).padStart(2, '0')}`, {
        notebookId: 'notas-ao-acaso',
        title: `n${String(index).padStart(2, '0')}`,
        text: 'texto',
        recordedAt: new Date(Date.UTC(2026, 10, 30, 12, 0, index)).toISOString(),
      }),
    );

    await renderScreen();

    const list = screen.UNSAFE_getByType(FlatList);
    expect(list.props.initialNumToRender).toBe(10);
    expect(list.props.removeClippedSubviews).toBe(false);
    expect(list.props.data.length).toBeGreaterThanOrEqual(90);
  });

  it('mostra nota, livro e projeto na mesma lista', async () => {
    mockRecordings = fullSet();
    await renderScreen();

    expect(screen.getByText('note-common')).toBeTruthy();
    expect(screen.getByText('O nome do vento')).toBeTruthy();
    expect(screen.getByText('dyarium')).toBeTruthy();

    // Livro e projeto nao entram como notas.
    expect(screen.queryByText('Capitulo um')).toBeNull();
    expect(screen.queryByText('note-mcp-1')).toBeNull();
    expect(screen.queryByText('note-mcp-2')).toBeNull();
  });

  it('ordena por data decrescente: nota nova no topo, depois projeto e livro', async () => {
    mockRecordings = fullSet();
    await renderScreen();

    const titles = screen
      .getAllByText(/note-common|dyarium|O nome do vento/)
      .map((el) => el.props.children);
    expect(titles).toEqual(['note-common', 'dyarium', 'O nome do vento']);
  });

  it('toque no livro abre a tela do livro', async () => {
    mockRecordings = fullSet();
    await renderScreen();

    fireEvent.press(screen.getByText('O nome do vento'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/books/[id]',
      params: { id: 'nb-book' },
    });
  });

  it('toque no projeto abre a superficie Projetos', async () => {
    mockRecordings = fullSet();
    await renderScreen();

    fireEvent.press(screen.getByText('dyarium'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/projects',
      params: { notebook: 'nb-mcp' },
    });
  });

  it('toque na nota abre a nota', async () => {
    mockRecordings = fullSet();
    await renderScreen();

    fireEvent.press(screen.getByText('note-common'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/note/[id]',
      params: { id: 'note-common' },
    });
  });

  it('usa a pilula de captura 123x46 acima da barra e cria audio e texto', async () => {
    await renderScreen();

    const pill = screen.getByTestId('home-capture-pill');
    const pillStyle = StyleSheet.flatten(pill.props.style) as {
      width: number;
      height: number;
      bottom: number;
    };
    expect(pillStyle.width).toBe(123);
    expect(pillStyle.height).toBe(46);
    // 12 acima da barra de 34 do safe area.
    expect(pillStyle.bottom).toBe(46);

    fireEvent.press(screen.getByLabelText('Nova nota de áudio'));
    await drain();
    expect(mockStartRecording).toHaveBeenCalledTimes(1);
    // A tela entra antes da escrita no banco: o id nasce aqui e o rascunho e
    // persistido com ele em seguida.
    const audioPush = mockPush.mock.calls.at(-1)?.[0] as {
      pathname: string;
      params: { noteId: string; from: string };
    };
    expect(audioPush.pathname).toBe('/record');
    expect(audioPush.params.from).toBe('home');
    expect(audioPush.params.noteId).toMatch(/^note_/);
    expect(mockCreateDraftNote).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: audioPush.params.noteId }),
    );

    fireEvent.press(screen.getByLabelText('Nova nota de texto'));
    await drain();
    expect(mockCreateDraftNote).toHaveBeenCalledTimes(2);
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/note/[id]',
      params: { id: 'draft', action: 'text' },
    });

    expect(screen.queryByLabelText('Link')).toBeNull();
    expect(screen.queryByLabelText('Imagem')).toBeNull();
  });

  it('mostra a tag no canto, filtra ao tocar e nao repete o caderno', async () => {
    mockRecordings = [
      rec('com-tag', {
        notebookId: 'notas-ao-acaso',
        text: 'com prazo',
        tags: ['Notas ao acaso', 'prazo'],
        recordedAt: '2026-11-09T14:00:00.000Z',
      }),
      rec('sem-tag', {
        notebookId: 'notas-ao-acaso',
        text: 'sem prazo',
        recordedAt: '2026-11-08T14:00:00.000Z',
      }),
    ];
    await renderScreen();

    expect(screen.queryByLabelText('Tag Notas ao acaso')).toBeNull();
    expect(screen.getByLabelText('Tag prazo')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Tag prazo'));
    await drain();

    expect(screen.getByText('com-tag')).toBeTruthy();
    expect(screen.queryByText('sem-tag')).toBeNull();
  });

  it('mostra erro de leitura e tenta de novo em vez de "biblioteca vazia"', async () => {
    mockLoadError = true;
    await renderScreen();

    expect(screen.getByText('Não foi possível ler a biblioteca')).toBeTruthy();
    expect(screen.queryByText('Nenhuma nota ainda')).toBeNull();

    fireEvent.press(screen.getByText('tentar de novo'));
    await drain();
    expect(mockReload).toHaveBeenCalledTimes(1);
  });
});
