import { flushSync } from "react-dom";

/**
 * Navegacao no ritmo do app: a tela nova entra da direita e a antiga sai para a
 * esquerda; ao voltar, o inverso.
 *
 * A animacao roda no proprio painel (uma transformacao CSS), nao na View
 * Transitions. A API do navegador tira uma fotografia da tela inteira antes de
 * animar: com uma lista longa isso custava centenas de milissegundos e a
 * animacao so comecava depois — o app parecia travado antes de reagir. Uma
 * transformacao no painel comeca no mesmo quadro e roda no compositor.
 *
 * `update` precisa ser a troca de estado que muda a tela.
 */
export type NavDirection = "forward" | "back";

/** Duracao da entrada; combina com `--dy-motion-page` em `App.css`. */
const NAV_MS = 280;

let lastKey: string | null = null;
let clearTimer: number | null = null;

/** Só para teste: esquece o destino anterior. */
export function resetNavigationTiming(): void {
  lastKey = null;
  if (clearTimer !== null) {
    window.clearTimeout(clearTimer);
    clearTimer = null;
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Mesmo limite do layout de telefone em `mobile.css`. */
const COMPACT_QUERY = "(max-width: 900px)";

/**
 * O deslize de tela e gesto de telefone. No desktop a troca e um fade curto:
 * empurrar a pagina inteira de lado numa janela larga parece defeito.
 */
function isCompact(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(COMPACT_QUERY).matches
  );
}

function clearDirection(): void {
  if (typeof document !== "undefined") {
    delete document.documentElement.dataset.dyNav;
  }
}

interface ViewTransitionLike {
  finished: Promise<void>;
}

function startViewTransition(
  direction: NavDirection,
  update: () => void,
): ViewTransitionLike | null {
  if (typeof document === "undefined") return null;
  const host = document as Document & {
    startViewTransition?: (cb: () => void) => ViewTransitionLike;
  };
  if (typeof host.startViewTransition !== "function") return null;

  const root = document.documentElement;
  root.dataset.dyNav = direction;
  try {
    const transition = host.startViewTransition(() => {
      flushSync(update);
    });
    void transition.finished
      .catch(() => undefined)
      .finally(() => {
        if (root.dataset.dyNav === direction) clearDirection();
      });
    return transition;
  } catch {
    clearDirection();
    return null;
  }
}

export function navigate(direction: NavDirection, update: () => void, key?: string): void {
  if (key !== undefined && key === lastKey) {
    // Mesma tela: o clique repetido nao reanima nada.
    update();
    return;
  }
  if (key !== undefined) lastKey = key;

  const pane =
    typeof document === "undefined"
      ? null
      : document.querySelector<HTMLElement>("[data-nav-pane]");

  if (typeof document === "undefined" || !pane || prefersReducedMotion()) {
    update();
    return;
  }

  // View Transitions quando existe (WebView/Chromium moderno) e a tela e de
  // telefone: captura a tela antiga e a nova e desliza uma sobre a outra, como
  // no WhatsApp. O fallback abaixo anima so o painel novo, sem bloquear.
  if (isCompact() && startViewTransition(direction, update)) {
    return;
  }

  // A troca de estado desenha antes da animacao comecar, para o primeiro quadro
  // ja mostrar a tela nova entrando.
  flushSync(update);

  // Limpa e reaplica para a animacao reiniciar a cada navegacao (o navegador
  // nao reinicia uma animacao cujo nome nao mudou).
  delete pane.dataset.navIn;
  void pane.offsetWidth;
  pane.dataset.navIn = isCompact() ? direction : "fade";

  if (clearTimer !== null) window.clearTimeout(clearTimer);
  clearTimer = window.setTimeout(() => {
    delete pane.dataset.navIn;
    clearTimer = null;
  }, NAV_MS + 60);
}
