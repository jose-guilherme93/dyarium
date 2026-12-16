// Toque de botao: a onda nasce no dedo e some, dentro do proprio botao. Vale
// para qualquer botao, link ou peca com role=button, sem cada componente
// precisar saber. A camada e criada no toque e removida no fim da animacao.

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Quanto a onda dura; combina com `dy-tap` em `motion.css` (base x 2). */
export const TAP_MS = 400;

/**
 * Liga o feedback de toque no documento. Devolve a funcao que desliga (o app
 * chama uma vez; o teste usa para nao vazar entre casos).
 */
export function installTapFeedback(): () => void {
  if (typeof document === "undefined") return () => undefined;

  const onPointerDown = (event: PointerEvent) => {
    // So o toque e o botao primario do mouse animam.
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (prefersReducedMotion()) return;

    const alvo =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('button, [role="button"], a[href]')
        : null;
    if (!alvo) return;
    if (
      alvo.hasAttribute("disabled") ||
      alvo.getAttribute("aria-disabled") === "true"
    ) {
      return;
    }

    const caixa = alvo.getBoundingClientRect();
    if (caixa.width === 0 || caixa.height === 0) return;

    const x = event.clientX - caixa.left;
    const y = event.clientY - caixa.top;
    // Raio ate o canto mais distante: a onda cobre o botao inteiro.
    const raio = Math.hypot(
      Math.max(x, caixa.width - x),
      Math.max(y, caixa.height - y),
    );

    const camada = document.createElement("span");
    camada.className = "dy-tap";
    camada.setAttribute("aria-hidden", "true");
    const disco = document.createElement("i");
    disco.style.left = `${x}px`;
    disco.style.top = `${y}px`;
    disco.style.width = `${raio * 2}px`;
    disco.style.height = `${raio * 2}px`;
    camada.appendChild(disco);

    // A camada e absoluta: o botao precisa de um contexto de posicionamento.
    const eraEstatico = window.getComputedStyle(alvo).position === "static";
    if (eraEstatico) alvo.style.position = "relative";
    alvo.appendChild(camada);

    let vivo = true;
    const fim = () => {
      if (!vivo) return;
      vivo = false;
      camada.remove();
      if (eraEstatico) alvo.style.removeProperty("position");
    };
    disco.addEventListener("animationend", fim, { once: true });
    // Rede de seguranca: sem evento (aba escondida), o disco sai do mesmo jeito.
    window.setTimeout(fim, TAP_MS + 200);
  };

  document.addEventListener("pointerdown", onPointerDown, { passive: true });
  return () => document.removeEventListener("pointerdown", onPointerDown);
}
