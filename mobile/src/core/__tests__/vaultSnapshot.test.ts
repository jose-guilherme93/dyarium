import {
  mergeSnapshotNotes,
  mergeStateNotebooks,
  mergeStateNotes,
  notebookFromState,
  notebooksToState,
  notesSnapshotNoteFromState,
  parseVaultSnapshot,
  parseVaultState,
  preserveSnapshotContent,
  preserveStateContent,
  recordingFromSnapshotNote,
  shouldRestoreNote,
  snapshotFromRecordings,
  stateNotesFromRecordings,
  type VaultSnapshotNote,
  type VaultStateNote,
} from '../vaultSnapshot';
import type { Notebook } from '../notebooks';
import type { Recording } from '../types';

function recording(overrides: Partial<Recording> = {}): Recording {
  return {
    id: 'n1',
    title: 'Conversa',
    recordedAt: '2026-11-21T14:20:00.000Z',
    dir: 'recordings/n1',
    segmentCount: 1,
    status: 'completed',
    source: 'text',
    offset: 0,
    attempts: 0,
    createdAt: '2026-11-21T14:20:00.000Z',
    updatedAt: '2026-11-21T14:20:00.000Z',
    text: 'corpo',
    ...overrides,
  };
}

function snapshotNote(overrides: Partial<VaultSnapshotNote> = {}): VaultSnapshotNote {
  return {
    id: 'n1',
    title: 'Conversa',
    recordedAt: '2026-11-21T14:20:00.000Z',
    updatedAt: '2026-11-21T14:20:00.000Z',
    text: 'corpo',
    ...overrides,
  };
}

function snapshot(notes: VaultSnapshotNote[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    vaultId: 'abc123',
    createdAt: '2026-11-22T10:00:00.000Z',
    notes,
    ...extra,
  });
}

describe('retrato do cofre (backup.enc)', () => {
  it('le o formato do web', () => {
    const parsed = parseVaultSnapshot(snapshot([snapshotNote()]));
    expect(parsed.version).toBe(1);
    expect(parsed.notes).toHaveLength(1);
    expect(parsed.notes[0]).toMatchObject({ id: 'n1', title: 'Conversa', text: 'corpo' });
  });

  it('recusa versao desconhecida, JSON invalido e lista que nao e lista', () => {
    expect(() => parseVaultSnapshot(snapshot([], { version: 2 }))).toThrow();
    expect(() => parseVaultSnapshot('{')).toThrow();
    expect(() => parseVaultSnapshot(JSON.stringify({ version: 1, notes: {} }))).toThrow();
  });

  it('recusa id invalido, texto acima do teto e notas demais', () => {
    expect(() => parseVaultSnapshot(snapshot([snapshotNote({ id: '' })]))).toThrow();
    expect(() => parseVaultSnapshot(snapshot([snapshotNote({ id: 'x'.repeat(200) })]))).toThrow();
    expect(() =>
      parseVaultSnapshot(snapshot([snapshotNote({ text: 'x'.repeat(16 * 1024 * 1024 + 1) })])),
    ).toThrow();
    const many = Array.from({ length: 50_001 }, (_, i) => snapshotNote({ id: `n${i}` }));
    expect(() => parseVaultSnapshot(snapshot(many))).toThrow();
  });

  it('aceita o texto grande que o cliente ainda consegue gravar', () => {
    const text = 'x'.repeat(3 * 1024 * 1024);
    expect(parseVaultSnapshot(snapshot([snapshotNote({ text })])).notes[0].text).toHaveLength(
      text.length,
    );
  });

  it('aceita null do backup antigo nos campos opcionais', () => {
    const parsed = parseVaultSnapshot(
      snapshot([
        {
          ...snapshotNote(),
          title: null,
          tags: null,
          notebookId: null,
          archived: null,
          icon: null,
          author: null,
          text: null,
        } as unknown as VaultSnapshotNote,
      ]),
    );
    expect(parsed.notes[0]).toMatchObject({ id: 'n1', title: '' });
    expect(parsed.notes[0].tags).toBeUndefined();
    expect(parsed.notes[0].text).toBeUndefined();
  });

  it('recusa data invalida e tags fora do formato', () => {
    expect(() => parseVaultSnapshot(snapshot([snapshotNote({ updatedAt: 'ontem' })]))).toThrow(
      'campo updatedAt',
    );
    expect(() => parseVaultSnapshot(snapshot([snapshotNote({ tags: [1 as unknown as string] })]))).toThrow();
    expect(() => parseVaultSnapshot(snapshot([snapshotNote({ tags: ['x'.repeat(80)] })]))).toThrow();
  });

  it('respeita o teto de bytes do arquivo', () => {
    const huge = JSON.stringify({ version: 1, notes: [snapshotNote({ text: 'x'.repeat(70 * 1024 * 1024) })] });
    expect(() => parseVaultSnapshot(huge)).toThrow();
  });

  it('monta o retrato a partir das notas vivas', () => {
    const notes = snapshotFromRecordings([
      recording(),
      recording({ id: 'n2', archived: true, tags: ['ideia'], notebookId: 'book1', icon: '✦' }),
    ]);
    expect(notes.map((note) => note.id)).toEqual(['n1', 'n2']);
    expect(notes[1]).toMatchObject({ archived: true, tags: ['ideia'], notebookId: 'book1', icon: '✦' });
  });

  it('nao inclui nota apagada no retrato', () => {
    const notes = snapshotFromRecordings([recording({ deletedAt: '2026-11-22T00:00:00.000Z' })]);
    expect(notes).toHaveLength(0);
  });

  it('une os dois lados pelo id e deixa vencer o mais novo', () => {
    const merged = mergeSnapshotNotes(
      [snapshotNote({ text: 'local' }), snapshotNote({ id: 'n2', title: 'so local' })],
      [
        snapshotNote({ text: 'remoto', updatedAt: '2026-11-22T00:00:00.000Z' }),
        snapshotNote({ id: 'n3', title: 'so remoto' }),
      ],
    );
    expect(merged.find((note) => note.id === 'n1')?.text).toBe('remoto');
    expect(merged.map((note) => note.id)).toEqual(['n1', 'n2', 'n3']);
  });

  it('empate fica com o local e nao reescreve', () => {
    const merged = mergeSnapshotNotes([snapshotNote({ text: 'local' })], [snapshotNote({ text: 'remoto' })]);
    expect(merged[0].text).toBe('local');
  });

  it('nao restaura nota local mais nova nem nota apagada depois do retrato', () => {
    const old = snapshotNote({ updatedAt: '2026-11-21T00:00:00.000Z' });
    expect(
      shouldRestoreNote(recording({ updatedAt: '2026-11-22T00:00:00.000Z' }), old),
    ).toBe(false);
    expect(
      shouldRestoreNote(recording({ deletedAt: '2026-11-22T00:00:00.000Z' }), old),
    ).toBe(false);
    expect(
      shouldRestoreNote(recording({ updatedAt: '2026-11-20T00:00:00.000Z' }), old),
    ).toBe(true);
  });

  it('preserva audio, transcricao e diretorio locais ao aplicar o retrato', () => {
    const existing = recording({
      dir: 'recordings/n1',
      filePath: 'file:///recordings/n1/audio.aac',
      transcript: 'fala',
      hasTranscript: true,
      durationMs: 5000,
      updatedAt: '2026-11-20T00:00:00.000Z',
      status: 'completed',
    });
    const applied = recordingFromSnapshotNote(
      snapshotNote({ title: 'novo titulo', text: 'novo corpo', updatedAt: '2026-11-22T00:00:00.000Z' }),
      existing,
      'hlc-1',
    );
    expect(applied).toMatchObject({
      id: 'n1',
      title: 'novo titulo',
      text: 'novo corpo',
      updatedAt: '2026-11-22T00:00:00.000Z',
      filePath: 'file:///recordings/n1/audio.aac',
      transcript: 'fala',
      hasTranscript: true,
      durationMs: 5000,
      updatedHlc: 'hlc-1',
      status: 'completed',
    });
  });

  it('nota nova nasce concluida, sem arquivo nem transcricao', () => {
    const applied = recordingFromSnapshotNote(snapshotNote(), null, 'hlc-2');
    expect(applied).toMatchObject({
      id: 'n1',
      status: 'completed',
      source: 'text',
      dir: '',
      segmentCount: 0,
      notebookId: 'notas-ao-acaso',
    });
    expect(applied.filePath).toBeUndefined();
    expect(applied.transcript).toBeUndefined();
  });

  it('retrato vazio nao apaga a transcricao que o aparelho tem', () => {
    const existing = recording({
      transcript: 'texto transcrito no aparelho',
      transcriptSegments: [{ text: 'texto transcrito no aparelho', start_ms: 0, end_ms: 1000 }],
      transcriptStatus: 'ready',
      hasTranscript: true,
      updatedAt: '2026-11-20T00:00:00.000Z',
    });
    const applied = recordingFromSnapshotNote(
      stateNote({
        text: 'corpo novo do web',
        updatedAt: '2026-11-22T00:00:00.000Z',
        transcript: '',
        transcriptSegments: [],
        transcriptStatus: 'pending',
        hasTranscript: false,
      }),
      existing,
      'hlc-3',
    );

    expect(applied.text).toBe('corpo novo do web');
    expect(applied.transcript).toBe('texto transcrito no aparelho');
    expect(applied.transcriptStatus).toBe('ready');
    expect(applied.hasTranscript).toBe(true);
    expect(applied.transcriptSegments).toHaveLength(1);
  });

  it('texto da transcricao no retrato nao apaga os segmentos locais', () => {
    const existing = recording({
      transcript: 'texto antigo',
      transcriptSegments: [{ text: 'texto antigo', start_ms: 0, end_ms: 1000 }],
      transcriptStatus: 'ready',
      hasTranscript: true,
    });
    const applied = recordingFromSnapshotNote(
      stateNote({
        updatedAt: '2026-11-22T00:00:00.000Z',
        transcript: 'texto revisado no web',
        transcriptSegments: [],
      }),
      existing,
      'hlc-3b',
    );

    expect(applied.transcript).toBe('texto revisado no web');
    expect(applied.transcriptSegments).toHaveLength(1);
    expect(applied.hasTranscript).toBe(true);
  });

  it('retrato com texto de transcricao sem marca vira transcricao pronta', () => {
    const applied = recordingFromSnapshotNote(
      stateNote({
        updatedAt: '2026-11-22T00:00:00.000Z',
        transcript: 'fala do audio',
        transcriptSegments: [{ text: 'fala do audio', start_ms: 0, end_ms: 900 }],
      }),
      null,
      'hlc-4',
    );

    expect(applied.hasTranscript).toBe(true);
    expect(applied.transcriptStatus).toBe('ready');
    expect(applied.transcript).toBe('fala do audio');
  });
});

function stateNote(overrides: Partial<VaultStateNote> = {}): VaultStateNote {
  return {
    id: 'n1',
    title: 'Conversa',
    recordedAt: '2026-11-21T14:20:00.000Z',
    updatedAt: '2026-11-21T14:20:00.000Z',
    notebookId: 'notas-ao-acaso',
    icon: '',
    author: '',
    text: 'corpo',
    chapterKind: '',
    chapterPosition: 0,
    chapterStatus: '',
    chapterGoalWords: 0,
    chapterSynopsis: '',
    chapterBeats: '',
    chapterNotes: '',
    ...overrides,
  };
}

function notebookState(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'nb1',
    name: 'Livro',
    color: '',
    is_default: false,
    kind: 'book',
    subtitle: '',
    author: '',
    synopsis: '',
    language: '',
    goal_words: 0,
    book_status: 'drafting',
    deadline: '',
    has_cover: false,
    cover_updated_at: null,
    created_at: '2026-11-20T00:00:00.000Z',
    updated_at: '2026-11-20T00:00:00.000Z',
    ...overrides,
  };
}

function state(extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 2,
    vaultId: 'abc123',
    createdAt: '2026-11-22T10:00:00.000Z',
    notes: [stateNote()],
    notebooks: [notebookState()],
    ...extra,
  });
}

describe('retrato do cofre (state.enc v2)', () => {
  it('o v1 tambem nao deixa texto vazio apagar o corpo', () => {
    const merged = mergeSnapshotNotes(
      [snapshotNote({ text: 'corpo', updatedAt: '2026-11-22T00:00:00.000Z' })],
      [snapshotNote({ text: '', updatedAt: '2026-11-23T00:00:00.000Z' })],
    );
    expect(merged[0].text).toBe('corpo');
  });

  it('preservar conteudo do v1 completa o local vazio sem mudar quem esta no retrato', () => {
    const preservadas = preserveSnapshotContent(
      [snapshotNote({ id: 'n1', text: '' })],
      [snapshotNote({ id: 'n1', text: 'corpo do drive' }), snapshotNote({ id: 'n2' })],
    );
    expect(preservadas.map((note) => note.id)).toEqual(['n1']);
    expect(preservadas[0].text).toBe('corpo do drive');
  });

  it('le notas, cadernos, analises e ajustes do web', () => {
    const parsed = parseVaultState(
      state({
        analyses: [{ entry_id: 'n1', analysis: { reading: 'ok' } }],
        settings: { owner_name: 'Ana' },
      }),
    );
    expect(parsed.version).toBe(2);
    expect(parsed.notes[0]).toMatchObject({ id: 'n1', text: 'corpo', chapterKind: '' });
    expect(parsed.notebooks[0]).toMatchObject({ id: 'nb1', kind: 'book' });
    expect(parsed.analyses).toEqual([{ entry_id: 'n1', analysis: { reading: 'ok' } }]);
    expect(parsed.settings).toEqual({ owner_name: 'Ana' });
  });

  it('aceita cofre v2 antigo sem cadernos', () => {
    const parsed = parseVaultState(
      JSON.stringify({
        version: 2,
        vaultId: 'abc123',
        createdAt: '2026-11-22T10:00:00.000Z',
        notes: [],
      }),
    );
    expect(parsed.notebooks).toEqual([]);
  });

  it('recusa versao desconhecida, nota repetida e caderno sem nome', () => {
    expect(() => parseVaultState(JSON.stringify({ version: 3, notes: [] }))).toThrow();
    expect(() => parseVaultState(state({ notes: [stateNote(), stateNote()] }))).toThrow();
    expect(() =>
      parseVaultState(state({ notebooks: [notebookState({ name: '' })] })),
    ).toThrow();
    expect(() => parseVaultState('{')).toThrow();
  });

  it('le a transcricao e o capitulo que o web grava', () => {
    const parsed = parseVaultState(
      state({
        notes: [
          stateNote({
            transcript: 'fala',
            transcriptStatus: 'ready',
            hasTranscript: true,
            transcriptSegments: [{ start_ms: 0, end_ms: 10, text: 'oi' }],
            chapterKind: 'chapter',
            chapterPosition: 2048,
            chapterGoalWords: 900,
            parentId: 'origem',
          }),
        ],
      }),
    );
    expect(parsed.notes[0]).toMatchObject({
      transcript: 'fala',
      transcriptStatus: 'ready',
      hasTranscript: true,
      chapterKind: 'chapter',
      chapterPosition: 2048,
      chapterGoalWords: 900,
      parentId: 'origem',
    });
  });

  it('une notas por id e deixa vencer o updatedAt mais novo', () => {
    const merged = mergeStateNotes(
      [stateNote({ text: 'local', updatedAt: '2026-11-22T00:00:00.000Z' }), stateNote({ id: 'n2' })],
      [
        stateNote({ text: 'remoto', updatedAt: '2026-11-23T00:00:00.000Z' }),
        stateNote({ id: 'n3' }),
      ],
    );
    expect(merged.map((note) => note.id)).toEqual(['n1', 'n2', 'n3']);
    expect(merged.find((note) => note.id === 'n1')?.text).toBe('remoto');
  });

  it('empate fica com o local e nao duplica', () => {
    const merged = mergeStateNotes([stateNote({ text: 'local' })], [stateNote({ text: 'remoto' })]);
    expect(merged).toHaveLength(1);
    expect(merged[0].text).toBe('local');
  });

  it('uniao nao perde a transcricao quando o lado mais novo nao a tem', () => {
    const merged = mergeStateNotes(
      [
        stateNote({
          text: 'local',
          updatedAt: '2026-11-22T00:00:00.000Z',
          transcript: 'fala do aparelho',
          transcriptSegments: [{ text: 'fala do aparelho', start_ms: 0, end_ms: 1000 }],
          transcriptStatus: 'ready',
          hasTranscript: true,
        }),
      ],
      [
        stateNote({
          text: 'remoto',
          updatedAt: '2026-11-23T00:00:00.000Z',
          transcript: '',
          transcriptSegments: [],
          hasTranscript: false,
        }),
      ],
    );

    expect(merged).toHaveLength(1);
    expect(merged[0].text).toBe('remoto');
    expect(merged[0].transcript).toBe('fala do aparelho');
    expect(merged[0].hasTranscript).toBe(true);
    expect(merged[0].transcriptStatus).toBe('ready');
  });

  it('texto vazio mais novo nao apaga o corpo do outro lado', () => {
    // Um cliente que abriu a nota antes de o corpo chegar salva vazio com
    // updatedAt novo; o marcador do audio e o unico registro da gravacao.
    const merged = mergeStateNotes(
      [stateNote({ text: '!audio[attachment:a1]{d=12}', updatedAt: '2026-11-22T00:00:00.000Z' })],
      [stateNote({ text: '', updatedAt: '2026-11-23T00:00:00.000Z' })],
    );
    expect(merged[0].text).toBe('!audio[attachment:a1]{d=12}');
  });

  it('edicao de prosa nao perde o audio que so o outro lado tem', () => {
    const merged = mergeStateNotes(
      [
        stateNote({
          text: '!audio[attachment:a1]{d=12}\nprosa antiga',
          updatedAt: '2026-11-22T00:00:00.000Z',
        }),
      ],
      [stateNote({ text: 'prosa nova', updatedAt: '2026-11-23T00:00:00.000Z' })],
    );
    expect(merged[0].text).toBe('prosa nova\n\n!audio[attachment:a1]{d=12}\n');
  });

  it('imagem do outro lado tambem volta quando o texto novo nao a tem', () => {
    const merged = mergeStateNotes(
      [stateNote({ text: '![foto](attachment:img1){w=50}', updatedAt: '2026-11-22T00:00:00.000Z' })],
      [stateNote({ text: 'texto', updatedAt: '2026-11-23T00:00:00.000Z' })],
    );
    expect(merged[0].text).toBe('texto\n\n![foto](attachment:img1){w=50}\n');
  });

  it('o mesmo audio nos dois lados entra uma vez so', () => {
    const merged = mergeStateNotes(
      [stateNote({ text: '!audio[attachment:a1]', updatedAt: '2026-11-22T00:00:00.000Z' })],
      [
        stateNote({
          text: '!audio[attachment:a1]{d=12}\ntexto',
          updatedAt: '2026-11-23T00:00:00.000Z',
        }),
      ],
    );
    expect((merged[0].text ?? '').match(/!audio\[/g)).toHaveLength(1);
  });

  it('preservar conteudo nao acrescenta nota que so existe no retrato', () => {
    // Re-selar o cofre a partir do banco local nao pode ressuscitar nota
    // apagada aqui nem inventar nota que este navegador nunca viu.
    const preservadas = preserveStateContent(
      [stateNote({ id: 'n1', text: '' })],
      [stateNote({ id: 'n1', text: '!audio[attachment:a1]' }), stateNote({ id: 'n2' })],
    );
    expect(preservadas.map((note) => note.id)).toEqual(['n1']);
    expect(preservadas[0].text).toBe('!audio[attachment:a1]');
  });

  it('preservar conteudo nao perde a midia que o local nao tem', () => {
    const preservadas = preserveStateContent(
      [stateNote({ text: 'prosa' })],
      [stateNote({ text: '!audio[attachment:a1]' })],
    );
    expect(preservadas[0].text).toBe('prosa\n\n!audio[attachment:a1]\n');
  });

  it('preservar conteudo mantem a prosa local quando as duas existem', () => {
    const preservadas = preserveStateContent(
      [stateNote({ text: 'local' })],
      [stateNote({ text: 'remoto' })],
    );
    expect(preservadas[0].text).toBe('local');
  });

  it('une cadernos por id com o updated_at mais novo', () => {
    const merged = mergeStateNotebooks(
      [
        notebookState({ name: 'local novo', updated_at: '2026-11-25T00:00:00.000Z' }),
        notebookState({ id: 'nb2', name: 'so local' }),
      ],
      [
        notebookState({ name: 'remoto velho', updated_at: '2026-11-24T00:00:00.000Z' }),
        notebookState({ id: 'nb3', name: 'so remoto' }),
      ],
    );
    expect(merged.map((notebook) => notebook.id)).toEqual(['nb1', 'nb2', 'nb3']);
    expect(merged[0].name).toBe('local novo');
  });

  it('monta as notas v2 com transcricao, capitulo e campos vazios do web', () => {
    const notes = stateNotesFromRecordings([
      recording({
        transcript: 'fala',
        transcriptStatus: 'ready',
        transcriptSegments: [{ start_ms: 0, end_ms: 10, text: 'oi' }],
        hasTranscript: true,
        chapterKind: 'chapter',
        chapterPosition: 1024,
        icon: '✦',
        author: 'self',
        tags: ['ideia'],
      }),
    ]);
    expect(notes[0]).toMatchObject({
      id: 'n1',
      icon: '✦',
      author: 'self',
      tags: ['ideia'],
      transcript: 'fala',
      transcriptSegments: [{ start_ms: 0, end_ms: 10, text: 'oi' }],
      chapterKind: 'chapter',
      chapterPosition: 1024,
      chapterSynopsis: '',
      chapterBeats: '',
      chapterNotes: '',
      chapterGoalWords: 0,
    });
    expect(notes[0].notebookId).toBe('notas-ao-acaso');
  });

  it('leva para o Drive a nota que ja foi para um servidor proprio', () => {
    // Cenario do dono: usou um dyarium proprio, as notas ja tem entry_id, e
    // depois conecta a conta Google. O retrato nao filtra por servidor: toda
    // nota local viva entra na uniao que sobe para o Drive.
    const notes = stateNotesFromRecordings([
      recording({ id: 'n1', entryId: 'entry-server-1', status: 'completed' }),
      recording({ id: 'n2', entryId: 'entry-server-2', status: 'completed' }),
    ]);
    expect(notes.map((note) => note.id)).toEqual(['n1', 'n2']);
  });

  it('nao leva nota apagada para o retrato v2', () => {
    expect(
      stateNotesFromRecordings([recording({ deletedAt: '2026-11-22T00:00:00.000Z' })]),
    ).toHaveLength(0);
  });

  it('projeta a nota v2 para o v1 sem os campos que o app antigo nao entende', () => {
    const v1 = notesSnapshotNoteFromState(stateNote({ transcript: 'fala', chapterKind: 'chapter' }));
    expect(v1).toMatchObject({ id: 'n1', text: 'corpo' });
    expect((v1 as unknown as Record<string, unknown>).transcript).toBeUndefined();
    expect((v1 as unknown as Record<string, unknown>).chapterKind).toBeUndefined();
  });

  it('converte cadernos locais no formato do web e de volta', () => {
    const local: Notebook = {
      id: 'nb1',
      name: 'Livro',
      color: '#fff',
      isDefault: false,
      kind: 'book',
      createdAt: '2026-11-20T00:00:00.000Z',
      updatedAt: '2026-11-21T00:00:00.000Z',
      subtitle: 'sub',
      goalWords: 5000,
      bookStatus: 'revising',
      pageSize: 'a5',
      hasCover: true,
      coverUpdatedAt: 'v2',
      deadline: '2026-12-01',
    };
    const [state] = notebooksToState([local], new Map([['nb1', { notes: 4, chapters: 2 }]]));
    expect(state).toMatchObject({
      id: 'nb1',
      name: 'Livro',
      kind: 'book',
      is_default: false,
      subtitle: 'sub',
      goal_words: 5000,
      book_status: 'revising',
      page_size: 'a5',
      has_cover: true,
      cover_updated_at: 'v2',
      deadline: '2026-12-01',
      entry_count: 4,
      chapter_count: 2,
    });
    expect(notebookFromState(state)).toMatchObject({
      id: 'nb1',
      name: 'Livro',
      kind: 'book',
      isDefault: false,
      subtitle: 'sub',
      goalWords: 5000,
      bookStatus: 'revising',
      pageSize: 'a5',
      hasCover: true,
      coverUpdatedAt: 'v2',
      deadline: '2026-12-01',
    });
  });

  it('aplica transcricao e capitulo do retrato v2 na nota local', () => {
    const applied = recordingFromSnapshotNote(
      stateNote({
        transcript: 'fala',
        transcriptStatus: 'ready',
        hasTranscript: true,
        transcriptSegments: [{ start_ms: 0, end_ms: 10, text: 'oi' }],
        chapterKind: 'chapter',
        chapterPosition: 2048,
        chapterSynopsis: 'resumo',
        parentId: 'origem',
        updatedAt: '2026-11-24T00:00:00.000Z',
      }),
      null,
      'hlc-1',
    );
    expect(applied).toMatchObject({
      transcript: 'fala',
      transcriptStatus: 'ready',
      hasTranscript: true,
      transcriptSegments: [{ start_ms: 0, end_ms: 10, text: 'oi' }],
      chapterKind: 'chapter',
      chapterPosition: 2048,
      chapterSynopsis: 'resumo',
      captureSourceId: 'origem',
      updatedAt: '2026-11-24T00:00:00.000Z',
      updatedHlc: 'hlc-1',
    });
  });
});
