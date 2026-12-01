/**
 * Recupera a aba de um bundle velho.
 *
 * O Vite dispara `vite:preloadError` quando um chunk com hash sumiu depois de um
 * deploy: o `index.html` novo ja nao aponta para ele, mas a aba antiga ainda
 * tenta importar. Uma recarga unica busca o bundle certo. O intervalo evita
 * laco quando o erro persiste (servidor fora, cache quebrado): depois de uma
 * recarga que tambem falha, a proxima so acontece passada a janela.
 */

const RELOAD_KEY = "dyarium:preload-reload";
const WINDOW_MS = 10_000;

export interface PreloadRecoveryDeps {
  /** Quem entrega o evento; normalmente `window`. */
  target: Pick<EventTarget, "addEventListener">;
  /** Guarda o instante da ultima recarga; normalmente `sessionStorage`. */
  store: Pick<Storage, "getItem" | "setItem">;
  now: () => number;
  reload: () => void;
}

/** Instala a recuperacao: no maximo uma recarga por janela. */
export function installPreloadRecovery(deps: PreloadRecoveryDeps): void {
  deps.target.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    const at = deps.now();
    const stored = deps.store.getItem(RELOAD_KEY);
    const last = stored === null ? Number.NEGATIVE_INFINITY : Number(stored);
    if (at - last < WINDOW_MS) return;
    deps.store.setItem(RELOAD_KEY, String(at));
    deps.reload();
  });
}
