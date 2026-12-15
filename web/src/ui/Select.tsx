import { useState } from "react";
import { Sheet, useNarrowScreen } from "./Sheet";

/**
 * Um select que vira folha no telefone.
 *
 * No telefone, o dropdown do sistema desenha um menu que nao e o do app; aqui o
 * controle abre a mesma folha inferior (ui/Sheet) dos outros menus, com a opcao
 * atual marcada. Em tela larga continua o `<select>` nativo de sempre: no
 * desktop ele e o controle esperado.
 */
export interface SelectOption {
  value: string;
  label: string;
  /** Texto secundario a direita (tamanho, estado). */
  meta?: string;
  disabled?: boolean;
}

interface SelectProps {
  /** Nome do campo: `aria-label` do controle e titulo da folha. */
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  /** Classe do controle, a mesma que o `<select>` nativo tinha. */
  className?: string;
  id?: string;
}

/** Chevron da casa (o de SettingsView e local; aqui e um so para todos). */
function Chevron() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path
        d="M2 3.5 5 6.5 8 3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Select({
  label,
  value,
  options,
  onChange,
  disabled = false,
  className,
  id,
}: SelectProps) {
  const narrow = useNarrowScreen();
  const [open, setOpen] = useState(false);

  if (!narrow) {
    return (
      <select
        id={id}
        className={className}
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.meta ? `${option.label} · ${option.meta}` : option.label}
          </option>
        ))}
      </select>
    );
  }

  const current = options.find((option) => option.value === value) ?? options[0];
  return (
    <>
      <button
        id={id}
        type="button"
        className={className ? `dy-select-trigger ${className}` : "dy-select-trigger"}
        aria-haspopup="dialog"
        aria-label={label}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <span className="dy-select-value">{current?.label ?? ""}</span>
        {current?.meta ? <span className="dy-select-meta">{current.meta}</span> : null}
        <Chevron />
      </button>
      <Sheet open={open} label={label} onClose={() => setOpen(false)} className="dy-select-sheet">
        <div className="dy-select-options" role="radiogroup" aria-label={label}>
          <p className="dy-select-title">{label}</p>
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={option.value === value}
              disabled={option.disabled}
              className="dy-select-option"
              onClick={() => {
                setOpen(false);
                if (option.value !== value) onChange(option.value);
              }}
            >
              <span>{option.label}</span>
              {option.meta ? <span className="dy-select-option-meta">{option.meta}</span> : null}
            </button>
          ))}
        </div>
      </Sheet>
    </>
  );
}

export default Select;
