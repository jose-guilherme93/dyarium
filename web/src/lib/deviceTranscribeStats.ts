/**
 * Contagem do que a transcricao no aparelho ja fez neste navegador: quantas
 * notas, quanto tempo de motor e quanto audio passou por ele. Serve a secao
 * Transcricao das configuracoes ("notas transcritas aqui" e "tempo medio").
 *
 * Nada de conteudo: so numeros. Fica no localStorage porque e preferencia de
 * exibicao, nao dado do cofre.
 */

export interface DeviceTranscribeStats {
  count: number;
  totalMs: number;
  totalAudioSeconds: number;
}

const KEY = "dyarium.device.transcribe.stats";
const ZERO: DeviceTranscribeStats = { count: 0, totalMs: 0, totalAudioSeconds: 0 };

function sane(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.min(value, Number.MAX_SAFE_INTEGER);
}

export function readDeviceTranscribeStats(): DeviceTranscribeStats {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...ZERO };
    const parsed = JSON.parse(raw) as Partial<Record<keyof DeviceTranscribeStats, unknown>>;
    const count = Math.floor(sane(parsed.count));
    return {
      count,
      totalMs: sane(parsed.totalMs),
      totalAudioSeconds: sane(parsed.totalAudioSeconds),
    };
  } catch {
    return { ...ZERO };
  }
}

function write(stats: DeviceTranscribeStats): DeviceTranscribeStats {
  try {
    localStorage.setItem(KEY, JSON.stringify(stats));
  } catch {
    // Sem storage a conta vale so para esta sessao; a tela mostra o que leu.
  }
  return stats;
}

/** Soma uma transcricao concluida. Medida invalida nao contamina o total. */
export function recordDeviceTranscription(input: {
  elapsedMs: number;
  audioSeconds: number;
}): DeviceTranscribeStats {
  const atual = readDeviceTranscribeStats();
  const proximo: DeviceTranscribeStats = {
    count: atual.count + 1,
    totalMs: Math.min(Number.MAX_SAFE_INTEGER, atual.totalMs + sane(input.elapsedMs)),
    totalAudioSeconds: Math.min(
      Number.MAX_SAFE_INTEGER,
      atual.totalAudioSeconds + sane(input.audioSeconds),
    ),
  };
  return write(proximo);
}

/**
 * Segundos de motor por minuto de audio ("1,8 s/min"). Sem audio medido nao ha
 * media: null em vez de zero, para a tela nao inventar um numero.
 */
export function averageSecondsPerAudioMinute(stats: DeviceTranscribeStats): number | null {
  if (stats.totalAudioSeconds <= 0) return null;
  return (stats.totalMs / 1000) / (stats.totalAudioSeconds / 60);
}

export function resetDeviceTranscribeStats(): DeviceTranscribeStats {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // sem storage nao ha o que limpar
  }
  return { ...ZERO };
}
