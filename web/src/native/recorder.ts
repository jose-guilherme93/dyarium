import { registerPlugin } from "@capacitor/core";

export interface RecordingResult {
  /** Caminho relativo a getFilesDir() (Directory.Data no Filesystem). */
  path: string;
  size: number;
  durationMs: number;
  sampleRate?: number;
}

export interface DyariumRecorderPlugin {
  start(): Promise<{ value: boolean }>;
  stop(): Promise<RecordingResult>;
  isRecording(): Promise<{ value: boolean }>;
}

// Registro do plugin nativo (shell/android). Em navegador comum a chamada nunca
// e feita: Capacitor.isNativePlatform() e falso e este proxy fica inerte.
const DyariumRecorder = registerPlugin<DyariumRecorderPlugin>("DyariumRecorder");

export default DyariumRecorder;
