/**
 * Teclado virtual do aparelho.
 *
 * Regra do app: o teclado so aparece quando a pessoa toca num campo de texto.
 * Fechar folha, menu ou dialogo nao pode devolver o cursor a um campo usado
 * antes — isso abria o teclado sem gesto no input. Aqui fica apenas o
 * reconhecimento de campo de texto e a devolucao de foco ao proprio gatilho.
 */

/** Tipos de `input` que aceitam texto (e abrem teclado). */
const TEXT_INPUT_TYPES = new Set([
  "",
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
  "date",
  "datetime-local",
  "month",
  "time",
  "week",
]);

/** O elemento aceita digitacao? */
export function isTextField(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  if (element.isContentEditable) return true;
  if (element instanceof HTMLTextAreaElement) return true;
  if (element instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(element.type);
  return false;
}

/**
 * Mantida para compatibilidade de boot; nao guarda mais o ultimo campo, porque
 * devolver foco a ele ao fechar um menu abria o teclado sem gesto no input.
 */
export function trackTextFields(): () => void {
  return () => undefined;
}

/**
 * Devolve o foco ao gatilho que abriu a folha/dialogo. Se o gatilho for um
 * campo de texto (a pessoa estava digitando ali), ele continua focado; se for
 * um botao, o foco fica no botao, que nao abre teclado.
 */
export function restoreFocus(trigger: HTMLElement | null): void {
  if (trigger && trigger.isConnected) {
    trigger.focus({ preventScroll: true });
  }
}

/** Esquece estado de campo (compatibilidade; nada e lembrado). */
export function forgetTextField(): void {
  // intencionalmente vazio
}
