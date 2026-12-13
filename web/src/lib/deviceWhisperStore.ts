/**
 * Marca do Whisper baixado no aparelho, para a tela de modelos lembrar do
 * download depois de recarregar. Fica fora do motor para o cofre local poder
 * ler sem importar o cliente do worker.
 */

export interface DeviceWhisperMark {
  id: string;
  revision: string;
}

const READY_KEY = "dyarium.device.whisper";

export function readDeviceWhisperMark(): DeviceWhisperMark | null {
  try {
    const raw = localStorage.getItem(READY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DeviceWhisperMark>;
    if (typeof parsed.id !== "string" || typeof parsed.revision !== "string") return null;
    return { id: parsed.id, revision: parsed.revision };
  } catch {
    return null;
  }
}

export function deviceWhisperReady(id: string, revision: string): boolean {
  const mark = readDeviceWhisperMark();
  return mark !== null && mark.id === id && mark.revision === revision;
}

export function markDeviceWhisperReady(id: string, revision: string): void {
  try {
    localStorage.setItem(READY_KEY, JSON.stringify({ id, revision } satisfies DeviceWhisperMark));
  } catch {
    // Sem storage a marca vale so nesta sessao; o cache do modelo continua.
  }
}
