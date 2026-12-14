/**
 * Voltar do Android dentro do app.
 *
 * No APK o gesto/botao de voltar pergunta ao web antes de fechar a atividade: o
 * shell chama `window.__dyariumBack()`, e `true` significa que algo foi fechado
 * aqui (folha, menu, nota) e o app deve continuar aberto. Sem isso, qualquer
 * toque em voltar encerrava o app com uma nota aberta.
 */

/** Overlays que fecham com Esc: menus, folhas, dialogos e popovers. */
const OVERLAY_SELECTOR = [
  '[role="menu"]',
  '[role="dialog"]',
  ".dy-sheet",
  ".dy-sheet-backdrop",
  ".transcript-menu",
  ".menu",
].join(", ");

interface BackHost {
  __dyariumBack?: () => boolean;
}

/**
 * Instala o gancho que o shell chama. Devolve a funcao de limpeza, para o
 * handler sair quando a tela desmonta.
 */
export function installBackHandler(handler: () => boolean): () => void {
  const host = window as unknown as BackHost;
  host.__dyariumBack = handler;
  return () => {
    if (host.__dyariumBack === handler) delete host.__dyariumBack;
  };
}

/** `true` quando havia um overlay aberto e o Esc o fechou. */
export function closeTopOverlay(): boolean {
  if (typeof document === "undefined") return false;
  const open = [...document.querySelectorAll<HTMLElement>(OVERLAY_SELECTOR)].filter(
    (element) => element.getClientRects().length > 0,
  );
  if (open.length === 0) return false;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  return true;
}
