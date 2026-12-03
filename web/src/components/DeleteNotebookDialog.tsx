import { useEffect, useRef } from "react";

import { useEscape } from "../lib/useEscape";
import type { Notebook } from "../types";

interface DeleteNotebookDialogProps {
  notebook: Notebook;
  onClose: () => void;
  onConfirm: () => void;
  busy?: boolean;
  /** No cofre do navegador o caderno volta; com servidor antigo, nao. */
  recoverable?: boolean;
}

/**
 * Confirmacao de apagar o caderno inteiro.
 *
 * Apagar e reversivel por sete dias: o texto diz o que sai da lista e como
 * voltar, e o foco cai no "Cancelar" para que Enter nunca apague por engano.
 */
export function DeleteNotebookDialog({
  notebook,
  onClose,
  onConfirm,
  busy = false,
  recoverable = true,
}: DeleteNotebookDialogProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  useEscape(true, onClose);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  const notas = notebook.entry_count;
  const plural = notas === 1 ? "nota" : "notas";
  const livro = notebook.kind === "book";

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="modal-card delete-notebook-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`Apagar ${notebook.name}`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 className="modal-title">Apagar {livro ? "livro" : "caderno"}</h2>
        <p>
          <strong>{notebook.name}</strong>
          {notas > 0
            ? ` e as ${notas} ${plural} vão para a lixeira.`
            : " vai para a lixeira."}
        </p>
        <p className="muted">
          {recoverable
            ? `Você pode restaurar ${livro ? "o livro inteiro" : "o caderno inteiro"}, com as notas no lugar, durante 7 dias. Depois disso ele é removido de vez.`
            : "As notas vão para “Notas ao acaso”. Esta ação não pode ser desfeita."}
        </p>
        <div className="modal-actions">
          <button
            ref={cancelRef}
            type="button"
            className="button button--ghost"
            onClick={onClose}
            disabled={busy}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="button button--danger"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Apagando" : "Apagar"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default DeleteNotebookDialog;
