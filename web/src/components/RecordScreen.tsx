import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { uploadFile } from "../api";
import {
  deviceTranscriptionAvailable,
  transcribeUploadedOnDevice,
} from "../local/deviceTranscribe";
import DyariumRecorder from "../native/recorder";
import { formatDuration } from "../lib/format";
import {
  RECORDING_QUALITIES,
  readRecordingQuality,
  recordingOptions,
  writeRecordingQuality,
  type RecordingQuality,
  type RecordingQualityId,
} from "../lib/recordingQuality";
import { Icon } from "../ui";
import { useToast } from "./Toasts";

interface RecordScreenProps {
  // Se vier de uma nota, o audio e anexado a ela; senao vira nota nova.
  entryId?: string;
  onDone: (entryId: string) => void;
  onClose: () => void;
}

/**
 * Tela cheia de gravacao, igual ao app Expo: auto-inicia ao abrir, cronometro
 * grande, data/hora, waveform pelo nivel do microfone, pausar/retomar e parar.
 * No app grava pelo servico nativo (continua com a tela apagada) e a onda vem do
 * nivel que o plugin empurra; no navegador usa MediaRecorder + AnalyserNode.
 */
/** Ritmo da fita: 6 px por amostra, barra de 4 (grossa e arredondada). */
const WAVE_PITCH = 6;
const WAVE_BAR = 4;
/** Uma amostra a cada 24 ms: 15% mais devagar que a anterior, ainda suave. */
const WAVE_INTERVAL_MS = 24;
/** Teto de amostras guardadas; a largura decide quantas aparecem. */
const MAX_LEVELS = 240;

export function RecordScreen({ entryId, onDone, onClose }: RecordScreenProps) {
  const native = Capacitor.isNativePlatform();
  const { notify } = useToast();
  const [paused, setPaused] = useState(false);
  const [elapsedMs, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stamp, setStamp] = useState(() => new Date());
  const [quality, setQuality] = useState<RecordingQuality>(readRecordingQuality);
  const [qualityOpen, setQualityOpen] = useState(false);

  const chooseQuality = (id: RecordingQualityId) => {
    const next = RECORDING_QUALITIES.find((item) => item.id === id);
    if (!next) return;
    writeRecordingQuality(id);
    setQuality(next);
    setQualityOpen(false);
  };

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const levels = useRef<number[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const startedRef = useRef(false);
  const cancellingRef = useRef(false);
  const startMsRef = useRef(0);
  const pausedAccumRef = useRef(0);
  const pausedAtRef = useRef(0);

  // Empurra uma amostra de nivel na fita da onda (mais nova a direita).
  // O envelope sobe rapido e desce devagar: e o que tira o tremor do ruido e
  // faz a onda parecer fala, nao estatica.
  const lastSampleRef = useRef(0);
  const pushLevel = (v: number) => {
    const now = performance.now();
    if (now - lastSampleRef.current < WAVE_INTERVAL_MS) return;
    lastSampleRef.current = now;
    const arr = levels.current;
    // Mais sensibilidade: o silencio sobe um pouco e a fala quase encosta no
    // teto, sem estourar.
    const raw = Math.max(0.06, Math.min(1, v * 1.65));
    const previous = arr.length > 0 ? arr[arr.length - 1] : 0.1;
    const env = raw > previous ? previous + (raw - previous) * 0.45 : previous + (raw - previous) * 0.16;
    arr.push(env);
    if (arr.length > MAX_LEVELS) arr.shift();
  };

  const drawWave = () => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const capacity = Math.max(8, Math.floor(w / WAVE_PITCH));
    const arr = levels.current;
    const visible = arr.slice(Math.max(0, arr.length - capacity));
    const styles = getComputedStyle(document.documentElement);
    const primary = styles.getPropertyValue("--dy-primary").trim() || "#5b6f66";
    const line = styles.getPropertyValue("--dy-line").trim() || "#d2d6cf";
    const middle = h / 2;
    // Agulha no meio: a gravacao nasce ali e o passado escorre para a esquerda,
    // como a fita de um gravador analogico. A direita e o que ainda vai ser
    // gravado.
    const centerSlot = Math.floor(capacity / 2);
    const tick = (x: number) => {
      ctx.fillStyle = line;
      if (typeof ctx.roundRect === "function") {
        ctx.beginPath();
        ctx.roundRect(x, middle - 0.5, WAVE_BAR, 1, 1);
        ctx.fill();
        return;
      }
      ctx.fillRect(x, middle - 0.5, WAVE_BAR, 1);
    };
    for (let i = 0; i < capacity; i += 1) {
      const x = i * WAVE_PITCH;
      const age = centerSlot - i;
      if (age < 0 || age >= visible.length) {
        tick(x);
        continue;
      }
      const value = visible[visible.length - 1 - age];
      const bar = Math.max(3, value * h * 0.82);
      ctx.fillStyle = primary;
      const y = middle - bar / 2;
      if (typeof ctx.roundRect === "function") {
        ctx.beginPath();
        ctx.roundRect(x, y, WAVE_BAR, bar, WAVE_BAR / 2);
        ctx.fill();
      } else {
        ctx.fillRect(x, y, WAVE_BAR, bar);
      }
    }
    // Agulha: uma linha fina no centro, bem sutil.
    ctx.fillStyle = primary;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(centerSlot * WAVE_PITCH + WAVE_BAR / 2, 0, 1, h);
    ctx.globalAlpha = 1;
  };

  // No navegador: amostra o nivel do analyser no ritmo da tela.
  const sampleWeb = () => {
    const an = analyserRef.current;
    if (an) {
      const buf = new Uint8Array(an.fftSize);
      an.getByteTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = Math.abs(buf[i] - 128) / 128;
        if (v > peak) peak = v;
      }
      if (!paused) pushLevel(peak);
      setElapsed(Date.now() - startMsRef.current - pausedAccumRef.current);
    }
    drawWave();
    rafRef.current = requestAnimationFrame(sampleWeb);
  };

  const begin = async () => {
    setError("");
    try {
      if (native) {
        await DyariumRecorder.start(recordingOptions(quality));
        await DyariumRecorder.addListener("level", (e: { level: number; elapsedMs: number }) => {
          if (!paused) pushLevel(e.level);
          setElapsed(e.elapsedMs);
          drawWave();
        });
        await DyariumRecorder.startMeter();
      } else {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            sampleRate: quality.sampleRate,
            channelCount: quality.channels,
          },
        });
        streamRef.current = stream;
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        const an = ctx.createAnalyser();
        an.fftSize = 1024;
        src.connect(an);
        analyserRef.current = an;
        chunks.current = [];
        const rec = new MediaRecorder(stream, { audioBitsPerSecond: quality.bitrate });
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.current.push(ev.data);
        };
        rec.onstop = () => void finalizeWeb(rec.mimeType);
        rec.start();
        recRef.current = rec;
        startMsRef.current = Date.now();
        setStamp(new Date());
        rafRef.current = requestAnimationFrame(sampleWeb);
      }
      startMsRef.current = Date.now();
      setStamp(new Date());
    } catch {
      setError("Não foi possível acessar o microfone.");
    }
  };

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void begin();
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (native) void DyariumRecorder.stopMeter();
    };
  }, []);

  const togglePause = async () => {
    if (native) {
      if (paused) await DyariumRecorder.resume();
      else await DyariumRecorder.pause();
      setPaused(!paused);
      return;
    }
    const rec = recRef.current;
    if (!rec) return;
    if (paused) {
      pausedAccumRef.current += Date.now() - pausedAtRef.current;
      rec.resume();
      streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = true));
    } else {
      pausedAtRef.current = Date.now();
      rec.pause();
      streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = false));
    }
    setPaused(!paused);
  };

  const save = async (file: File) => {
    setBusy(true);
    setError("");
    const onDevice = deviceTranscriptionAvailable();
    try {
      const res = await uploadFile(file, undefined, entryId, { localTranscribe: onDevice });
      // A transcricao comeca antes de a tela fechar e segue sozinha; a nota
      // aberta depois encontra o texto pelo estado da transcricao.
      if (onDevice) {
        void transcribeUploadedOnDevice(res.entry_id).then((outcome) => {
          if (outcome.outcome === "queued") {
            notify("Transcrição no aparelho falhou; enviada ao servidor", "error");
          } else if (outcome.outcome === "failed") {
            notify(outcome.error?.message ?? "Não foi possível transcrever", "error");
          }
        });
      }
      onDone(res.entry_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao salvar a gravação.");
      setBusy(false);
    }
  };

  const finalizeWeb = async (mime: string) => {
    if (cancellingRef.current) return;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    const blob = new Blob(chunks.current, { type: mime || "audio/webm" });
    const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
    await save(new File([blob], "gravacao." + ext, { type: mime || "audio/webm" }));
  };

  const stop = async () => {
    if (busy) return;
    setBusy(true);
    if (native) {
      await DyariumRecorder.stopMeter();
      const res = await DyariumRecorder.stop();
      if (!res.path) {
        setError("Nada foi gravado.");
        setBusy(false);
        return;
      }
      const { data } = await Filesystem.readFile({ path: res.path, directory: Directory.Data });
      const bytes = Uint8Array.from(atob(data as string), (c) => c.charCodeAt(0));
      const file = new File([bytes], "gravacao.wav", { type: "audio/wav" });
      await save(file);
      return;
    }
    recRef.current?.stop(); // dispara onstop -> finalizeWeb
  };

  const cancel = async () => {
    cancellingRef.current = true;
    if (native) {
      await DyariumRecorder.stopMeter();
      await DyariumRecorder.stop(); // descarta (nao sobe)
    } else {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    }
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    onClose();
  };

  const two = (v: number) => String(v).padStart(2, "0");
  const dateLine = `${two(stamp.getDate())}/${two(stamp.getMonth() + 1)}/${stamp.getFullYear()} ${two(
    stamp.getHours(),
  )}:${two(stamp.getMinutes())}`;

  return (
    <div className="record-screen" role="dialog" aria-modal="true" aria-label="Gravação">
      <div className="record-top">
        <button type="button" className="record-x" onClick={() => void cancel()} aria-label="Cancelar">
          <Icon name="close" size={22} />
        </button>
        <span className="record-label">{entryId ? "Gravando na nota" : "Nova gravação"}</span>
        <span className="record-top-spacer" />
        <button
          type="button"
          className="record-quality"
          onClick={() => setQualityOpen(true)}
          aria-haspopup="dialog"
          aria-label="Qualidade do áudio"
        >
          <Icon name="sort" size={16} />
          <span>{quality.label}</span>
        </button>
      </div>

      <div className="record-center">
        <div className="record-timer" aria-live="off">
          {formatDuration(Math.floor(elapsedMs / 1000))}
        </div>
        <div className="record-date">{dateLine}</div>
        <canvas ref={canvasRef} className="record-wave" width={600} height={140} />
        {error ? <div className="record-error">{error}</div> : null}
      </div>

      <div className="record-bottom">
        <button
          type="button"
          className="record-pause"
          onClick={() => void togglePause()}
          disabled={busy}
          aria-label={paused ? "Retomar gravação" : "Pausar gravação"}
        >
          <Icon name={paused ? "play" : "pause"} size={22} />
        </button>
        <button
          type="button"
          className="record-stop"
          onClick={() => void stop()}
          disabled={busy}
          aria-label="Parar gravação"
        >
          <Icon name="stop" size={24} />
        </button>
      </div>

      {qualityOpen ? (
        <div
          className="record-menu-backdrop"
          role="presentation"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setQualityOpen(false);
          }}
        >
          <div
            className="record-menu"
            role="dialog"
            aria-modal="true"
            aria-label="Qualidade do áudio"
          >
            <div className="record-menu-handle" aria-hidden="true" />
            <div className="record-menu-head">
              <span className="record-menu-title dy-title">Qualidade do áudio</span>
            </div>
            {RECORDING_QUALITIES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={item.id === quality.id}
                className="record-menu-row"
                onClick={() => chooseQuality(item.id)}
              >
                <span className="record-menu-label dy-body">{item.label}</span>
                <span className="record-menu-detail dy-mono">{item.detail}</span>
                {item.id === quality.id ? <Icon name="check" size={14} /> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default RecordScreen;
