import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { ReactNode } from "react";
import { formatDuration } from "../lib/format";
import { MoreIcon, PauseIcon, PlayIcon } from "./icons";
import { Spinner } from "./Status";
import { Sheet, useNarrowScreen } from "../ui/Sheet";
import { loadWavePeaks } from "../lib/wavePeaks";

/** Velocidades de reproducao oferecidas no menu do audio. */
export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

/** O que o dono do menu (o card) precisa do player para montar os itens. */
export interface AudioMenuApi {
  /** Fecha o menu antes de executar a acao. */
  close: () => void;
  rate: number;
  changeRate: (value: number) => void;
}

interface AudioPlayerProps {
  src: string;
  /** Reports the current playback position (seconds). */
  onTime?: (seconds: number) => void;
  /** Reports whether the audio is currently playing. */
  onPlaying?: (playing: boolean) => void;
  /** Position restored from the previous visit, in seconds. */
  initialTime?: number;
  /** Transcricao rodando: o card mostra o trabalho em andamento. */
  busy?: boolean;
  /**
   * Itens do menu de tres pontinhos. O card e o dono do menu; o player entrega
   * velocidade e o fechamento para as acoes que dependem dele.
   */
  renderMenu?: (api: AudioMenuApi) => ReactNode;
}

export interface AudioPlayerHandle {
  seek: (seconds: number) => void;
  toggle: () => void;
}

// AudioPlayer e o transporte do card de audio: play, linha de progresso com
// tempo e o menu. A transcricao, a remocao e a velocidade vivem no mesmo menu,
// para o card nao espalhar botoes pela nota.
export const AudioPlayer = forwardRef<AudioPlayerHandle, AudioPlayerProps>(function AudioPlayer(
  { src, onTime, onPlaying, initialTime = 0, busy = false, renderMenu }: AudioPlayerProps,
  handle,
) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [rate, setRate] = useState(1);
  const [menuOpen, setMenuOpen] = useState(false);
  /** Picos medidos do áudio; null enquanto nao mediu ou quando e longo demais. */
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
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
  const percent = total > 0 ? Math.min(100, Math.max(0, (current / total) * 100)) : 0;

  // A onda do card: medidas reais do áudio; sem elas, a linha de progresso
  // continua valendo (o card nao inventa uma forma que o audio nao tem).
  useEffect(() => {
    if (!src || total <= 0) return;
    let active = true;
    void loadWavePeaks(src, total, src).then((result) => {
      if (active) setPeaks(result);
    });
    return () => {
      active = false;
    };
  }, [src, total]);

  // Desenha a onda: cada barra e um trecho do audio; o ouvido fica na primaria
  // e o que falta na cor da linha. O range invisivel por cima continua sendo o
  // alvo de toque e arrasto (igual WhatsApp).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const styles = getComputedStyle(document.documentElement);
    const played = styles.getPropertyValue("--dy-primary").trim() || "#3f5a4e";
    const rest = styles.getPropertyValue("--dy-line").trim() || "#d2d6cf";
    const middle = height / 2;

    if (!peaks || peaks.length === 0) {
      // Sem medidas: linha fina de progresso, o desenho de antes.
      const line = (left: number, full: number, color: string) => {
        ctx.fillStyle = color;
        if (typeof ctx.roundRect === "function") {
          ctx.beginPath();
          ctx.roundRect(left, middle - 1, full, 2, 1);
          ctx.fill();
          return;
        }
        ctx.fillRect(left, middle - 1, full, 2);
      };
      line(0, width, rest);
      line(0, (width * percent) / 100, played);
      return;
    }

    const pitch = width / peaks.length;
    const bar = Math.max(1.5, pitch - 1);
    const drawBar = (x: number, y: number, w: number, h: number) => {
      // Barra arredondada (pilula); onde `roundRect` nao existe, o reto serve.
      if (typeof ctx.roundRect === "function") {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, Math.min(w, h) / 2);
        ctx.fill();
        return;
      }
      ctx.fillRect(x, y, w, h);
    };
    peaks.forEach((value, index) => {
      const heightPx = Math.max(2, value * (height - 2));
      ctx.fillStyle = (index + 0.5) / peaks.length <= percent / 100 ? played : rest;
      drawBar(index * pitch, middle - heightPx / 2, bar, heightPx);
    });
  }, [peaks, percent, total]);

  const menuItems = renderMenu
    ? renderMenu({ close: () => setMenuOpen(false), rate, changeRate })
    : null;

  return (
    <div className="audio-card" data-playing={playing || undefined}>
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
      <button
        type="button"
        className="audio-card-play"
        onClick={toggle}
        aria-label={playing ? "Pausar" : "Reproduzir"}
      >
        {playing ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
      </button>
      <div className="audio-card-body">
        <div className="audio-card-track">
          <canvas ref={canvasRef} className="audio-card-wave" aria-hidden="true" />
          <input
            type="range"
            className="audio-card-range"
            min={0}
            max={total || 0}
            step={0.1}
            value={current}
            onChange={(event) => seek(Number(event.target.value))}
            aria-label="Progresso do áudio"
            aria-valuetext={`${formatDuration(current)} de ${formatDuration(total)}`}
          />
        </div>
        <div className="audio-card-times">
          <span className="audio-card-now">{formatDuration(current)}</span>
          <span className="audio-card-total">{formatDuration(total)}</span>
          {busy && (
            <span className="audio-card-busy" role="status" aria-label="Transcrevendo">
              <Spinner />
            </span>
          )}
        </div>
      </div>
      <div className="audio-card-menu">
        <button
          type="button"
          className="audio-card-more"
          onClick={() => setMenuOpen((value) => !value)}
          aria-label="Opções do áudio"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
        >
          <MoreIcon size={16} />
        </button>
        {menuOpen && menuItems ? (
          narrow ? (
            <Sheet open={menuOpen} label="Opções do áudio" onClose={() => setMenuOpen(false)}>
              <div className="menu player-sheet-menu" role="menu">
                {menuItems}
              </div>
            </Sheet>
          ) : (
            <>
              <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
              <div className="menu" role="menu">
                {menuItems}
              </div>
            </>
          )
        ) : null}
      </div>
    </div>
  );
});

export default AudioPlayer;
