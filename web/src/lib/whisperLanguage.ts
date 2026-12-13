/**
 * O nome do idioma que o motor do Whisper entende.
 *
 * O transformers.js espera o nome ("portuguese"), e as configuracoes guardam o
 * codigo ("pt"). Sem esta traducao o worker ignorava a escolha e transcrevia
 * tudo como portugues. O mesmo vale para a transcricao no aparelho.
 */

const WHISPER_LANGUAGE_NAMES: Record<string, string> = {
  pt: "portuguese",
  en: "english",
  es: "spanish",
  fr: "french",
  de: "german",
  it: "italian",
  ja: "japanese",
  zh: "chinese",
  ru: "russian",
  ar: "arabic",
  hi: "hindi",
};

/** Nome do idioma para o motor; `undefined` deixa o Whisper detectar sozinho. */
export function whisperLanguageName(code: string | undefined): string | undefined {
  const key = (code ?? "").trim().toLowerCase();
  if (!key) return undefined;
  return WHISPER_LANGUAGE_NAMES[key] ?? key;
}
