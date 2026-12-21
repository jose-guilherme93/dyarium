/**
 * O minimo do editor que a remocao precisa. O BlockNote raso nao tem audio
 * quando a nota nunca passou pelo dashboard, entao a funcao e pura o bastante
 * para ser testada sem montar a interface.
 */
/**
 * Remove do documento os blocos de audio do anexo. Devolve `true` quando havia
 * algum: quem chama usa isso para saber se o marcador tambem saiu do markdown.
 */
export function removeAudioBlocks<T extends { type: string; props: object }>(
  editor: {
    document: T[];
    removeBlocks: (blocks: T[]) => void;
  },
  attachmentId: string,
): boolean {
  const doomed = editor.document.filter(
    (block) =>
      block.type === "audio" &&
      (block.props as { attachmentId?: string }).attachmentId === attachmentId,
  );
  if (doomed.length === 0) {
    return false;
  }
  editor.removeBlocks(doomed);
  return true;
}

/** O que o bloco de audio do corpo mostra para um id de anexo. */
export type AudioViewState =
  /** O audio esta na ficha da nota: o card completo (transporte, transcricao) desenha. */
  | { kind: "known" }
  /** Id de anexo de verdade que a ficha nao trouxe: vale tentar baixar o byte. */
  | { kind: "orphan"; id: string }
  /** `local:<arquivo>` cru do aparelho: nunca virou anexo, nao ha o que baixar. */
  | { kind: "unsent"; ref: string }
  /** Bloco sem id: nao ha anexo nenhum para buscar. */
  | { kind: "empty" };

/**
 * Decide o que desenhar para o audio do corpo.
 *
 * O caso "orphan" e o que nao pode virar espera eterna: um id que nao esta em
 * `entry.audios` (login rapido, nota restaurada de outro cliente) precisa montar
 * o player mesmo assim, porque e o player quem pede o byte ao cofre e mostra o
 * erro com "tentar de novo" quando ele nao vem. Tratar `local:` como id de
 * anexo criava um bloco morto que nunca carregava.
 */
export function audioViewState(
  attachmentId: string,
  known: { has: (id: string) => boolean },
): AudioViewState {
  const id = attachmentId.trim();
  if (id === "") return { kind: "empty" };
  if (id.startsWith("local:")) return { kind: "unsent", ref: id };
  if (known.has(id)) return { kind: "known" };
  return { kind: "orphan", id };
}
