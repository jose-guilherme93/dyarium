/**
 * Capacidade do ambiente, sem dependencia de motor: evita ciclo entre o cofre,
 * a transcricao e o cliente do worker.
 *
 * O WebView do Android nao entrega cross-origin isolation. Sem ela o wasm do
 * ONNX nao abre a sessao do modelo maior e o Whisper cai para o tiny.
 */
export function constrainedWasm(): boolean {
  return typeof crossOriginIsolated !== "undefined" && !crossOriginIsolated;
}
