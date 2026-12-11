/**
 * Manifesto da atualizacao nativa (APK).
 *
 * O app nao baixa um APK por link manual: ele le este manifesto num canal
 * estavel, compara o versionCode e so entao baixa e instala. O manifesto nao e
 * fonte de confianca para a assinatura; o modulo nativo confere o pacote e a
 * assinatura do APK contra o app instalado antes de abrir o instalador.
 */

export interface NativeUpdate {
  version: string;
  versionCode: number;
  runtimeVersion?: string;
  apkUrl: string;
  sha256: string;
  size?: number;
}

/** Teto do APK; o download e em arquivo, mas nao pode encher o disco. */
export const MAX_APK_BYTES = 300 * 1024 * 1024;
/** Manifesto pequeno: qualquer coisa maior e lixo ou ataque. */
export const MAX_MANIFEST_BYTES = 64 * 1024;

/**
 * Canal estavel da atualizacao nativa. A release `mobile-latest` e atualizada
 * com o APK e este JSON a cada versao; a URL nao muda.
 */
export const NATIVE_UPDATE_URL =
  'https://github.com/jose-guilherme93/dyarium/releases/download/mobile-latest/update.json';

/**
 * Canal do dev client. Rodando pelo Metro o app nao herda as variaveis do
 * perfil do EAS, entao o canal nao pode depender delas: `__DEV__` e o sinal
 * estavel de que este e o app de desenvolvimento.
 */
export const DEV_NATIVE_UPDATE_URL =
  'https://github.com/jose-guilherme93/dyarium/releases/download/mobile-latest-dev/update.json';

const CONTROL = /[\u0000-\u001f\u007f]/;
const SHA256 = /^[a-f0-9]{64}$/i;

function invalid(): never {
  throw new Error('manifesto de atualizacao invalido');
}

/** URL do manifesto; aceita override de build apenas por HTTPS. */
export function nativeUpdateManifestUrl(
  override = process.env.EXPO_PUBLIC_NATIVE_UPDATE_URL,
  dev: boolean = __DEV__,
): string {
  const value = (override ?? '').trim();
  if (/^https:\/\//i.test(value)) return value;
  // Dev client se atualiza pelo canal de dev, como a producao faz no dela.
  return dev ? DEV_NATIVE_UPDATE_URL : NATIVE_UPDATE_URL;
}

export function parseNativeUpdate(text: string): NativeUpdate {
  if (typeof text !== 'string' || utf8Length(text) > MAX_MANIFEST_BYTES) invalid();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return invalid();
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) invalid();
  const item = raw as Record<string, unknown>;

  const version = typeof item.version === 'string' ? item.version.trim() : '';
  if (!version || version.length > 32 || CONTROL.test(version)) invalid();

  const versionCode = item.versionCode;
  if (
    typeof versionCode !== 'number' ||
    !Number.isInteger(versionCode) ||
    versionCode <= 0 ||
    versionCode > 2_147_483_647
  ) {
    invalid();
  }

  const apkUrl = typeof item.apkUrl === 'string' ? item.apkUrl.trim() : '';
  if (
    !/^https:\/\//i.test(apkUrl) ||
    apkUrl.length > 2048 ||
    CONTROL.test(apkUrl)
  ) {
    invalid();
  }

  const sha256 = typeof item.sha256 === 'string' ? item.sha256.trim().toLowerCase() : '';
  if (!SHA256.test(sha256)) invalid();

  const size = item.size;
  if (
    size !== undefined &&
    (typeof size !== 'number' ||
      !Number.isInteger(size) ||
      size <= 0 ||
      size > MAX_APK_BYTES)
  ) {
    invalid();
  }

  const runtimeVersion = item.runtimeVersion;
  if (
    runtimeVersion !== undefined &&
    (typeof runtimeVersion !== 'string' ||
      runtimeVersion.length > 32 ||
      CONTROL.test(runtimeVersion))
  ) {
    invalid();
  }

  return {
    version,
    versionCode,
    apkUrl,
    sha256,
    ...(size !== undefined ? { size } : {}),
    ...(runtimeVersion !== undefined ? { runtimeVersion } : {}),
  };
}

/** O manifesto so interessa quando o APK e mais novo que o app rodando. */
export function isNewerNativeUpdate(
  update: Pick<NativeUpdate, 'versionCode'>,
  currentVersionCode: number,
): boolean {
  return Number.isInteger(currentVersionCode) && update.versionCode > currentVersionCode;
}

/** UTF-8 sem depender de TextEncoder (o Hermes antigo nao tinha). */
function utf8Length(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      index += 1;
    } else bytes += 3;
  }
  return bytes;
}
