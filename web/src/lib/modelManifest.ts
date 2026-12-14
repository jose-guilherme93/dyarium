/**
 * Prova de que os pesos de um modelo estao guardados neste navegador.
 *
 * A marca em `localStorage` diz "baixei uma vez"; ela nao sabe se o navegador
 * apagou os arquivos por quota ou despejo. O manifesto e escrito pelo cache a
 * cada arquivo que entra no IndexedDB, entao a tela so promete "no aparelho"
 * quando existe byte de verdade guardado.
 */

import { modelStoreGet, modelStoreSet } from "./modelStore";

export interface ModelManifest {
  /** Arquivos guardados (encoder, decoder, tokenizer...). */
  files: number;
  /** Soma dos bytes guardados. */
  bytes: number;
  /** Ultima gravacao, em ms. */
  at: number;
}

function key(scope: string): string {
  return `manifest|${scope}`;
}

/** Escopo dos pesos do Whisper de um repo numa revisao fixa. */
export function whisperScope(repo: string, revision: string): string {
  return `whisper|${repo}|${revision}`;
}

/** O manifesto guardado, ou null quando o navegador nao tem nada. */
export async function readModelManifest(scope: string): Promise<ModelManifest | null> {
  const raw = await modelStoreGet<ModelManifest>(key(scope));
  if (!raw || typeof raw !== "object") return null;
  const files = Number(raw.files);
  const bytes = Number(raw.bytes);
  if (!Number.isFinite(files) || !Number.isFinite(bytes) || bytes <= 0) return null;
  return { files, bytes, at: Number(raw.at) || 0 };
}

/** Soma um arquivo guardado ao manifesto do escopo. */
export async function recordModelFile(scope: string, bytes: number): Promise<void> {
  if (!(bytes > 0)) return;
  const current = await readModelManifest(scope);
  const next: ModelManifest = {
    files: (current?.files ?? 0) + 1,
    bytes: (current?.bytes ?? 0) + bytes,
    at: Date.now(),
  };
  await modelStoreSet(key(scope), next);
}

/** O navegador nao tem mais os pesos: a proxima gravacao recomeca a contagem. */
export async function clearModelManifest(scope: string): Promise<void> {
  await modelStoreSet(key(scope), null);
}
