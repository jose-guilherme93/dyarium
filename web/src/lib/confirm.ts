/**
 * Confirmacao do sistema.
 *
 * O navegador nao decide mais o visual de apagar uma nota: a mesma familia de
 * tokens (`--dy-*`) desenha o cartao, os botoes e o foco aqui e nos outros
 * dialogos do app. Devolve uma promessa para o chamador poder parar a acao
 * destrutiva sem aninhar callbacks.
 */

import { restoreFocus } from "../ui/keyboard";

export interface ConfirmOptions {
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** A acao apaga/cria efeito permanente e usa a cor de perigo. */
  danger?: boolean;
}

let aberto = false;

function elemento<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  texto?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (texto !== undefined) node.textContent = texto;
  return node;
}

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(false);
  // Um dialogo de cada vez: dois cliques rapidos nao empilham cartoes.
  if (aberto) return Promise.resolve(false);
  aberto = true;

  return new Promise<boolean>((resolve) => {
    const anterior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const backdrop = elemento("div", "confirm-backdrop");
    backdrop.setAttribute("role", "presentation");
    const card = elemento("div", "confirm-card");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", "confirm-title");
    card.setAttribute("aria-describedby", "confirm-message");

    const titulo = elemento("h2", "confirm-title", options.title);
    titulo.id = "confirm-title";
    const mensagem = elemento("p", "confirm-message", options.message);
    mensagem.id = "confirm-message";
    card.append(titulo, mensagem);

    if (options.detail) {
      card.append(elemento("p", "confirm-detail", options.detail));
    }

    const acoes = elemento("div", "confirm-actions");
    const cancelar = elemento(
      "button",
      "confirm-button confirm-button--quiet",
      options.cancelLabel ?? "Cancelar",
    );
    cancelar.type = "button";
    const confirmar = elemento(
      "button",
      options.danger
        ? "confirm-button confirm-button--danger"
        : "confirm-button confirm-button--primary",
      options.confirmLabel ?? "Confirmar",
    );
    confirmar.type = "button";
    acoes.append(cancelar, confirmar);
    card.append(acoes);
    backdrop.append(card);

    let fechado = false;
    const fechar = (ok: boolean) => {
      if (fechado) return;
      fechado = true;
      aberto = false;
      document.removeEventListener("keydown", aoTeclar, true);
      backdrop.remove();
      if (anterior?.isConnected) restoreFocus(anterior);
      resolve(ok);
    };

    const aoTeclar = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        // Nao deixa o Esc chegar ao dialogo que abriu esta confirmacao.
        event.stopImmediatePropagation();
        fechar(false);
        return;
      }
      if (event.key !== "Tab") return;
      // O foco nao escapa do dialogo: Tab volta para o primeiro botao.
      const botoes = [cancelar, confirmar];
      const atual = botoes.indexOf(document.activeElement as HTMLButtonElement);
      if (event.shiftKey && atual <= 0) {
        event.preventDefault();
        confirmar.focus();
      } else if (!event.shiftKey && (atual < 0 || atual === botoes.length - 1)) {
        event.preventDefault();
        cancelar.focus();
      }
    };

    backdrop.addEventListener("mousedown", (event) => {
      if (event.target === backdrop) fechar(false);
    });
    cancelar.addEventListener("click", () => fechar(false));
    confirmar.addEventListener("click", () => fechar(true));
    document.addEventListener("keydown", aoTeclar, true);

    document.body.append(backdrop);
    cancelar.focus();
  });
}

export default confirmAction;
