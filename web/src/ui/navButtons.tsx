import { CloseIcon } from "../components/icons";
import { Icon } from "./icons";

interface NavButtonProps {
  onClick: () => void;
  label?: string;
  /** Classe extra de posicionamento, quando a tela precisa. */
  className?: string;
}

/**
 * Seta de voltar: um desenho so no app inteiro. Sem borda, icone no tom do
 * texto e traco grosso, como a seta do Android antigo. O halo ao pressionar e
 * o unico feedback.
 */
export function BackButton({ onClick, label = "Voltar", className }: NavButtonProps) {
  return (
    <button
      type="button"
      className={className ? `dy-nav dy-nav--back ${className}` : "dy-nav dy-nav--back"}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <Icon name="back" size={22} />
    </button>
  );
}

/** X de fechar: mesmo desenho, mesmo alvo e mesmo halo do voltar. */
export function CloseButton({ onClick, label = "Fechar", className }: NavButtonProps) {
  return (
    <button
      type="button"
      className={className ? `dy-nav dy-nav--close ${className}` : "dy-nav dy-nav--close"}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <CloseIcon size={20} />
    </button>
  );
}
