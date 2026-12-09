import { applyCues, cueEmotions, cueThemes } from '../analysisCues';
import type { ChunkExtraction } from '../analysisChunk';

function extraction(partial: Partial<ChunkExtraction> = {}): ChunkExtraction {
  return {
    tone: 0,
    emotions: [],
    themes: [],
    people: [],
    places: [],
    events: [],
    decisions: [],
    tasks: [],
    ideas: [],
    epiphanies: [],
    moments: [],
    ...partial,
  };
}

describe('evidencia lexical', () => {
  it('acha luto e tristeza no enterro e no choro', () => {
    const block = 'Ela foi ao enterro da Ana e chorou muito.';
    expect(cueEmotions(block)).toEqual(expect.arrayContaining(['luto', 'tristeza']));
  });

  it('nao acha tema onde so existe palavra parecida', () => {
    expect(cueThemes('Eu adoro aquele lugar.')).not.toContain('saude');
    expect(cueThemes('Vou viajar em julho.')).toContain('viagem');
  });

  it('descarta emocao e tema que o bloco nao sustenta', () => {
    const block = 'Ela foi ao enterro da Ana e chorou muito.';
    const result = applyCues(
      extraction({ emotions: ['alegria', 'amor'], themes: ['trabalho', 'familia'] }),
      block,
    );
    expect(result.emotions).toHaveLength(2);
    expect(result.emotions).toEqual(expect.arrayContaining(['luto', 'tristeza']));
    expect(result.themes).toEqual([]);
  });

  it('mantem a emocao do modelo quando ha cue e acrescenta a que faltou', () => {
    const block = 'Fiquei com muito medo e depois senti um alivio.';
    const result = applyCues(extraction({ emotions: ['medo'] }), block);
    expect(result.emotions).toEqual(['medo', 'alivio']);
  });

  it('completa decisao, tarefa, ideia e epifania com a oracao literal', () => {
    const decision = applyCues(extraction(), 'Decidi que vou viajar em julho.');
    expect(decision.decisions).toEqual(['Decidi que vou viajar em julho.']);
    expect(decision.themes).toContain('viagem');

    const task = applyCues(extraction(), 'Preciso comprar a passagem amanha.');
    expect(task.tasks).toEqual(['Preciso comprar a passagem amanha.']);

    const idea = applyCues(extraction(), 'Pensei em voltar para casa.');
    expect(idea.ideas).toEqual(['Pensei em voltar para casa.']);

    const epiphany = applyCues(extraction(), 'Percebi que estava errado.');
    expect(epiphany.epiphanies).toEqual(['Percebi que estava errado.']);
  });

  it('usa a propria frase como momento quando o modelo nao trouxe um valido', () => {
    const result = applyCues(extraction(), 'Ela foi ao enterro da Ana.');
    expect(result.moments).toEqual(['Ela foi ao enterro da Ana.']);
  });

  it('nos modelos maiores a escolha do modelo fica e o cue acrescenta', () => {
    const result = applyCues(
      extraction({ emotions: ['alegria'], themes: ['trabalho'] }),
      'Ela foi ao enterro da Ana.',
      { filterModel: false },
    );
    expect(result.emotions).toContain('alegria');
    expect(result.themes).toContain('trabalho');
    expect(result.emotions).toContain('luto');
  });

  it('nao duplica o item que o modelo ja trouxe ancorado', () => {
    const result = applyCues(
      extraction({ decisions: ['vou viajar em julho'] }),
      'Decidi que vou viajar em julho.',
    );
    expect(result.decisions).toEqual(['vou viajar em julho']);
  });
});
