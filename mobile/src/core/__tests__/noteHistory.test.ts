import { buildNoteHistory } from '../noteHistory';

const rev = (created_at: string, content_markdown: string) => ({
  created_at,
  content_markdown,
});

describe('buildNoteHistory', () => {
  it('lista uma edicao por revisao, da mais nova para a mais antiga', () => {
    const history = buildNoteHistory(
      [
        rev('2026-12-10T14:26:00Z', 'comprar cafe'),
        rev('2026-12-10T14:19:00Z', 'comprar'),
      ],
      'comprar cafe em grao',
      '2026-12-10T15:04:00Z',
    );

    expect(history.map((edit) => edit.at)).toEqual([
      '2026-12-10T15:04:00Z',
      '2026-12-10T14:26:00Z',
      '2026-12-10T14:19:00Z',
    ]);
    expect(history[0].added).toEqual(['em', 'grao']);
    expect(history[1].added).toEqual(['cafe']);
    expect(history[2].added).toEqual(['comprar']);
    expect(history[2].created).toBe(true);
  });

  it('mostra o que saiu quando o texto encolhe', () => {
    const history = buildNoteHistory(
      [rev('2026-12-10T14:19:00Z', 'comprar cafe e filtro')],
      'comprar cafe',
      '2026-12-10T15:00:00Z',
    );

    expect(history[0].added).toEqual([]);
    expect(history[0].removed).toEqual(['e', 'filtro']);
  });

  it('nao repete palavra e ignora pontuacao', () => {
    const history = buildNoteHistory(
      [rev('2026-12-10T14:19:00Z', 'cafe.')],
      'cafe, cafe!',
      '2026-12-10T15:00:00Z',
    );

    expect(history[0].added).toEqual([]);
    expect(history[0].removed).toEqual([]);
  });

  it('descarta revisao em JSON do editor antigo', () => {
    const history = buildNoteHistory(
      [
        rev('2026-12-10T14:19:00Z', '[{"type":"paragraph","content":[]}]'),
      ],
      'texto novo',
      '2026-12-10T15:00:00Z',
    );

    expect(history).toEqual([]);
  });

  it('sem revisao nao inventa historico', () => {
    expect(buildNoteHistory([], 'qualquer', '2026-12-10T15:00:00Z')).toEqual([]);
  });

  it('limita o diff a 24 palavras por lado', () => {
    const old = Array.from({ length: 40 }, (_, i) => `antes${i}`).join(' ');
    const next = Array.from({ length: 40 }, (_, i) => `depois${i}`).join(' ');
    const history = buildNoteHistory(
      [rev('2026-12-10T14:19:00Z', old)],
      next,
      '2026-12-10T15:00:00Z',
    );

    expect(history[0].added).toHaveLength(24);
    expect(history[0].removed).toHaveLength(24);
  });
});
