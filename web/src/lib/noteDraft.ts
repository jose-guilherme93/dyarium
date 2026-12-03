/**
 * Rascunho sincrono da nota, por campo.
 *
 * O autosave da nota vive no banco (assincrono, com debounce). Se a aba fechar
 * no meio do debounce, o `pagehide` ate tenta gravar, mas o navegador pode
 * encerrar a pagina antes. Guardar o texto em `localStorage` e sincrono: a
 * tecla ja esta no disco antes de qualquer `await`. O rascunho some quando a
 * gravacao no banco confirma, e o proximo abrir da nota o aplica de volta.
 *
 * Nao e um segundo banco: guarda so o pendente, um campo por nota. O conteudo
 * ja esta no banco local, entao nao ha exposicao nova.
 */

const BODY = "dyarium.noteDraft.body.";
const TITLE = "dyarium.noteDraft.title.";
/** Acima disso o `setItem` por tecla pesa; o autosave normal cobre o resto. */
const MAX_DRAFT = 1_500_000;

function gravar(chave: string, valor: string): void {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    // Sem espaco ou storage bloqueado: o autosave do banco continua.
  }
}

function ler(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}

function apagar(chave: string): void {
  try {
    localStorage.removeItem(chave);
  } catch {
    // idem
  }
}

/** Guarda o corpo pendente. Texto acima do teto fica so com o autosave. */
export function saveBodyDraft(entryId: string, text: string): void {
  if (!entryId || text.length > MAX_DRAFT) return;
  gravar(BODY + entryId, text);
}

export function readBodyDraft(entryId: string): string | null {
  return entryId ? ler(BODY + entryId) : null;
}

export function clearBodyDraft(entryId: string): void {
  if (entryId) apagar(BODY + entryId);
}

export function saveTitleDraft(entryId: string, title: string): void {
  if (!entryId) return;
  gravar(TITLE + entryId, title);
}

export function readTitleDraft(entryId: string): string | null {
  return entryId ? ler(TITLE + entryId) : null;
}

export function clearTitleDraft(entryId: string): void {
  if (entryId) apagar(TITLE + entryId);
}
