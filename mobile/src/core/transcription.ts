/**
 * Catalogo de modelos de transcricao local (whisper.cpp / ggml) e a escolha do
 * recomendado para o aparelho. Puro e testavel: nada de IO aqui.
 *
 * Os arquivos vem do repositorio ggerganov/whisper.cpp no Hugging Face e sao
 * baixados em runtime (nao entram no build).
 */

export type TranscriptionLanguage = 'pt' | 'auto';

export interface TranscriptionModelInfo {
  id: string;
  /** Nome curto mostrado na lista. */
  label: string;
  /** Arquivo ggml no repositorio do Hugging Face. */
  fileName: string;
  /** Tamanho exato em bytes; parcial cortado nao conta como instalado. */
  sizeBytes: number;
  /** SHA-256 do arquivo no Hugging Face, conferido depois do download. */
  sha256: string;
  /** Ordem do mais fraco ao mais forte. */
  rank: number;
}

const HF_BASE = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main';

/**
 * Do mais fraco (leve/rapido) ao mais forte (pesado/preciso).
 *
 * q5_1: no Redmi Note 10 Pro (Snapdragon 732G) nao existe Hexagon, entao o
 * modelo roda na CPU e a quantizacao menor (q5_1) e mais rapida que q8_0. Num
 * aparelho com NPU o q8_0 seria necessario; quando isso importar, o catalogo
 * passa a escolher por backend em vez de um arquivo unico.
 */
export const TRANSCRIPTION_MODELS: TranscriptionModelInfo[] = [
  {
    id: 'tiny',
    label: 'Tiny',
    fileName: 'ggml-tiny-q5_1.bin',
    sizeBytes: 32_152_673,
    sha256: '818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7',
    rank: 1,
  },
  {
    id: 'base',
    label: 'Base',
    fileName: 'ggml-base-q5_1.bin',
    sizeBytes: 59_707_625,
    sha256: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898',
    rank: 2,
  },
  {
    id: 'small',
    label: 'Small',
    fileName: 'ggml-small-q5_1.bin',
    sizeBytes: 190_085_487,
    sha256: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb',
    rank: 3,
  },
  {
    id: 'medium',
    label: 'Medium',
    fileName: 'ggml-medium-q5_0.bin',
    sizeBytes: 539_212_467,
    sha256: '19fea4b380c3a618ec4723c3eef2eb785ffba0d0538cf43f8f235e7b3b34220f',
    rank: 4,
  },
  {
    id: 'large',
    label: 'Large v3 Turbo',
    fileName: 'ggml-large-v3-turbo-q5_0.bin',
    sizeBytes: 574_041_195,
    sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
    rank: 5,
  },
];

export const DEFAULT_TRANSCRIPTION_MODEL = 'base';

/**
 * Porcentagem ja transcrita, a partir do checkpoint salvo. Serve para a lista e
 * para a nota continuarem mostrando o progresso real depois de reabrir o app
 * (o progresso ao vivo so existe enquanto o whisper esta rodando).
 */
export function checkpointPercent(recording: {
  durationMs?: number;
  transcriptCheckpointMs?: number;
}): number {
  const total = recording.durationMs ?? 0;
  const done = recording.transcriptCheckpointMs ?? 0;
  if (total <= 0 || done <= 0) return 0;
  return Math.min(100, Math.round((done / total) * 100));
}

export function modelById(id: string | undefined): TranscriptionModelInfo | undefined {
  return TRANSCRIPTION_MODELS.find((model) => model.id === id);
}

/** URL de download do modelo. */
export function modelUrl(model: TranscriptionModelInfo): string {
  return `${HF_BASE}/${model.fileName}`;
}

/**
 * Modelo recomendado para a RAM total do aparelho (bytes). Sem informacao,
 * recomenda um modelo leve (base).
 */
export function recommendModel(totalMemoryBytes: number | null | undefined): TranscriptionModelInfo {
  const gb = (totalMemoryBytes ?? 0) / 1024 ** 3;
  const id = gb >= 11 ? 'large' : gb >= 8 ? 'medium' : gb >= 6 ? 'small' : 'base';
  return modelById(id) ?? modelById(DEFAULT_TRANSCRIPTION_MODEL) ?? TRANSCRIPTION_MODELS[0];
}

export const TRANSCRIPTION_LANGUAGES: { value: TranscriptionLanguage; label: string }[] = [
  { value: 'pt', label: 'Português' },
  { value: 'auto', label: 'Detectar' },
];

/** Idioma a passar para o whisper (fixo pt ou deteccao automatica). */
export function whisperLanguage(language: TranscriptionLanguage | undefined): string {
  return language === 'auto' ? 'auto' : 'pt';
}

/**
 * Modelo que a proxima passada vai usar: o escolhido quando esta instalado,
 * senao o primeiro arquivo instalado. Sem arquivo, null — quem chama diz o que
 * falta em vez de tratar como "sem modelo" quando o disco tem um.
 */
export function pickInstalledModel(
  preferred: string | undefined,
  installed: readonly string[],
): TranscriptionModelInfo | null {
  const selected = modelById(preferred);
  if (selected && installed.includes(selected.id)) return selected;
  for (const info of TRANSCRIPTION_MODELS) {
    if (installed.includes(info.id)) return info;
  }
  return null;
}

/**
 * Sobra de audio curta demais para virar uma janela de transcricao. Tentar
 * transcrever os ultimos milissegundos travava a nota em "pendente" com o
 * checkpoint a 99%: o whisper nao devolve nada util e a passada nunca fecha.
 */
export const MIN_TRANSCRIBE_TAIL_MS = 500;

/** Ainda ha audio suficiente depois do checkpoint para uma janela? */
export function hasTranscribableTail(checkpointMs: number, durationMs: number): boolean {
  return durationMs - checkpointMs >= MIN_TRANSCRIBE_TAIL_MS;
}
