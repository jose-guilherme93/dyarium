import { flushSync } from "react-dom";

/**
 * Navegacao no ritmo do app: a tela nova entra da direita e a antiga sai para a
 * esquerda; ao voltar, o inverso. Usa a View Transitions API do Chromium (o
 * WebView do app tambem) e cai para a troca direta onde ela nao existe, como no
 * jsdom dos testes e em navegador antigo.
 *
 * `update` precisa ser a troca de estado que muda a tela; o React desenha
 * dentro do callback, antes de o navegador fotografar o novo estado.
 */
export type NavDirection = "forward" | "back";

interface StartableTransition {
  startViewTransition?: Document["startViewTransition"];
}

const NAV_ATTR = "nav";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function navigate(direction: NavDirection, update: () => void): void {
  if (typeof document === "undefined") {
    update();
    return;
  }
  const doc = document as Document & StartableTransition;
  if (typeof doc.startViewTransition !== "function" || prefersReducedMotion()) {
    update();
    return;
  }
  const root = doc.documentElement;
  const anterior = root.dataset[NAV_ATTR];
  root.dataset[NAV_ATTR] = direction;
  try {
    const transition = doc.startViewTransition(() => {
      flushSync(update);
    });
    void transition.finished.finally(() => {
      if (anterior === undefined) delete root.dataset[NAV_ATTR];
      else root.dataset[NAV_ATTR] = anterior;
    });
  } catch {
    // Uma transicao ja em curso nao pode ser interrompida; a troca de estado
    // ainda precisa acontecer, so sem a animacao.
    if (anterior === undefined) delete root.dataset[NAV_ATTR];
    else root.dataset[NAV_ATTR] = anterior;
    update();
  }
}
