/**
 * Historico de uma nota: uma linha por edicao, com o que entrou e o que saiu.
 *
 * As revisoes do servidor guardam o corpo **anterior** a cada gravacao, da mais
 * nova para a mais antiga. Para ler o historico de tras para frente, juntamos a
 * revisao mais antiga com o corpo atual e comparamos cada estado com o que veio
 * antes: a diferenca e curta o bastante para caber numa linha.
 */
import { markdownToPlain } from './richText';

export interface NoteRevisionInput {
  content_markdown: string;
  created_at: string;
}

export interface NoteEdit {
  /** Quando a edicao aconteceu (ISO). */
  at: string;
  /** Palavras que entraram, sem repeticao. */
  added: string[];
  /** Palavras que sairam, sem repeticao. */
  removed: string[];
  /** O estado mais antigo conhecido: a nota nasceu aqui. */
  created: boolean;
}

/** Teto do diff: o suficiente para reconhecer a edicao numa linha. */
export const NOTE_EDIT_WORDS = 24;

export function buildNoteHistory(
  revisions: NoteRevisionInput[],
  currentMarkdown: string,
  now: string,
): NoteEdit[] {
  // Da mais antiga para a mais recente, terminando no corpo atual.
  const states: { at: string; markdown: string }[] = [];
  for (let i = revisions.length - 1; i >= 0; i -= 1) {
    const revision = revisions[i];
    if (isLegacyEditorJson(revision.content_markdown)) continue;
    states.push({ at: revision.created_at, markdown: revision.content_markdown });
  }
  states.push({ at: now, markdown: currentMarkdown });

  // Sem revisao nao ha historico: o corpo atual nao e uma edicao.
  if (states.length === 1) return [];

  const edits: NoteEdit[] = [];
  let previous = '';
  for (let i = 0; i < states.length; i += 1) {
    const diff = wordDiff(previous, states[i].markdown);
    if (i > 0 || diff.added.length > 0 || diff.removed.length > 0) {
      edits.push({
        at: states[i].at,
        added: diff.added,
        removed: diff.removed,
        created: i === 0,
      });
    }
    previous = states[i].markdown;
  }
  return edits.reverse();
}

/** Diff simples de palavras: multiconjunto, sem pontuacao, sem repeticao. */
export function wordDiff(oldText: string, newText: string): { added: string[]; removed: string[] } {
  const oldWords = words(oldText);
  const newWords = words(newText);
  const oldSet = new Set(oldWords);
  const newSet = new Set(newWords);

  const remaining = new Map<string, number>();
  for (const word of oldWords) remaining.set(word, (remaining.get(word) ?? 0) + 1);

  const added: string[] = [];
  for (const word of newWords) {
    const count = remaining.get(word) ?? 0;
    if (count > 0) {
      remaining.set(word, count - 1);
      continue;
    }
    // Palavra que ja existia nao conta como adicao, mesmo repetida agora.
    if (!oldSet.has(word)) added.push(word);
  }

  const removed: string[] = [];
  for (const [word, count] of remaining) {
    if (count > 0 && !newSet.has(word)) removed.push(word);
  }

  return { added: unique(added), removed: unique(removed) };
}

function words(text: string): string[] {
  return markdownToPlain(text)
    .split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase())
    .filter((word) => word.length > 0);
}

function unique(words: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const word of words) {
    if (seen.has(word)) continue;
    seen.add(word);
    out.push(word);
    if (out.length === NOTE_EDIT_WORDS) break;
  }
  return out;
}

/**
 * Notas antigas guardavam o documento do BlockNote (JSON) na mesma coluna.
 * Comparar `type: paragraph` com markdown nao diz nada ao usuario.
 */
function isLegacyEditorJson(markdown: string): boolean {
  const trimmed = markdown.trim();
  if (!trimmed.startsWith('[')) return false;
  try {
    return Array.isArray(JSON.parse(trimmed));
  } catch {
    return false;
  }
}
