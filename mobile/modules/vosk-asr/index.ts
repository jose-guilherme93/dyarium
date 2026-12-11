/**
 * Vosk no aparelho (streaming, PCM 16 kHz mono).
 *
 * Sem o modulo nativo (build antigo), as funcoes ficam indisponiveis e o app
 * mantem o caminho antigo do whisper. Nunca quebra a tela por causa disso.
 */
import { requireOptionalNativeModule } from 'expo';

export interface VoskAcceptResult {
  final: string;
  partial: string;
  endpoint: boolean;
}

interface VoskAsrNativeModule {
  loadModel(path: string): Promise<boolean>;
  start(): Promise<boolean>;
  accept(bytes: Uint8Array): Promise<VoskAcceptResult>;
  finish(): Promise<string>;
  text(): Promise<string>;
  release(): void;
  extractModel(zipPath: string, targetPath: string): Promise<string>;
}

const native = requireOptionalNativeModule<VoskAsrNativeModule>('VoskAsr');

export function voskAsrAvailable(): boolean {
  return native != null;
}

export function loadVoskModel(path: string): Promise<boolean> {
  if (!native) return Promise.reject(new Error('vosk indisponivel'));
  return native.loadModel(path);
}

export function startVosk(): Promise<boolean> {
  if (!native) return Promise.reject(new Error('vosk indisponivel'));
  return native.start();
}

export function acceptVosk(bytes: Uint8Array): Promise<VoskAcceptResult> {
  if (!native) return Promise.reject(new Error('vosk indisponivel'));
  return native.accept(bytes);
}

export function finishVosk(): Promise<string> {
  if (!native) return Promise.reject(new Error('vosk indisponivel'));
  return native.finish();
}

export function releaseVosk(): void {
  native?.release();
}

export function extractVoskModel(zipPath: string, targetPath: string): Promise<string> {
  if (!native) return Promise.reject(new Error('vosk indisponivel'));
  return native.extractModel(zipPath, targetPath);
}
