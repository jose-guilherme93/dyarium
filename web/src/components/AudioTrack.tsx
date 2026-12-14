import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { api } from "../api";
import { useAttachment } from "../lib/useAttachment";
import { formatDuration } from "../lib/format";
import { rememberAudioTime } from "../lib/noteViewState";
import { useEscape } from "../lib/useEscape";
import {
  CAPTURE_NOTEBOOK,
  CAPTURE_OPTIONS,
  markCaptured,
  readCaptures,
  saveTranscriptCapture,
  type CaptureKind,
} from "../lib/transcriptCapture";
import type { Audio, Segment } from "../types";
import { AudioPlayer, PLAYBACK_RATES, type AudioPlayerHandle, type AudioMenuApi } from "./AudioPlayer";
import {
  CheckIcon,
  CommentIcon,
  MicIcon,
  MoreIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  RefreshIcon,
  SparkIcon,
  TrashIcon,
} from "./icons";
import { Spinner } from "./Status";
import { useToast } from "./Toasts";
import { Sheet, useNarrowScreen } from "../ui/Sheet";

function CaptureIcon({ kind, size = 13 }: { kind: CaptureKind; size?: number }) {
  if (kind === "task") return <CheckIcon size={size} />;
  if (kind === "idea") return <SparkIcon size={size} />;
  return <CommentIcon size={size} />;
}

interface AudioTrackProps {
  audio: Audio;
  // playerRef lets the parent seek the first audio (for example, from the AI
  // key moments).
  playerRef?: RefObject<AudioPlayerHandle | null>;
  /** Entry id, needed to page the transcript segments on demand. */
  entryId?: string;
  /** Whether the transcript was expanded on the previous visit. */
  initialExpanded?: boolean;
  /** Persists the expanded state when the user toggles it. */
  onExpandedChange?: (expanded: boolean) => void;
  /** Playback position restored from the previous visit (seconds). */
  initialTime?: number;
  /** Removes this audio from the note and from the server. */
  onDelete?: () => void;
  /** Pede a transcricao (ou a nova transcricao) deste audio. */
  onTranscribe?: () => void;
  /** Transcricao deste audio em andamento. */
  transcribing?: boolean;
  /** Trechos chegando em streaming antes de a transcricao final existir. */
  liveSegments?: Segment[];
}

// AudioTrack renders one audio of a note as a single card: the transport, the
// transcript preview and one menu with everything that acts on the audio
// (speed, transcribe, show/hide the transcript, delete). The entry payload only
// carries the transcript text; segments are fetched page by page when the
// transcript expands.
export function AudioTrack({
  audio,
  playerRef,
  entryId,
  initialExpanded = false,
  onExpandedChange,
  initialTime = 0,
  onDelete,
  onTranscribe,
  transcribing = false,
  liveSegments,
}: AudioTrackProps) {
  const {
    url: src,
    status: attachmentStatus,
    retry: retryAttachment,
  } = useAttachment(audio.id);
  const localRef = useRef<AudioPlayerHandle | null>(null);
  const ref = playerRef ?? localRef;
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [showFull, setShowFull] = useState(initialExpanded);
  const [segments, setSegments] = useState<Segment[]>(audio.transcript?.segments ?? []);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  // O texto da transcricao muda janela a janela enquanto a IA revisa. Com o
  // painel aberto, os segmentos precisam ser relidos; sem isso a revisao so
  // aparecia depois de recarregar a pagina.
  const transcriptTextRef = useRef(audio.transcript?.text ?? "");
  // Index of the segment whose original text is revealed. So os trechos que a
  // revisao mudou oferecem a opcao, dentro do menu da linha.
  const [originalAt, setOriginalAt] = useState<number | null>(null);
  const [menuAt, setMenuAt] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ index: number; value: string } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [captures, setCaptures] = useState<Record<string, CaptureKind>>(() =>
    entryId ? readCaptures(entryId) : {},
  );
  const [floatVisible, setFloatVisible] = useState(false);
  const { notify } = useToast();
  // No telefone o menu do trecho sobe como folha.
  const narrow = useNarrowScreen();
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const playerWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setCaptures(entryId ? readCaptures(entryId) : {});
  }, [entryId]);

  useEscape(menuAt !== null, () => setMenuAt(null));

  // O player rola para fora ao ler uma transcricao longa. Um botao fixo no
  // meio da tela devolve o play/pause sem obrigar a voltar ao topo.
  useEffect(() => {
    const target = playerWrapRef.current;
    if (!showFull || !target || typeof IntersectionObserver === "undefined") {
      setFloatVisible(false);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setFloatVisible(!entry.isIntersecting),
      { threshold: 0 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [showFull]);

  const transcript = audio.transcript ?? null;
  const text = transcript?.text.trim() ?? "";
  // Streaming: os trechos chegam antes da transcricao final; enquanto isso eles
  // sao a transcricao visivel.
  const streaming = segments.length === 0 && (liveSegments?.length ?? 0) > 0;
  const shownSegments = streaming ? (liveSegments ?? []) : segments;
  const hasTranscript = text !== "" || shownSegments.length > 0;

  let activeSegment = -1;
  if (currentTime > 0) {
    for (let i = 0; i < segments.length; i++) {
      if (segments[i].start_ms <= currentTime * 1000) {
        activeSegment = i;
      } else {
        break;
      }
    }
  }


  // Load the first page of segments the first time the transcript expands.
  useEffect(() => {
    if (!showFull || !entryId || segments.length > 0 || text === "" || loading) {
      return;
    }
    let active = true;
    setLoading(true);
    api
      .listSegments(entryId, audio.id)
      .then((page) => {
        if (!active) return;
        setSegments(page.segments ?? []);
        setCursor(page.next_cursor);
      })
      .catch(() => {
        // Segments are optional: keep the plain transcript text.
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [showFull, entryId, audio.id, segments.length, text]);

  // Revisao chegou com o painel aberto: relê a primeira pagina de segmentos
  // (o texto visivel mudou) para o antes/depois e o chip acompanharem.
  useEffect(() => {
    const current = transcript?.text ?? "";
    if (!showFull || !entryId || segments.length === 0 || transcriptTextRef.current === current) {
      transcriptTextRef.current = current;
      return;
    }
    transcriptTextRef.current = current;
    let active = true;
    setLoading(true);
    setOriginalAt(null);
    api
      .listSegments(entryId, audio.id)
      .then((page) => {
        if (!active) return;
        setSegments(page.segments ?? []);
        setCursor(page.next_cursor);
      })
      .catch(() => {
        // mantem os segmentos que ja estavam na tela
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [transcript?.text, showFull, entryId, audio.id, segments.length]);

  const loadMore = () => {
    if (!entryId || !cursor || loading) return;
    setLoading(true);
    api
      .listSegments(entryId, audio.id, cursor)
      .then((page) => {
        setSegments((current) => [...current, ...(page.segments ?? [])]);
        setCursor(page.next_cursor);
      })
      .catch(() => {
        // keep what is already on screen
      })
      .finally(() => setLoading(false));
  };

  // Keep the active transcription line visible while the audio plays.
  useEffect(() => {
    if (!showFull || !playing || segments.length === 0 || activeSegment < 0) {
      return;
    }
    lineRefs.current[activeSegment]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [showFull, playing, activeSegment, segments.length]);

  const openMenu = (index: number) => {
    setEditing(null);
    setMenuAt((current) => (current === index ? null : index));
  };

  const startEdit = (index: number) => {
    const segment = shownSegments[index];
    if (!segment) return;
    setMenuAt(null);
    setOriginalAt(null);
    setEditing({ index, value: segment.text });
  };

  const saveEdit = async () => {
    if (!editing || !entryId || savingEdit) return;
    const segment = shownSegments[editing.index];
    const value = editing.value.trim();
    if (!segment || value === "") return;
    setSavingEdit(true);
    try {
      await api.updateTranscriptSegment(entryId, audio.id, segment.idx ?? editing.index, value);
      setSegments((current) =>
        current.map((item, index) =>
          index === editing.index
            ? { ...item, text: value, revised: undefined, edited: true }
            : item,
        ),
      );
      setEditing(null);
      notify("Trecho salvo", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Não foi possível salvar o trecho", "error");
    } finally {
      setSavingEdit(false);
    }
  };

  const capture = async (kind: CaptureKind) => {
    if (menuAt === null || !entryId || capturing) return;
    const segment = shownSegments[menuAt];
    if (!segment) return;
    setCapturing(true);
    try {
      const source = await api.getEntry(entryId).catch(() => null);
      await saveTranscriptCapture({
        sourceEntryId: entryId,
        sourceTitle: source?.title ?? "",
        segment,
        kind,
      });
      markCaptured(entryId, segment.start_ms, kind);
      setCaptures(readCaptures(entryId));
      setMenuAt(null);
      const label = CAPTURE_OPTIONS.find((option) => option.kind === kind)?.label ?? "Trecho";
      notify(`${label} guardada em ${CAPTURE_NOTEBOOK}`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Não foi possível guardar esta captura", "error");
    } finally {
      setCapturing(false);
    }
  };

  const toggleTranscript = () => {
    setShowFull((value) => {
      onExpandedChange?.(!value);
      return !value;
    });
  };

  // Tudo o que age sobre o audio mora neste menu: velocidade, transcricao,
  // mostrar/ocultar o texto e apagar. A nota nao ganha botoes soltos por audio.
  const audioMenu = ({ close, rate, changeRate }: AudioMenuApi) => (
    <>
      <div className="menu-label">Velocidade</div>
      {PLAYBACK_RATES.map((value) => (
        <button
          key={value}
          type="button"
          role="menuitemradio"
          aria-checked={value === rate}
          className={value === rate ? "menu-item menu-item--active" : "menu-item"}
          onClick={() => changeRate(value)}
        >
          <span>{value}x</span>
          {value === rate && <CheckIcon size={14} />}
        </button>
      ))}
      <div className="menu-divider" />
      {onTranscribe && (
        <button
          type="button"
          role="menuitem"
          className="menu-item"
          disabled={transcribing || !entryId}
          onClick={() => {
            close();
            onTranscribe();
          }}
        >
          <span>{hasTranscript ? "Transcrever novamente" : "Transcrever"}</span>
          {transcribing ? <Spinner /> : <MicIcon size={14} />}
        </button>
      )}
      {hasTranscript && (
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={showFull}
          className="menu-item"
          onClick={() => {
            close();
            toggleTranscript();
          }}
        >
          <span>{showFull ? "Ocultar transcrição" : "Ver transcrição"}</span>
          {showFull && <CheckIcon size={14} />}
        </button>
      )}
      {onDelete && (
        <>
          <div className="menu-divider" />
          <button
            type="button"
            role="menuitem"
            className="menu-item menu-item--danger"
            onClick={() => {
              close();
              onDelete();
            }}
          >
            <span>Apagar áudio</span>
            <TrashIcon size={14} />
          </button>
        </>
      )}
    </>
  );

  return (
    <div className="audio-block">
      <div className="audio-player-wrap" ref={playerWrapRef}>
        {attachmentStatus === "loading" ? (
          // O byte do cofre esta a caminho: a transcricao ja pode ser lida e o
          // player entra no lugar quando o anexo chega.
          <div className="audio-fetch" role="status" aria-label="Carregando áudio">
            <Spinner />
          </div>
        ) : attachmentStatus === "error" ? (
          // Falha isolada: a nota abre, o texto fica, e reabrir tenta de novo.
          <div className="audio-fetch audio-fetch--error" role="status">
            <span>Áudio fora deste navegador</span>
            <button
              type="button"
              className="audio-fetch-retry"
              aria-label="Tentar de novo"
              title="Tentar de novo"
              onClick={retryAttachment}
            >
              <RefreshIcon size={14} />
            </button>
          </div>
        ) : (
          <AudioPlayer
            ref={ref}
            src={src}
            initialTime={initialTime}
            busy={transcribing}
            renderMenu={audioMenu}
            onTime={(seconds) => {
              setCurrentTime(seconds);
              if (entryId) {
                rememberAudioTime(entryId, audio.id, seconds);
              }
            }}
            onPlaying={setPlaying}
          />
        )}
      </div>
      {showFull && floatVisible && (
        <span className="audio-play-slot">
          <button
            type="button"
            className="audio-play-float"
            aria-label={playing ? "Pausar" : "Reproduzir"}
            title={playing ? "Pausar" : "Reproduzir"}
            onClick={() => ref.current?.toggle()}
          >
            {playing ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
          </button>
        </span>
      )}
      {hasTranscript && (transcript || streaming) && (
        <div className="audio-transcript">
          {(showFull || streaming) && (
            <blockquote className="transcript">
              {shownSegments.length > 0 ? (
                shownSegments.map((segment, index) => {
                  const revised = segment.revised;
                  const open = originalAt === index;
                  const captureKind = captures[String(segment.start_ms)];
                  const menuOpen = menuAt === index;
                  const captureLabel = captureKind
                    ? CAPTURE_OPTIONS.find((option) => option.kind === captureKind)?.label
                    : "";
                  // Mesmos itens no cartao ancorado (desktop) e na folha (telefone).
                  const menuItems = (
                    <>
                      <button
                        type="button"
                        className="transcript-menu-item"
                        role="menuitem"
                        disabled={!entryId}
                        onClick={() => startEdit(index)}
                      >
                        <PencilIcon size={14} />
                        Editar trecho
                      </button>
                      <div className="transcript-menu-sep" />
                      {CAPTURE_OPTIONS.map((option) => (
                        <button
                          key={option.kind}
                          type="button"
                          className="transcript-menu-item"
                          role="menuitem"
                          disabled={capturing || !entryId}
                          onClick={() => void capture(option.kind)}
                        >
                          <CaptureIcon kind={option.kind} size={14} />
                          {option.label}
                        </button>
                      ))}
                      {revised && (
                        <>
                          <div className="transcript-menu-sep" />
                          <button
                            type="button"
                            className="transcript-menu-item"
                            role="menuitem"
                            aria-pressed={open}
                            onClick={() => {
                              setOriginalAt(open ? null : index);
                              setMenuAt(null);
                            }}
                          >
                            <SparkIcon size={14} />
                            {open ? "Ocultar texto original" : "Ver texto original"}
                          </button>
                        </>
                      )}
                    </>
                  );
                  return (
                    <div key={`${segment.start_ms}-${index}`} className="transcript-row">
                      <button
                        ref={(el) => {
                          lineRefs.current[index] = el;
                        }}
                        type="button"
                        className={index === activeSegment ? "transcript-line transcript-line--active" : "transcript-line"}
                        onClick={() => ref.current?.seek(segment.start_ms / 1000)}
                        title="Ouvir a partir daqui"
                      >
                        <span className="timestamp">{formatDuration(segment.start_ms / 1000)}</span>
                        {index === 0 ? "\u201c" : ""}
                        {(segment.revised ?? segment.text).replace(/\s+/g, " ").trim()}
                        {index === segments.length - 1 && !cursor ? "\u201d" : ""}
                      </button>
                      <span className="transcript-side">
                        {captureKind && (
                          <span
                            className={`transcript-capture transcript-capture--${captureKind}`}
                            title={`${captureLabel} · ${CAPTURE_NOTEBOOK}`}
                            aria-label={captureLabel}
                          >
                            <CaptureIcon kind={captureKind} />
                          </span>
                        )}
                        <button
                          type="button"
                          className="transcript-edit"
                          aria-label="Opções do trecho"
                          aria-haspopup="menu"
                          aria-expanded={menuOpen}
                          title="Editar ou transformar este trecho"
                          onClick={() => openMenu(index)}
                        >
                          <MoreIcon size={14} />
                        </button>
                      </span>

                      {menuOpen && narrow ? (
                        <Sheet
                          open={menuOpen}
                          label="Opções do trecho"
                          onClose={() => setMenuAt(null)}
                        >
                          <div className="transcript-menu" role="menu">
                            {menuItems}
                          </div>
                        </Sheet>
                      ) : menuOpen ? (
                        <>
                          <button
                            type="button"
                            className="transcript-menu-backdrop"
                            aria-label="Fechar menu do trecho"
                            onClick={() => setMenuAt(null)}
                          />
                          <div className="transcript-menu" role="menu">
                            {menuItems}
                          </div>
                        </>
                      ) : null}

                      {open && revised && (
                        <p className="transcript-original">Original do whisper: {segment.text}</p>
                      )}

                      {editing !== null && editing.index === index && (
                        <div className="transcript-edit-box">
                          <textarea
                            autoFocus
                            value={editing.value}
                            aria-label="Editar trecho da transcrição"
                            onChange={(event) =>
                              setEditing({ index, value: event.target.value })
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Escape") {
                                event.preventDefault();
                                setEditing(null);
                              }
                              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                                event.preventDefault();
                                void saveEdit();
                              }
                            }}
                          />
                          <div className="transcript-edit-actions">
                            <button
                              type="button"
                              className="button button--ghost button--small"
                              onClick={() => setEditing(null)}
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              className="button button--primary button--small"
                              onClick={() => void saveEdit()}
                              disabled={savingEdit || editing.value.trim() === ""}
                            >
                              {savingEdit ? <Spinner /> : null}
                              Salvar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <p>
                  {loading ? (
                    <>
                      <Spinner /> Carregando transcrição…
                    </>
                  ) : (
                    `\u201c${text}\u201d`
                  )}
                </p>
              )}
              {cursor && (
                <button type="button" className="transcript-toggle" onClick={loadMore} disabled={loading}>
                  {loading ? <Spinner /> : null}
                  {loading ? "Carregando" : "Carregar mais"}
                </button>
              )}
            </blockquote>
          )}
        </div>
      )}
      {hasTranscript && transcript && !showFull && !streaming && (
        <button
          type="button"
          className="audio-quote"
          aria-label="Abrir transcrição"
          onClick={toggleTranscript}
        >
          <span className="audio-quote-text">{`\u201c${text}\u201d`}</span>
        </button>
      )}
    </div>
  );
}

export default AudioTrack;
