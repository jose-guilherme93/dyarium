import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { Sheet, SHEET_EXIT_MS, useNarrowScreen } from "../ui/Sheet";

export interface ContextMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  /** Acao destrutiva: vermelho e separada das demais. */
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

interface ContextMenuProps {
  /** Posicao do clique, em coordenadas da janela. */
  x: number;
  y: number;
  label: string;
  items: ContextMenuItem[];
  onClose: () => void;
}

/** Saida do popover ancorado no desktop (pop-out de 130ms). */
const DESKTOP_EXIT_MS = 130;

/**
 * Menu de contexto do proprio site, no lugar do menu do navegador.
 *
 * No desktop fica ancorado no ponto do clique. Vai para o `body` porque a
 * coluna de notas tem `overflow: hidden` (e no celular vira um painel
 * deslizante com `transform`, que prenderia um `position: fixed` dentro dela).
 * A posicao e ajustada para o menu nunca sair da janela.
 *
 * No telefone (<= 640px) as mesmas acoes sobem como folha inferior.
 */
export function ContextMenu({ x, y, label, items, onClose }: ContextMenuProps) {
  const menu = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  const [closing, setClosing] = useState(false);
  const narrow = useNarrowScreen();

  // Fecha com a saida animada: marca `closing`, deixa a animacao rodar e so ai
  // avisa o pai (que desmonta). Sem isso o menu sumiria de repente.
  const closeRef = useRef<() => void>(() => {});
  closeRef.current = () => {
    setClosing((already) => {
      if (already) return already;
      window.setTimeout(onClose, narrow ? SHEET_EXIT_MS : DESKTOP_EXIT_MS);
      return true;
    });
  };

  useLayoutEffect(() => {
    if (narrow) return;
    const node = menu.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const margin = 8;
    const left = Math.min(x, window.innerWidth - rect.width - margin);
    const top =
      y + rect.height + margin > window.innerHeight
        ? Math.max(margin, y - rect.height)
        : y;
    setPosition({ left: Math.max(margin, left), top: Math.max(margin, top) });
  }, [x, y, narrow]);

  useEffect(() => {
    // Na folha, o veu e o Escape ficam com o componente `Sheet`.
    if (narrow) return;
    const close = () => closeRef.current();
    const onPointer = (event: MouseEvent) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [narrow]);

  const buttons = items.map((item) => (
    <button
      key={item.key}
      type="button"
      role="menuitem"
      className={item.danger ? "context-menu-item context-menu-item--danger" : "context-menu-item"}
      disabled={item.disabled}
      onClick={() => {
        closeRef.current();
        item.onSelect();
      }}
    >
      <span className="context-menu-label">{item.label}</span>
      {item.icon}
    </button>
  ));

  if (narrow) {
    return (
      <Sheet
        open={!closing}
        label={label}
        onClose={() => closeRef.current()}
        exitMs={SHEET_EXIT_MS}
      >
        <div className="context-menu" role="menu" aria-label={label}>
          {buttons}
        </div>
      </Sheet>
    );
  }

  return createPortal(
    <div
      ref={menu}
      className={closing ? "context-menu context-menu--closing" : "context-menu"}
      role="menu"
      aria-label={label}
      style={{ left: position.left, top: position.top }}
    >
      {buttons}
    </div>,
    document.body,
  );
}

export default ContextMenu;
