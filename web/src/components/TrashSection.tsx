/**
 * Lixeira: as notas apagadas, com o botao de restaurar.
 *
 * Apagar e logico: a nota fica aqui por uma janela de retencao (7 dias por
 * padrao) e so depois o job de limpeza remove o audio cifrado de vez. Por isso
 * este painel existe: sem ele, apagar uma nota e não ter como voltar — que era o
 * pior jeito de perder trabalho num diario.
 */

import { useCallback, useEffect, useState } from "react";

import { api, isLocalMode } from "../api";
import { formatDateTime } from "../lib/format";
import {
  listTrashedNotebooks,
  restoreLocalNotebook,
  type TrashedNotebook,
} from "../local/notebooks";
import { ListSkeleton } from "./Skeleton";
import { Spinner } from "./Status";
import type { Entry } from "../types";
import { useToast } from "./Toasts";

/** Quantos dias a nota fica recuperavel, no texto de ajuda. */
const RETENTION_DAYS = 7;

interface TrashSectionProps {
  /** Muda quando algo fora daqui mexe nas notas (criar, apagar, restaurar). */
  refreshKey?: number;
  /** Desenho enxuto de Configuracoes: uma linha e a lista, sem cartao. */
  bare?: boolean;
  /** Restaurou algo: o dashboard recarrega lista de cadernos e notas. */
  onChanged?: () => void;
}

export function TrashSection({ refreshKey = 0, bare = false, onChanged }: TrashSectionProps) {
  const { notify } = useToast();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [notebooks, setNotebooks] = useState<TrashedNotebook[]>([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const local = isLocalMode();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.listDeletedEntries();
      setEntries(result.entries ?? []);
      // Caderno na lixeira so existe no cofre do navegador: com servidor a
      // lixeira de caderno ainda nao tem contrato.
      setNotebooks(local ? await listTrashedNotebooks() : []);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "falha ao carregar a lixeira");
    } finally {
      setLoading(false);
    }
  }, [local]);

  useEffect(() => {
    if (open) {
      void load();
    }
  }, [open, load, refreshKey]);

  const restoreNotebook = async (item: TrashedNotebook) => {
    setBusyId(item.notebook.id);
    try {
      await restoreLocalNotebook(item.notebook.id);
      notify(`“${item.notebook.name}” voltou com ${item.note_count} nota(s)`, "success");
      await load();
      onChanged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : "falha ao restaurar", "error");
    } finally {
      setBusyId(null);
    }
  };

  const restore = async (entry: Entry) => {
    setBusyId(entry.id);
    try {
      await api.restoreEntry(entry.id);
      notify(`"${titleOf(entry)}" voltou para a lista`, "success");
      await load();
      onChanged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : "falha ao restaurar", "error");
    } finally {
      setBusyId(null);
    }
  };

  // A contagem vem do servidor, e o painel so e carregado quando aberto: a
  // lixeira não e lugar de passagem.
  if (bare) {
    return (
      <div>
        <div className="cfg-field">
          <span className="cfg-state">
            {open
              ? loading
                ? "carregando"
                : `${entries.length} nota${entries.length === 1 ? "" : "s"}${
                    notebooks.length > 0 ? ` · ${notebooks.length} caderno${notebooks.length === 1 ? "" : "s"}` : ""
                  }`
              : "notas e cadernos apagados"}
          </span>
          <span className="cfg-grow" />
          <button
            type="button"
            className="cfg-btn"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
          >
            {open ? "Fechar lixeira" : "Abrir lixeira"}
          </button>
          <details className="cfg-why">
            <summary aria-label="Explicação">?</summary>
            <p>
              Nota apagada não some na hora: fica aqui por {RETENTION_DAYS} dias, com áudio e texto intactos. Caderno
              apagado leva as notas dele e volta inteiro se restaurado dentro da janela. Depois disso o conteúdo é
              removido de verdade.
            </p>
          </details>
        </div>

        {error && <p className="cfg-state" data-state="bad">{error}</p>}

        {open &&
          (loading ? (
            <ListSkeleton rows={2} compact />
          ) : (
            <>
              {notebooks.length > 0 ? (
                <>
                  <p className="cfg-sub">Cadernos</p>
                  <ul className="cfg-trash-list">
                    {notebooks.map((item) => (
                      <li key={item.notebook.id} className="cfg-item">
                        <span className="cfg-grow">
                          {item.notebook.name}
                          <span className="cfg-meta"> · {item.note_count} nota(s)</span>
                        </span>
                        <span className="cfg-meta">
                          {item.days_left === 0 ? "sai hoje" : `sai em ${item.days_left} dia(s)`}
                        </span>
                        <button
                          type="button"
                          className="cfg-btn cfg-btn--quiet"
                          disabled={busyId === item.notebook.id}
                          onClick={() => void restoreNotebook(item)}
                          aria-label={`Restaurar ${item.notebook.name}`}
                        >
                          {busyId === item.notebook.id ? <Spinner /> : null}
                          {busyId === item.notebook.id ? "restaurando" : "restaurar"}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              <p className="cfg-sub">Notas</p>
              {entries.length === 0 ? (
                <p className="cfg-state">Nenhuma nota apagada.</p>
              ) : (
                <ul className="cfg-trash-list">
                  {entries.map((entry) => (
                    <li key={entry.id} className="cfg-item">
                      <span className="cfg-grow">{titleOf(entry)}</span>
                      <span className="cfg-meta">
                        {formatDateTime(entry.deleted_at ?? entry.updated_at)}
                        {entry.duration_seconds > 0 ? ` · ${Math.round(entry.duration_seconds)}s` : ""}
                      </span>
                      <button
                        type="button"
                        className="cfg-btn cfg-btn--quiet"
                        disabled={busyId === entry.id || entry.purged === true}
                        onClick={() => void restore(entry)}
                        aria-label={`Restaurar ${titleOf(entry)}`}
                      >
                        {busyId === entry.id ? <Spinner /> : null}
                        {entry.purged ? "expirada" : busyId === entry.id ? "restaurando" : "restaurar"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ))}
      </div>
    );
  }

  return (
    <div className="card">
      <div className="card-head">
        <h2>Lixeira</h2>
        <p className="hint">
          Nota apagada não some na hora: fica aqui por {RETENTION_DAYS} dias, com audio e texto intactos. Caderno
          apagado leva as notas dele e volta inteiro dentro da janela. Depois disso o conteudo e removido.
        </p>
      </div>

      <div className="field-control">
        <button
          type="button"
          className="button button--ghost button--small"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          {open ? "Fechar lixeira" : "Abrir lixeira"}
        </button>
      </div>

      {error && <p className="error">{error}</p>}

      {open &&
        (loading ? (
          <ListSkeleton rows={3} compact />
        ) : entries.length === 0 ? (
          <p className="muted">Lixeira vazia.</p>
        ) : (
          <ul className="trash-list stagger-in">
            {entries.map((entry) => (
              <li key={entry.id} className="trash-item">
                <div className="trash-info">
                  <span className="trash-title">{titleOf(entry)}</span>
                  <span className="muted">
                    apagada em {formatDateTime(entry.deleted_at ?? entry.updated_at)}
                    {entry.duration_seconds > 0 ? ` · ${Math.round(entry.duration_seconds)}s` : ""}
                  </span>
                </div>
                <button
                  type="button"
                  className="button button--ghost button--small"
                  disabled={busyId === entry.id || entry.purged === true}
                  onClick={() => void restore(entry)}
                  aria-label={`Restaurar ${titleOf(entry)}`}
                >
                  {busyId === entry.id ? <Spinner /> : null}
                  {entry.purged ? "Expirada" : busyId === entry.id ? "Restaurando" : "Restaurar"}
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

/** Titulo da nota apagada (ou o nome do arquivo, quando o titulo sumiu). */
function titleOf(entry: Entry): string {
  if (entry.purged) return "Conteudo removido";
  const raw = entry.title || entry.original_filename || "Nota";
  return raw.replace(/\s·\s\d{2}\/\d{2}\/\d{4}\s\d{2}:\d{2}$/, "");
}

export default TrashSection;