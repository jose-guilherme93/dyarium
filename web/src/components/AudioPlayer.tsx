import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { formatDuration } from "../lib/format";
import { CheckIcon, MoreIcon, PauseIcon, PlayIcon, TrashIcon } from "./icons";
import { Sheet, useNarrowScreen } from "../ui/Sheet";

interface AudioPlayerProps {
  src: string;
  /** Reports the current playback position (seconds). */
  onTime?: (seconds: number) => void;
  /** Reports whether the audio is currently playing. */
  onPlaying?: (playing: boolean) => void;
  /** Position restored from the previous visit, in seconds. */
  initialTime?: number;
  /** Removes this audio (the note body and the stored attachment). */
  onDelete?: () => void;
}

export interface AudioPlayerHandle {
  seek: (seconds: number) => void;
  toggle: () => void;
}

const RATES = [0.75, 1, 1.25, 1.5, 2];

// AudioPlayer is a compact player for a note's original audio.
export const AudioPlayer = forwardRef<AudioPlayerHandle, AudioPlayerProps>(function AudioPlayer(
  { src, onTime, onPlaying, initialTime = 0, onDelete }: AudioPlayerProps,
  handle,
) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [rate, setRate] = useState(1);
  const [menuOpen, setMenuOpen] = useState(false);
  // No telefone o menu do player sobe como folha.
  const narrow = useNarrowScreen();

  useEffect(() => {
    setPlaying(false);
    setCurrent(0);
    setDuration(0);
    setRate(1);
    // O menu nao fecha quando a URL do mesmo audio chega depois (anexo do
    // cofre); ele pertence ao track, nao ao byte.
  }, [src]);

  const toggle = () => {
    const el = ref.current;
    if (!el) {
      return;
    }
    if (el.paused) {
      // Autoplay bloqueado ou decode falhando nao e erro de app: o botao
      // continua no estado anterior e o usuario tenta de novo.
      el.play().catch(() => undefined);
    } else {
      el.pause();
    }
  };

  const setPlayingState = (value: boolean) => {
    setPlaying(value);
    onPlaying?.(value);
  };

  const seek = (value: number) => {
    const el = ref.current;
    if (el) {
      el.currentTime = value;
    }
    setCurrent(value);
    onTime?.(value);
  };

  const changeRate = (value: number) => {
    setRate(value);
    if (ref.current) {
      ref.current.playbackRate = value;
    }
  };

  useImperativeHandle(handle, () => ({
    seek: (seconds: number) => {
      const el = ref.current;
      if (el) {
        el.currentTime = seconds;
        el.play().catch(() => undefined);
      }
    },
    toggle: () => toggle(),
  }));

  const total = Number.isFinite(duration) ? duration : 0;
  const percent = total > 0 ? (current / total) * 100 : 0;

  // Mesmos itens no cartao ancorado (desktop) e na folha (telefone).
  const rateItems = (
    <>
      <div className="menu-label">Velocidade</div>
      {RATES.map((value) => (
        <button
          key={value}
          type="button"
          role="menuitemradio"
          aria-checked={value === rate}
          className={value === rate ? "menu-item menu-item--active" : "menu-item"}
          onClick={() => {
            changeRate(value);
            setMenuOpen(false);
          }}
        >
          <span>{value}x</span>
          {value === rate && <CheckIcon size={14} />}
        </button>
      ))}
      {onDelete && (
        <>
          <div className="menu-divider" />
          <button
            type="button"
            role="menuitem"
            className="menu-item menu-item--danger"
            onClick={() => {
              setMenuOpen(false);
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
    <div className="player">
      <audio
        ref={ref}
        // Sem URL ainda (o blob local chega depois), o elemento fica sem src em
        // vez de src="" — que faria o navegador rebaixar a pagina inteira.
        src={src || undefined}
        preload="metadata"
        onPlay={() => setPlayingState(true)}
        onPause={() => setPlayingState(false)}
        onEnded={() => setPlayingState(false)}
        onTimeUpdate={(event) => {
          const value = event.currentTarget.currentTime;
          setCurrent(value);
          onTime?.(value);
        }}
        onLoadedMetadata={(event) => {
          const value = event.currentTarget.duration;
          setDuration(Number.isFinite(value) ? value : 0);
          if (initialTime > 0) {
            const element = event.currentTarget;
            // Seek instead of playing: restoring the position should not make
            // audio start by itself when the note opens.
            element.currentTime = Math.min(initialTime, Math.max(0, element.duration - 0.25));
            setCurrent(element.currentTime);
          }
        }}
      />
      <button type="button" className="player-toggle" onClick={toggle} aria-label={playing ? "Pausar" : "Reproduzir"}>
        {playing ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
      </button>
      <span className="player-time">{formatDuration(current)}</span>
      <input
        type="range"
        className="player-seek"
        min={0}
        max={total}
        step={0.1}
        value={current}
        onChange={(event) => seek(Number(event.target.value))}
        aria-label="Progresso do áudio"
        style={{ background: `linear-gradient(to right, var(--color-accent) ${percent}%, var(--color-border) ${percent}%)` }}
      />
      <span className="player-time">{formatDuration(duration)}</span>
      <div className="player-menu">
        <button
          type="button"
          className="icon-button"
          onClick={() => setMenuOpen((value) => !value)}
          aria-label="Opções do áudio"
          aria-expanded={menuOpen}
        >
          <MoreIcon size={16} />
        </button>
        {menuOpen && narrow ? (
          <Sheet
            open={menuOpen}
            label="Opções do áudio"
            onClose={() => setMenuOpen(false)}
          >
            <div className="menu player-sheet-menu" role="menu">
              {rateItems}
            </div>
          </Sheet>
        ) : menuOpen ? (
          <>
            <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
            <div className="menu" role="menu">
              {rateItems}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
});

export default AudioPlayer;
