import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { uploadFile } from "../api";
import {
  deviceTranscriptionAvailable,
  transcribeUploadedOnDevice,
} from "../local/deviceTranscribe";
import { formatDuration } from "../lib/format";
import { hapticTap } from "../lib/haptics";
import { readRecordingQuality, recordingOptions } from "../lib/recordingQuality";
import { MicIcon } from "./icons";
import { useToast } from "./Toasts";
import DyariumRecorder from "../native/recorder";

interface RecorderProps {
  onUploaded: (entryId: string) => void;
  // entryId, when set, adds the recording to an existing note.
  entryId?: string;
  /** Inicia a gravacao sozinho ao montar (dock do app: um toque, ja grava). */
  autoStart?: boolean;
}

// Recorder captures audio and uploads it as a new note (or adds it to an
// existing note when entryId is given). Fechar a tela no meio da gravacao
// descarta o audio sem enviar: nada e publicado depois do cancelamento.
//
// No Capacitor (app Android) a gravacao roda num servico nativo em primeiro
// plano: a tela pode apagar que a captura continua. No navegador usa
// MediaRecorder como antes.
export function Recorder({ onUploaded, entryId, autoStart }: RecorderProps) {
  const { notify } = useToast();
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  /** 0..1 do envio; o botao mostra o numero em vez de um "Enviando..." cego. */
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const nativeRef = useRef(false);

  const stopTimer = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      stopTimer();
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      // Se sair da tela durante a gravacao nativa, descarta (igual ao navegador).
      if (nativeRef.current) {
        void DyariumRecorder.stop();
        nativeRef.current = false;
      }
    };
  }, []);

  const upload = async (file: File) => {
    setBusy(true);
    setProgress(0);
    setError("");
    const onDevice = deviceTranscriptionAvailable();
    try {
      const result = await uploadFile(
        file,
        (sent, total) => {
          if (!cancelledRef.current && total > 0) setProgress(sent / total);
        },
        entryId,
        { localTranscribe: onDevice },
      );
      // A transcricao no aparelho nao segura a tela: a nota ja pode ser aberta.
      if (onDevice) {
        void transcribeUploadedOnDevice(result.entry_id).then((outcome) => {
          if (outcome.outcome === "queued") {
            notify("Transcrição no aparelho falhou; enviada ao servidor", "error");
          } else if (outcome.outcome === "failed") {
            notify(outcome.error?.message ?? "Não foi possível transcrever", "error");
          }
        });
      }
      if (!cancelledRef.current) {
        onUploaded(result.entry_id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "falha ao enviar a gravacao");
    } finally {
      setBusy(false);
    }
  };

  const finish = async (mimeType: string) => {
    const blob = new Blob(chunksRef.current, { type: mimeType || "audio/webm" });
    const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm";
    const file = new File([blob], `gravacao.${ext}`, { type: mimeType || "audio/webm" });
    await upload(file);
  };

  const finishNative = async () => {
    try {
      const res = await DyariumRecorder.stop();
      if (!res.path) throw new Error("gravacao sem arquivo");
      const { data } = await Filesystem.readFile({ path: res.path, directory: Directory.Data });
      const bytes = Uint8Array.from(atob(data as string), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: "audio/wav" });
      const file = new File([blob], "gravacao.wav", { type: "audio/wav" });
      await upload(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "falha ao salvar a gravacao");
      setBusy(false);
    }
  };

  const start = async () => {
    setError("");
    const quality = readRecordingQuality();
    if (Capacitor.isNativePlatform()) {
      try {
        const res = await DyariumRecorder.start(recordingOptions(quality));
        if (res.value) {
          nativeRef.current = true;
          hapticTap();
          setSeconds(0);
          setRecording(true);
          timerRef.current = window.setInterval(() => setSeconds((value) => value + 1), 1000);
        }
      } catch {
        setError("Não foi possível acessar o microfone.");
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: quality.sampleRate, channelCount: quality.channels },
      });
      if (cancelledRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const recorder = new MediaRecorder(stream, { audioBitsPerSecond: quality.bitrate });
      streamRef.current = stream;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (!cancelledRef.current) {
          void finish(recorder.mimeType);
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    } catch {
      setError("Não foi possível acessar o microfone.");
    }
  };

  const stop = () => {
    if (nativeRef.current) {
      nativeRef.current = false;
      hapticTap();
      void finishNative();
    } else {
      recorderRef.current?.stop();
    }
    stopTimer();
    setRecording(false);
  };

  // Um toque no dock do app ja grava: inicia sozinho ao montar quando autoStart.
  // (O pedido de permissao acontece dentro de start: no app via plugin nativo,
  // no navegador via getUserMedia.)
  useEffect(() => {
    if (autoStart) void start();
  }, [autoStart]);

  if (recording) {
    return (
      <div className="recorder recorder--live">
        <span className="recorder-dot" aria-hidden="true" />
        <span className="recorder-time">{formatDuration(seconds)}</span>
        <button type="button" className="recorder-stop" onClick={stop}>
          Parar
        </button>
      </div>
    );
  }

  return (
    <div className="recorder">
      <button type="button" className="recorder-start" onClick={() => void start()} disabled={busy}>
        <MicIcon size={16} />
        {busy ? `Enviando ${Math.round(progress * 100)}%` : "Gravar"}
      </button>
      {error && <span className="error">{error}</span>}
    </div>
  );
}

export default Recorder;
