/**
 * Evidencia lexical para emocoes, temas e itens de texto.
 *
 * O modelo pequeno devolve `alegria`/`amor`/`familia` em qualquer frase; como
 * essas listas sao fechadas, o `groundChunk` nao as filtrava. Aqui a regra e de
 * codigo: a emocao/tema so entra se houver uma palavra-cue no bloco, e o que o
 * bloco sustenta entra mesmo quando o modelo esquece. Decisao/tarefa/ideia/
 * epifania so completam a lista quando o modelo nao trouxe nada utilizavel.
 */

import { foldText } from './analysisPrompt';
import type { AnalysisEmotion, AnalysisTheme, ChunkExtraction } from './analysisChunk';

const EMOTION_CUES: Record<AnalysisEmotion, readonly string[]> = {
  alegria: ['feliz', 'alegr', 'content', 'animad', 'empolg', 'sorri', 'sorriso'],
  amor: ['amor', 'apaixon', 'carinho', 'querid', 'abrac', 'beijo', 'beij'],
  gratidao: ['grat', 'agradec', 'obrigad'],
  saudade: ['saudade', 'saudoso', 'saudosa'],
  esperanca: ['esperanc', 'otimis', 'torc'],
  orgulho: ['orgulh'],
  alivio: ['alivi', 'ufa', 'desabaf'],
  entusiasmo: ['animad', 'empolg', 'entusiasm', 'excita'],
  calma: ['calm', 'tranquil', 'paz', 'relax'],
  tristeza: ['trist', 'chor', 'melancol', 'deprim', 'desanim', 'lagrim'],
  luto: ['luto', 'morte', 'morreu', 'funeral', 'enterro', 'velorio', 'perdi'],
  solidao: ['solidao', 'sozinh', 'isolad'],
  medo: ['medo', 'assust', 'pavor', 'terror', 'ameac'],
  ansiedade: ['ansios', 'nervos', 'preocup', 'estress', 'aflit', 'angust'],
  raiva: ['raiva', 'irritad', 'furi', 'odio', 'brav'],
  frustracao: ['frustr', 'decepcion', 'desapont'],
  culpa: ['culpa', 'culpad'],
  vergonha: ['vergonh', 'envergonh', 'constrangid'],
  cansaco: ['cansad', 'exaust', 'fadiga', 'esgotad'],
  nojo: ['nojo', 'nojent', 'repuls', 'asco', 'enjoo'],
};

const THEME_CUES: Record<AnalysisTheme, readonly string[]> = {
  familia: [
    'famil', 'mae', 'mamae', 'filh', 'irma', 'irmao', 'avo', 'vovo',
    'tio', 'tia', 'primo', 'prima', 'marido', 'esposa', 'parente', 'papai',
  ],
  trabalho: [
    'trabalh', 'emprego', 'chefe', 'empresa', 'reuniao', 'escritorio', 'projeto',
    'carreira', 'colega', 'servico', 'expediente',
  ],
  saude: [
    'saude', 'medic', 'hospital', 'doenca', 'dor', 'remedio', 'exame', 'consulta',
    'cirurgia', 'terapia', 'clinica', 'enferm',
  ],
  relacionamentos: ['namor', 'casament', 'relacionament', 'termino', 'separacao', 'noiv'],
  dinheiro: [
    'dinheiro', 'financ', 'conta', 'divida', 'salario', 'paguei', 'pagar', 'comprei',
    'comprar', 'aluguel', 'caro', 'barato', 'orcamento',
  ],
  fe: ['deus', 'igreja', 'reza', 'oracao', 'missa', 'culto', 'espirit', 'fe'],
  viagem: [
    'viagem', 'viaj', 'passagem', 'hotel', 'praia', 'aeroporto', 'aviao', 'turismo',
    'ferias', 'cidade', 'pais', 'estrada',
  ],
  estudos: ['estud', 'escola', 'faculdade', 'curso', 'prova', 'aula', 'professor', 'livro', 'leitura'],
  lazer: ['lazer', 'filme', 'jogo', 'festa', 'musica', 'hobby', 'esporte', 'descans', 'passeio'],
  casa: ['casa', 'apartament', 'sala', 'cozinha', 'quarto', 'mudanca', 'morar', 'lar'],
  amigos: ['amig', 'amizade', 'encontro', 'galera', 'colegas'],
};

/** Cue casando no inicio de palavra (nao casa "dor" dentro de "adorar"). */
function hasCue(block: string, cue: string): boolean {
  const folded = foldText(block);
  const needle = foldText(cue);
  if (needle === '') return false;
  return new RegExp(`(^|[^a-z0-9])${needle}`).test(folded);
}

function cueFor<T extends string>(block: string, map: Record<T, readonly string[]>): T[] {
  return (Object.keys(map) as T[]).filter((key) => map[key].some((cue) => hasCue(block, cue)));
}

/** Emocoes que o texto sustenta por palavra-cue. */
export function cueEmotions(block: string): AnalysisEmotion[] {
  return cueFor(block, EMOTION_CUES);
}

/** Temas que o texto sustenta por palavra-cue. */
export function cueThemes(block: string): AnalysisTheme[] {
  return cueFor(block, THEME_CUES);
}

const ITEM_CUES = {
  decisions: ['decidi', 'decidimos', 'resolvi', 'escolhi', 'aceitei', 'desisti', 'cancelei'],
  tasks: ['preciso', 'precisamos', 'tenho que', 'temos que', 'devo', 'devemos', 'falta'],
  ideas: ['pensei em', 'pensamos em', 'talvez', 'que tal', 'tive a ideia'],
  epiphanies: ['percebi que', 'percebemos que', 'entendi que', 'descobri que', 'caiu a ficha', 'aprendi que'],
} as const;

/** Oracao literal do bloco a partir do cue, ate 120 caracteres. */
function clauseFrom(block: string, cue: string): string | null {
  const lower = block.toLowerCase();
  const at = lower.indexOf(cue);
  if (at < 0) return null;
  const value = block.slice(at).replace(/\s+/g, ' ').trim();
  if (value.length < 4) return null;
  return value.length > 120 ? value.slice(0, 120).trimEnd() : value;
}

function cueItemList(block: string, cues: readonly string[]): string[] {
  const out: string[] = [];
  for (const cue of cues) {
    const clause = clauseFrom(block, cue);
    if (clause && !out.some((item) => foldText(item) === foldText(clause))) out.push(clause);
  }
  return out;
}

/**
 * Aplica a evidencia lexical ao bloco. No modelo leve (`filterModel`), emocao e
 * tema sem cue saem; nos maiores a escolha do modelo fica e o cue so acrescenta.
 * Decisao/tarefa/ideia/epifania so sao completadas quando a lista do modelo
 * ficou vazia, para nao duplicar o que ja veio ancorado.
 */
export function applyCues(
  extraction: ChunkExtraction,
  block: string,
  options: { filterModel?: boolean } = {},
): ChunkExtraction {
  const filterModel = options.filterModel !== false;
  const emotions = [
    ...new Set([
      ...(filterModel
        ? extraction.emotions.filter((emotion) =>
            EMOTION_CUES[emotion].some((cue) => hasCue(block, cue)),
          )
        : extraction.emotions),
      ...cueEmotions(block),
    ]),
  ].slice(0, 2);
  const themes = [
    ...new Set([
      ...(filterModel
        ? extraction.themes.filter((theme) => THEME_CUES[theme].some((cue) => hasCue(block, cue)))
        : extraction.themes),
      ...cueThemes(block),
    ]),
  ].slice(0, 2);
  return {
    ...extraction,
    emotions,
    themes,
    decisions: extraction.decisions.length > 0 ? extraction.decisions : cueItemList(block, ITEM_CUES.decisions).slice(0, 2),
    tasks: extraction.tasks.length > 0 ? extraction.tasks : cueItemList(block, ITEM_CUES.tasks).slice(0, 2),
    ideas: extraction.ideas.length > 0 ? extraction.ideas : cueItemList(block, ITEM_CUES.ideas).slice(0, 2),
    epiphanies:
      extraction.epiphanies.length > 0
        ? extraction.epiphanies
        : cueItemList(block, ITEM_CUES.epiphanies).slice(0, 2),
    // Sem momento do modelo, a propria frase com cue e o momento literal: o
    // 230M devolvia lixo ("entrega", "copo") e o codigo tinha o que mostrar.
    moments:
      extraction.moments.length > 0
        ? extraction.moments
        : emotions.length > 0 || themes.length > 0 || extraction.decisions.length > 0
          ? [block.length > 140 ? block.slice(0, 140).trimEnd() : block]
          : [],
  };
}
