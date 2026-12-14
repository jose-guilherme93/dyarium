/**
 * Teclado virtual do aparelho.
 *
 * Abrir uma folha ou um menu tira o foco do campo em edicao, e no telefone o
 * teclado fecha junto. Quando a folha fecha, o foco voltava para o gatilho (um
 * botao), entao o teclado nao voltava: a pessoa tinha de tocar o texto de novo.
 * Aqui lembramos o ultimo campo em edicao e devolvemos o cursor a ele.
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

let lastField: HTMLElement | null = null;
let lastFieldAt = 0;

/** Janela em que o campo conta como "a pessoa estava digitando agora". */
const RECENT_MS = 30_000;

/**
 * Registra o ultimo campo em edicao. Uma vez no boot do app; devolve a funcao
 * de limpeza.
 */
export function trackTextFields(): () => void {
  const onFocusIn = (event: FocusEvent) => {
    const target = event.target;
    if (!isTextField(target as Element | null)) return;
    lastField = target as HTMLElement;
    lastFieldAt = Date.now();
  };
  document.addEventListener("focusin", onFocusIn);
  return () => document.removeEventListener("focusin", onFocusIn);
}

/**
 * Devolve o foco ao sair de uma folha ou dialogo: o gatilho quando ele e o que
 * faz sentido, ou o campo que estava em edicao — esse reabre o teclado.
 */
export function restoreFocus(trigger: HTMLElement | null): void {
  if (isTextField(trigger)) {
    trigger?.focus({ preventScroll: true });
    return;
  }
  // Janela curta: um menu aberto no meio da leitura nao pode pular o cursor
  // para um campo usado minutos antes.
  if (lastField && lastField.isConnected && Date.now() - lastFieldAt < RECENT_MS) {
    lastField.focus({ preventScroll: true });
    return;
  }
  trigger?.focus?.({ preventScroll: true });
}

/** Esquece o campo: usado depois de desmontar a nota, para nao focar o nada. */
export function forgetTextField(): void {
  lastField = null;
  lastFieldAt = 0;
}
