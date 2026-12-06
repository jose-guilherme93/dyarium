/**
 * Politica de endereco do servidor.
 *
 * O aparelho aceita HTTP em claro porque o servidor do produto costuma viver
 * na rede local ou na tailnet, onde nao ha certificado. Essa permissao nao
 * pode valer para a internet: um host publico so entra por HTTPS.
 */

/** Host que pode ser alcançado por HTTP em claro. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return false;
  if (host === 'localhost' || host === '::1') return true;
  // Nome de maquina simples (LAN/mDNS) ou dominio local/tailnet.
  if (!host.includes('.') && !host.includes(':')) return true;
  if (host.endsWith('.local') || host.endsWith('.ts.net')) return true;

  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 169 && b === 254) ||
      // Tailscale/CGNAT: 100.64.0.0/10.
      (a === 100 && b >= 64 && b <= 127)
    );
  }

  // IPv6 ULA (fc00::/7) e link-local (fe80::/10).
  if (/^f[cd][0-9a-f]{2}:/i.test(host)) return true;
  if (/^fe[89ab][0-9a-f]:/i.test(host)) return true;
  return false;
}

/**
 * Normaliza o endereco digitado. Sem esquema assume HTTP, mas so aceita HTTP
 * para host local/tailnet; host publico precisa vir com HTTPS explicito.
 */
export function normalizeServerUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new Error('endereco vazio');
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error('endereco invalido');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('endereco invalido');
  }
  if (url.protocol === 'http:' && !isPrivateHost(url.hostname)) {
    throw new Error('host publico exige https');
  }
  return withScheme.replace(/\/+$/, '');
}
