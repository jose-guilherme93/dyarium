/**
 * Desenho da onda da gravacao.
 *
 * Separado do componente para o desenho poder ser testado como funcao pura.
 * A onda nasce no centro e cresce so para a esquerda: a amostra mais nova fica
 * no meio da area e as antigas se afastam para a esquerda, como uma fita que
 * sai do centro. O lado direito fica vazio de proposito.
 *
 * O componente entrega os niveis num `SharedValue` e um unico `Path` SVG e
 * redesenhado na thread de UI. Nao existe trabalho por quadro nem view por
 * barra: a cada amostra muda apenas o `d` do mesmo caminho.
 */

/** De quanto em quanto tempo o JS entrega o nivel do microfone. */
export const SAMPLE_MS = 50;
/** Altura minima de uma barra (fracao da altura maxima). */
export const MIN_LEVEL = 0.03;
/** Altura minima de uma barra, em dp: no silencio fica um traco visivel. */
export const MIN_BAR = 2.5;
/** Respiro entre as barras, em dp. */
export const BAR_GAP = 3;

function round(value: number): number {
  'worklet';
  return Math.round(value * 10) / 10;
}

/**
 * `d` do SVG com a fita espelhada, em dp.
 *
 * `levels` vai da amostra mais antiga (inicio) para a mais nova (fim). A mais
 * nova fica no centro horizontal e vertical; cada amostra anterior e desenhada
 * a uma distancia `Math.abs(index - center)` para a esquerda. O lado direito
 * nao e usado. A altura vem do nivel, entre `MIN_BAR` e `maxBar`.
 */
export function growingWavePath(
  levels: readonly number[],
  step: number,
  height: number,
  maxBar: number,
  width: number,
): string {
  'worklet';
  const middle = height / 2;
  const center = levels.length - 1;
  if (center < 0) return '';
  // O centro e o da area, nao o da fita: a primeira amostra nasce no meio e as
  // seguintes caminham para a esquerda.
  const centerX = width / 2;
  let path = '';
  for (let index = 0; index < levels.length; index += 1) {
    const distance = Math.abs(index - center);
    const bar = Math.max(MIN_BAR, Math.min(maxBar, levels[index] * maxBar));
    const half = bar / 2;
    path += `M${round(centerX - distance * step)} ${round(middle - half)}V${round(middle + half)}`;
  }
  return path;
}
