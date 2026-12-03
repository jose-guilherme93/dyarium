/**
 * Movimento de interface do dashboard: curto, so para estado, sempre
 * desligavel. As classes e os tempos vivem em `ui/motion.css`; aqui ficam os
 * gatilhos que o React precisa disparar depois do texto montado.
 */

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
}

export function reveal(element: Element | null, delayMs?: number): void {
  if (!element) return;

  element.classList.remove("dy-reveal");
  const target = element as HTMLElement;

  if (delayMs === undefined) {
    target.style.animationDelay = "";
  } else {
    const delay = Number.isFinite(delayMs) ? Math.max(0, delayMs) : 0;
    target.style.animationDelay = `${delay}ms`;
  }

  // Ler a medida forca o reflow; sem ele o navegador agrupa a remocao e a
  // adicao da classe e a animacao nao reinicia.
  void element.getBoundingClientRect();
  element.classList.add("dy-reveal");
}

export function stagger(container: Element | null): void {
  if (!container) return;

  Array.from(container.children).forEach((child, index) => {
    (child as HTMLElement).style.setProperty("--dy-stagger-index", String(index));
  });
  container.classList.add("dy-stagger");
}

export function pulse(element: Element | null): void {
  if (!element) return;

  element.classList.add("dy-pulse");
  element.addEventListener(
    "animationend",
    () => {
      element.classList.remove("dy-pulse");
    },
    { once: true },
  );
}
