// Qualidade da gravacao: a escolha do dono vale no aparelho (plugin nativo do
// shell) e no navegador (MediaRecorder). O padrao e a qualidade alta de voz;
// a opcao leve existe para quem so quer transcrever e ocupa menos espaco.

export type RecordingQualityId = "leve" | "alta" | "maxima";

export interface RecordingQuality {
  id: RecordingQualityId;
  /** Rotulo de uma palavra no menu. */
  label: string;
  /** Linha curta: taxa e canais. */
  detail: string;
  /** Taxa pedida ao AudioRecord / getUserMedia. */
  sampleRate: number;
  channels: 1 | 2;
  /** Fonte nativa: microfone comum ou captura sem processamento. */
  source: "mic" | "unprocessed";
  /** Teto do MediaRecorder no navegador, em bits por segundo. */
  bitrate: number;
}

export const RECORDING_QUALITIES: RecordingQuality[] = [
  {
    id: "leve",
    label: "Leve",
    detail: "16 kHz - mono",
    sampleRate: 16000,
    channels: 1,
    source: "mic",
    bitrate: 64000,
  },
  {
    id: "alta",
    label: "Alta",
    detail: "48 kHz - mono",
    sampleRate: 48000,
    channels: 1,
    source: "mic",
    bitrate: 128000,
  },
  {
    id: "maxima",
    label: "Máxima",
    detail: "48 kHz - estéreo",
    sampleRate: 48000,
    channels: 2,
    source: "unprocessed",
    bitrate: 256000,
  },
];

const KEY = "dyarium.recordingQuality";
const DEFAULT: RecordingQualityId = "alta";

function find(id: string | null): RecordingQuality | undefined {
  return RECORDING_QUALITIES.find((quality) => quality.id === id);
}

/** Qualidade escolhida; sem escolha (ou escolha invalida), a alta. */
export function readRecordingQuality(): RecordingQuality {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    // sem armazenamento: fica o padrao
  }
  return find(saved) ?? find(DEFAULT) ?? RECORDING_QUALITIES[1]!;
}

export function writeRecordingQuality(id: RecordingQualityId): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // sem armazenamento: a escolha vale so nesta tela
  }
}

/** Opcao que o plugin nativo recebe (o WAV e escrito nessa taxa e canais). */
export interface RecordingOptions {
  sampleRate: number;
  channels: 1 | 2;
  source: "mic" | "unprocessed";
}

export function recordingOptions(quality: RecordingQuality): RecordingOptions {
  return {
    sampleRate: quality.sampleRate,
    channels: quality.channels,
    source: quality.source,
  };
}
