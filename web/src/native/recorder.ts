import { registerPlugin } from "@capacitor/core";
import type { RecordingOptions } from "../lib/recordingQuality";

export interface RecordingResult {
  /** Caminho relativo a getFilesDir() (Directory.Data no Filesystem). */
  path: string;
  size: number;
  durationMs: number;
  sampleRate?: number;
  channels?: number;
}

export interface DyariumRecorderPlugin {
  /** Taxa, canais e fonte vem da qualidade escolhida em `recordingQuality`. */
  start(options?: RecordingOptions): Promise<{ value: boolean }>;
  stop(): Promise<RecordingResult>;
  isRecording(): Promise<{ value: boolean }>;
  pause(): Promise<{ paused: boolean }>;
  resume(): Promise<{ paused: boolean }>;
  getElapsed(): Promise<{ elapsedMs: number }>;
  /** Comeca a empurrar eventos "level" ({level, elapsedMs}) p/ JS a ~22fps. */
  startMeter(): Promise<void>;
  stopMeter(): Promise<void>;
  addListener(
    event: "level",
    cb: (data: { level: number; elapsedMs: number }) => void,
  ): Promise<{ remove: () => void }>;
}

// Registro do plugin nativo (shell/android). Em navegador comum a chamada nunca
// e feita: Capacitor.isNativePlatform() e falso e este proxy fica inerte.
const DyariumRecorder = registerPlugin<DyariumRecorderPlugin>("DyariumRecorder");

export default DyariumRecorder;
