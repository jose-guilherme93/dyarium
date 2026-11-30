/**
 * Endereco do backend minimo do site (Worker) para o que o navegador nao pode
 * chamar direto.
 *
 * A chamada a provedor de IA esbarra em CORS: o provedor nao devolve
 * `Access-Control-Allow-Origin` e o navegador descarta a resposta antes do
 * JavaScript. O Worker (mesmo host configurado para o painel) repassa a
 * chamada; sem ele, o cliente chama o provedor direto — o que funciona no app
 * e no self-hosted, e falha no site publicado.
 */
export function aiProxyBase(): string {
  return ((import.meta.env.VITE_ADMIN_API as string | undefined) ?? "").trim().replace(/\/+$/, "");
}

export interface ProxyRequest {
  url: string;
  headers: Record<string, string>;
}

/** `POST` de chat: direto no provedor, ou pelo proxy com o host da base. */
export function chatRequest(baseUrl: string): ProxyRequest {
  const base = baseUrl.trim().replace(/\/+$/, "");
  const proxy = aiProxyBase();
  if (!proxy) return { url: `${base}/chat/completions`, headers: {} };
  return { url: `${proxy}/ai/chat`, headers: { "X-Provider-Base": base } };
}

/** `POST` de transcricao: a URL ja traz os parametros que o provedor le. */
export function transcribeRequest(endpoint: string): ProxyRequest {
  const proxy = aiProxyBase();
  if (!proxy) return { url: endpoint, headers: {} };
  const parametros = new URL(endpoint).searchParams.toString();
  return {
    url: `${proxy}/ai/transcribe${parametros ? `?${parametros}` : ""}`,
    headers: {},
  };
}
