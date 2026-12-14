import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { formatShortDate } from "../lib/format";
import { getWorkerState, subscribeWorker } from "../lib/browserWorker";
import { useEscape } from "../lib/useEscape";
import type { Activity } from "../types";
import { Sheet, useNarrowScreen } from "../ui/Sheet";
import { jobLabel } from "./AnalysisStatus";
import { BellIcon, MicIcon, SparkIcon } from "./icons";
import { ListSkeleton } from "./Skeleton";
import { Spinner } from "./Status";

const SEEN_KEY = "dyarium.notifications.seenAt";

/** Quando o menu foi lido pela ultima vez; `null` na primeira visita. */
function readSeenAt(): number | null {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    if (!raw) {
      return null;
    }
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function writeSeenAt(value: number): void {
  try {
    localStorage.setItem(SEEN_KEY, String(value));
  } catch {
    // sem localStorage: a marca vale so para esta sessao
  }
}

/** Tempo curto desde o fim do processo ("agora", "3 min", "2 h", "ontem"). */
function timeAgo(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) {
    return "agora";
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} h`;
  }
  if (hours < 48) {
    return "ontem";
  }
  return formatShortDate(value);
}

/** Nome de arquivo cru ("note_01M9....aac") nao diz nada a ninguem. */
const RAW_FILE = /^note_[0-9A-Z]+\.(aac|m4a|mp3|wav|ogg|opus|webm)$/i;

function activityTitle(activity: Activity): string {
  const raw = activity.title.trim();
  if (raw === "" || RAW_FILE.test(raw)) {
    return `Nota de ${formatShortDate(activity.finished_at)}`;
  }
  return raw;
}

interface NotificationsMenuProps {
  /** Muda a cada evento de processamento: recarrega a lista. */
  refreshKey: number;
  onOpen: (entryId: string) => void;
}

/**
 * Sino de processos concluidos no dashboard. A lista vem do servidor (nao de
 * um estado efemero do navegador), entao uma transcricao terminada com a aba
 * fechada continua aqui ao abrir de novo. Cada item abre a nota.
 */
export function NotificationsMenu({ refreshKey, onOpen }: NotificationsMenuProps) {
  const [open, setOpen] = useState(false);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [seenAt, setSeenAt] = useState<number | null>(() => readSeenAt());
  const [worker, setWorker] = useState(getWorkerState());
  const root = useRef<HTMLDivElement | null>(null);
  // No telefone o painel vira folha inferior; no desktop continua o popover
  // ancorado no sino.
  const narrow = useNarrowScreen();

  useEffect(() => subscribeWorker(setWorker), []);

  useEffect(() => {
    let active = true;
    api
      .listActivities()
      .then((result) => {
        if (!active) return;
        const list = result.activities ?? [];
        setActivities(list);
        setLoaded(true);
        // Primeira visita: tudo o que ja tinha terminado nasce lido; o selo
        // passa a contar so o que terminar daqui para a frente.
        if (readSeenAt() === null) {
          const newest = list.reduce(
            (max, activity) => Math.max(max, Date.parse(activity.finished_at) || 0),
            0,
          );
          const baseline = newest || Date.now();
          writeSeenAt(baseline);
          setSeenAt(baseline);
        }
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const markSeen = useCallback(() => {
    // Usa o horario do servidor (o mesmo de `finished_at`), nao o relogio do
    // navegador: assim um desvio de alguns minutos entre os dois nao inventa
    // nem esconde notificacao.
    const newest = activities.reduce(
      (max, activity) => Math.max(max, Date.parse(activity.finished_at) || 0),
      0,
    );
    const value = newest || Date.now();
    writeSeenAt(value);
    setSeenAt(value);
  }, [activities]);

  const close = useCallback(() => {
    setOpen(false);
    markSeen();
  }, [markSeen]);

  useEffect(() => {
    if (!open || narrow) return;
    const onPointer = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) {
        close();
      }
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open, close, narrow]);

  useEscape(open, close);

  const unread =
    seenAt === null
      ? 0
      : activities.filter((activity) => (Date.parse(activity.finished_at) || 0) > seenAt).length;
  const active = worker !== null && worker.phase !== "idle" && worker.phase !== "error";
  const processingNow =
    worker?.phase === "working" || worker?.phase === "preparing" || worker?.phase === "stopping";
  const job = worker?.job ?? null;
  const engine = worker?.engine ?? null;
  const enginePercent =
    engine && engine.stage !== "ready" && engine.progress >= 0
      ? Math.round(Math.min(1, engine.progress) * 100)
      : -1;
  const jobPercent = job && job.total > 0 ? Math.min(1, job.read / job.total) : -1;
  const liveLabel = job
    ? `${jobLabel(job)}${job.total > 0 ? ` · ${job.read}/${job.total}` : ""}${
        job.tokensPerSecond > 0 ? ` · ${job.tokensPerSecond.toFixed(1)} tok/s` : ""
      }`
    : worker?.phase === "stopping"
      ? "desligando após esta nota"
      : engine && engine.stage !== "ready"
        ? `${engine.detail ?? "carregando modelo"}${enginePercent >= 0 ? ` · ${enginePercent}%` : ""}`
        : "pronto, sem nota na fila";

  // A aba avisa que um processo terminou, sem depender de permissao de
  // notificacao do navegador. O numero e o mesmo do sino e some quando a
  // lista e lida.
  const baseTitle = useRef(
    typeof document === "undefined"
      ? "dyarium"
      : (document.title || "dyarium").replace(/^\(\d+\+?\)\s*/, "") || "dyarium",
  );
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = unread > 0 ? `(${unread > 9 ? "9+" : unread}) ${baseTitle.current}` : baseTitle.current;
  }, [unread]);
  // Recolher a sidebar desmonta este componente e remontar de novo nao pode
  // capturar o titulo ja prefixado, senao a aba vira "(2) (2) dyarium".
  useEffect(() => {
    const base = baseTitle.current;
    return () => {
      if (typeof document !== "undefined") {
        document.title = base;
      }
    };
  }, []);

  const openActivity = (activity: Activity) => {
    close();
    onOpen(activity.entry_id);
  };

  const panel = (
    <>
      {active && (
        <div className="notifications-now">
          <div className="notifications-head">
            <span>Agora</span>
            <span className="muted">neste PC</span>
          </div>
          {job ? (
            <button
              type="button"
              className="notification notification--live"
              onClick={() => {
                close();
                onOpen(job.entryId);
              }}
              title={job.title}
            >
              <span className="notification-icon" aria-hidden>
                {job.type === "transcribe" ? <MicIcon size={14} /> : <SparkIcon size={14} />}
              </span>
              <span className="notification-body">
                <span className="notification-title">
                  {job.title || "Preparando a nota"}
                  {jobPercent >= 0 ? (
                    <span className="notification-pct">{Math.round(jobPercent * 100)}%</span>
                  ) : null}
                </span>
                <span className="notification-meta">{liveLabel}</span>
                {jobPercent >= 0 && (
                  <span
                    className="notification-live-meter"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(jobPercent * 100)}
                  >
                    <span style={{ width: `${Math.round(jobPercent * 100)}%` }} />
                  </span>
                )}
              </span>
            </button>
          ) : (
            <p className="notifications-empty notifications-empty--live">
              {engine && engine.stage !== "ready" && <Spinner />}
              {liveLabel}
            </p>
          )}
        </div>
      )}
      <div className="notifications-head">
        <span>Concluídos</span>
        {activities.length > 0 && <span className="muted">{activities.length}</span>}
      </div>
      {!loaded ? (
        <ListSkeleton rows={3} compact />
      ) : activities.length === 0 ? (
        <p className="notifications-empty">Nenhum processo concluído.</p>
      ) : (
        <ul className="notifications-list stagger-in">
          {activities.map((activity) => {
            const isUnread = seenAt !== null && (Date.parse(activity.finished_at) || 0) > seenAt;
            const isTranscription = activity.kind === "transcription";
            const ago = timeAgo(activity.finished_at);
            return (
              <li key={activity.id}>
                <button
                  type="button"
                  className={isUnread ? "notification notification--unread" : "notification"}
                  onClick={() => openActivity(activity)}
                  title={activityTitle(activity)}
                >
                  <span className="notification-icon" aria-hidden>
                    {isTranscription ? <MicIcon size={14} /> : <SparkIcon size={14} />}
                  </span>
                  <span className="notification-body">
                    <span className="notification-title">{activityTitle(activity)}</span>
                    <span className="notification-meta">
                      {isTranscription ? "Transcrição" : "Análise"}
                      {ago ? ` · ${ago}` : ""}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );

  return (
    <div className="notifications-root" ref={root}>
      <div className="notifications-menu">
        <button
          type="button"
          className={`icon-button${unread > 0 ? " icon-button--active" : ""}${
            active ? " notifications-bell--live" : ""
          }`}
          onClick={() => (open ? close() : setOpen(true))}
          aria-expanded={open}
          aria-label={
            active
              ? job
                ? `Processando ${job.title || "uma nota"} neste computador`
                : "Processamento neste computador ativo"
              : unread > 0
                ? `Notificações, ${unread} não ${unread === 1 ? "lida" : "lidas"}`
                : "Notificações"
          }
          title={active ? (job ? `Processando: ${job.title || "nota"}` : "Neste PC ativo") : "Processos concluídos"}
        >
          <BellIcon size={16} />
          {processingNow && <span className="notifications-live-dot" aria-hidden />}
          {unread > 0 && (
            <span className="notifications-badge" aria-hidden>
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      </div>

      {narrow ? (
        <Sheet
          open={open}
          label="Atividade e processos concluídos"
          onClose={close}
          className="notifications-popover"
        >
          {panel}
        </Sheet>
      ) : open ? (
        <div
          className="notifications-popover"
          role="dialog"
          aria-label="Atividade e processos concluídos"
        >
          {panel}
        </div>
      ) : null}
    </div>
  );
}
