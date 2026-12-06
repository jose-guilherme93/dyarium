/**
 * Atualizacao do app por OTA (`expo-updates`).
 *
 * O app nao vai para loja: o bundle de JS e entregue pelo EAS Update e o
 * aparelho baixa sozinho. So o que muda codigo nativo (uma dependencia nova,
 * permissao, plugin) exige instalar o APK de novo — nesse caso o fingerprint do
 * runtime muda e o update e recusado de proposito, em vez de rodar JS novo
 * sobre um binario incompativel.
 *
 * Nada aqui guarda conteudo nem token: e so o estado da atualizacao.
 */

import * as Updates from 'expo-updates';

/** Espaco entre duas procuras automaticas com o app aberto. */
export const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;

/** Espera depois do primeiro frame: procurar update nao disputa a abertura. */
export const FIRST_CHECK_DELAY_MS = 3_000;

export interface RunningUpdate {
  id: string | null;
  channel: string | null;
  runtime: string | null;
  createdAt: Date | null;
  embedded: boolean;
}

export type DownloadOutcome = 'none' | 'ready' | 'error';

/** `expo-updates` so funciona em build de release com URL e runtimeVersion. */
export function updatesEnabled(): boolean {
  return Updates.isEnabled;
}

/** O que esta rodando agora (para diagnostico e para provar o update). */
export function runningUpdate(): RunningUpdate {
  return {
    id: Updates.updateId ?? null,
    channel: Updates.channel ?? null,
    runtime: Updates.runtimeVersion ?? null,
    createdAt: Updates.createdAt ?? null,
    embedded: Updates.isEmbeddedLaunch,
  };
}

/**
 * Procura e baixa a atualizacao, sem reiniciar.
 *
 * Nao lanca: erro de rede, servidor fora ou runtime que nao casa viram `error`
 * e a proxima tentativa acontece no ciclo seguinte. O app nunca deixa de abrir
 * por causa de update.
 */
export async function downloadUpdate(): Promise<DownloadOutcome> {
  if (!Updates.isEnabled) return 'none';
  try {
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable && !check.isRollBackToEmbedded) return 'none';
    const fetched = await Updates.fetchUpdateAsync();
    return fetched.isNew || fetched.isRollBackToEmbedded ? 'ready' : 'none';
  } catch {
    return 'error';
  }
}

/** Reinicia para a atualizacao ja baixada. */
export async function restartWithUpdate(): Promise<void> {
  if (!Updates.isEnabled) return;
  await Updates.reloadAsync();
}

/** Id curto para caber em uma linha de interface. */
export function shortUpdateId(id: string | null | undefined): string {
  const value = (id ?? '').trim();
  if (!value) return 'embutida';
  return value.slice(0, 8);
}
