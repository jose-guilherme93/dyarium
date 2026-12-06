/**
 * Qual sessao interrompida pode adotar o arquivo vivo do gravador.
 *
 * O expo-audio mantem um unico arquivo fora do diretorio da sessao. Depois de
 * um crash, esse arquivo pertence a sessao que estava gravando; com varias
 * sessoes interrompidas, ele e o da mais recente. Sem essa checagem, recuperar
 * uma sessao antiga moveria o audio da mais nova para ela.
 */

import type { Recording } from './types';

type PendingSession = Pick<Recording, 'id' | 'status' | 'updatedAt' | 'recordedAt'>;

/** A sessao e a mais recente entre as interrompidas? */
export function ownsLiveRecorderFile(
  id: string,
  recordings: readonly PendingSession[],
): boolean {
  const pending = recordings.filter((recording) => recording.status === 'interrupted');
  if (!pending.some((recording) => recording.id === id)) return false;
  let latest = pending[0];
  for (const candidate of pending) {
    if (candidate.id === latest.id) continue;
    // `updatedAt` e o relogio da ultima escrita; `recordedAt` e o id desempatam
    // sessoes criadas no mesmo instante.
    const newer =
      candidate.updatedAt > latest.updatedAt ||
      (candidate.updatedAt === latest.updatedAt &&
        (candidate.recordedAt > latest.recordedAt ||
          (candidate.recordedAt === latest.recordedAt && candidate.id > latest.id)));
    if (newer) latest = candidate;
  }
  return latest.id === id;
}
