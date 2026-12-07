/**
 * Repete a renovacao silenciosa enquanto a falha puder ser passageira.
 *
 * O Worker pode estar acordando (cold start) ou a rede pode piscar. Uma unica
 * falha deixava o rodape em "reconectar" mesmo com a conta valida. A sessao
 * apagada pelo Worker e diferente: aí a reconexao e acao do usuario.
 */
export interface RenewalOptions {
  attempts?: number;
  wait?: (milliseconds: number) => Promise<void>;
  /** Ja conectado por outro caminho (outra aba, retorno do login). */
  connected?: () => boolean;
  /** O Worker nao tem mais a sessao: parar de insistir. */
  sessionGone?: () => boolean;
}

function esperaPadrao(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

export async function renewWithRetry(
  renew: () => Promise<boolean>,
  options: RenewalOptions = {},
): Promise<boolean> {
  const attempts = Math.max(1, options.attempts ?? 4);
  const wait = options.wait ?? esperaPadrao;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (options.connected?.()) return true;
    if (await renew()) return true;
    if (options.sessionGone?.()) return false;
    if (attempt < attempts - 1) await wait(1000 * 2 ** attempt);
  }
  return false;
}
