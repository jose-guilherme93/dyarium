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
export function RecordScreen({ entryId, onDone, onClose }: RecordScreenProps) {
  const native = Capacitor.isNativePlatform();
  const { notify } = useToast();
  const [paused, setPaused] = useState(false);
  const [elapsedMs, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stamp, setStamp] = useState(() => new Date());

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
  const pushLevel = (v: number) => {
    const arr = levels.current;
    arr.push(Math.max(0.02, Math.min(1, v)));
    if (arr.length > 72) arr.shift();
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
    const arr = levels.current;
    const n = Math.max(1, arr.length);
    const gap = 3;
    const bw = Math.max(2, w / n - gap);
    const color =
      getComputedStyle(document.documentElement).getPropertyValue("--dy-primary").trim() ||
      "#5b6f66";
    ctx.fillStyle = color;
    const mid = h / 2;
    arr.forEach((lv, i) => {
      const x = i * (bw + gap);
      const bh = Math.max(3, lv * h * 0.9);
      ctx.fillRect(x, mid - bh / 2, bw, bh);
    });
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
        await DyariumRecorder.start();
        await DyariumRecorder.addListener("level", (e: { level: number; elapsedMs: number }) => {
          if (!paused) pushLevel(e.level);
          setElapsed(e.elapsedMs);
          drawWave();
        });
        await DyariumRecorder.startMeter();
      } else {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        const an = ctx.createAnalyser();
        an.fftSize = 1024;
        src.connect(an);
        analyserRef.current = an;
        chunks.current = [];
        const rec = new MediaRecorder(stream);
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
    </div>
  );
}

export default RecordScreen;
