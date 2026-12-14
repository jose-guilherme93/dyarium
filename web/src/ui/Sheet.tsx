import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { useEscape } from "../lib/useEscape";
import { useDeferredUnmount } from "./motion";
import { isTextField, restoreFocus } from "./keyboard";

/**
 * Folha inferior do telefone. Um menu ancorado no desktop continua ancorado;
 * abaixo de 900px ele passa a subir do rodape, com veu, largura cheia, canto so
 * em cima e conteudo que rola dentro (ver `mobile.css`).
 *
 * A casca muda, o conteudo nao: o painel recebe as classes do popover original
 * (`className`) para herdar o desenho das linhas, e os itens continuam os
 * mesmos. O foco entra na folha ao abrir e volta para o gatilho ao fechar.
 */

/** Mesmo limite do layout de telefone em `mobile.css`. */
export const SHEET_QUERY = "(max-width: 900px)";
/** Duracao da saida; combina com `.dy-sheet--closing` em `mobile.css`. */
export const SHEET_EXIT_MS = 160;

function isNarrow(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(SHEET_QUERY).matches;
}

/** true quando a janela e estreita o bastante para folha inferior. */
export function useNarrowScreen(): boolean {
  const [narrow, setNarrow] = useState(isNarrow);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const query = window.matchMedia(SHEET_QUERY);
    const onChange = () => setNarrow(query.matches);
    onChange();
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  }, []);

  return narrow;
}

interface SheetProps {
  open: boolean;
  /** Nome do dialogo: o mesmo rotulo que o menu tinha. */
  label: string;
  onClose: () => void;
  children: ReactNode;
  /** Classe do painel equivalente no desktop, para herdar o desenho dos itens. */
  className?: string;
  /**
   * "first" leva o foco para o primeiro controle da folha (menu e dialogo) e
   * devolve ao gatilho ao fechar; "none" mantem o foco onde esta (lista de
   * sugestoes de um campo, que precisa continuar com o cursor no texto).
   */
  initialFocus?: "first" | "none";
  /** Escape fecha a folha. Desligue quando quem manda no Escape e o pai. */
  dismissOnEscape?: boolean;
  /** Toque no veu fecha a folha. */
  dismissOnBackdrop?: boolean;
  /** Tempo da animacao de saida, em ms. */
  exitMs?: number;
}

export function Sheet({
  open,
  label,
  onClose,
  children,
  className,
  initialFocus = "first",
  dismissOnEscape = true,
  dismissOnBackdrop = true,
  exitMs = SHEET_EXIT_MS,
}: SheetProps) {
  const { mounted, closing } = useDeferredUnmount(open, exitMs);
  const panel = useRef<HTMLDivElement | null>(null);
  const previous = useRef<HTMLElement | null>(null);

  useEscape(open && dismissOnEscape, onClose);

  // Foco entra na folha e volta para quem a abriu quando ela desmonta. Se o
  // pai ja devolveu o foco a um gatilho (Escape, escolha), ele manda.
  useEffect(() => {
    if (!mounted || initialFocus === "none") return;
    previous.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Foca o primeiro controle que nao seja campo de texto: abrir uma folha
    // com busca/dialogo nao pode subir o teclado sem a pessoa tocar no input.
    const focaveis = Array.from(
      panel.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    );
    const first = focaveis.find((element) => !isTextField(element));
    (first ?? panel.current)?.focus();
    return () => {
      const active = document.activeElement;
      const claimed =
        active instanceof HTMLElement &&
        active !== document.body &&
        active.isConnected &&
        !panel.current?.contains(active);
      if (!claimed) restoreFocus(previous.current);
    };
  }, [mounted, initialFocus]);

  // A tela atras nao rola enquanto a folha esta aberta.
  useEffect(() => {
    if (!mounted) return;
    const body = document.body;
    const before = body.style.overflow;
    body.style.overflow = "hidden";
    return () => {
      body.style.overflow = before;
    };
  }, [mounted]);

  if (!mounted) return null;

  return createPortal(
    <div
      className={
        closing ? "dy-sheet-backdrop dy-sheet-backdrop--closing" : "dy-sheet-backdrop"
      }
      role="presentation"
      onPointerDown={(event) => {
        if (!dismissOnBackdrop) return;
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        className={`dy-sheet${className ? ` ${className}` : ""}${
          closing ? " dy-sheet--closing" : ""
        }`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

export default Sheet;
