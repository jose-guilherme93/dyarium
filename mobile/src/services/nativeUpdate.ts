/**
 * Atualizacao nativa (APK) do app.
 *
 * O manifesto diz qual versao existe; o download vai para um arquivo no cache
 * (nunca para a memoria) e o modulo nativo confere pacote/assinatura antes de
 * abrir o instalador do Android.
 *
 * O SHA-256 do APK (180 MB) NAO e recalculado no JS: o hash em pedacos travava
 * o banner em "0%" ou "100%" por dezenas de segundos no celular. A assinatura
 * do APK (conferida no nativo) e o que impede um arquivo trocado; tamanho e
 * versao impedem download truncado ou de outra build.
 */

import { Directory, File, Paths } from 'expo-file-system';

import {
  isNewerNativeUpdate,
  MAX_APK_BYTES,
  nativeUpdateManifestUrl,
  parseNativeUpdate,
  type NativeUpdate,
} from '@/core/nativeUpdate';

import ApkInstaller, { type ApkInspection } from '../../modules/apk-installer';

const APK_DIR = 'apk-installer';
const MANIFEST_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

export function nativeUpdateSupported(): boolean {
  return ApkInstaller !== null;
}

function apkDirectory(): Directory {
  const dir = new Directory(Paths.cache, APK_DIR);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export function apkFileFor(versionCode: number): File {
  return new File(apkDirectory(), `dyarium-${versionCode}.apk`);
}

/**
 * Joga fora um APK baixado que nao passou na inspecao (arquivo corrompido ou
 * de outra build). Sem isto, a proxima tentativa reusava o mesmo arquivo pelo
 * tamanho e falhava de novo para sempre.
 */
export function discardDownloadedApk(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // arquivo preso: a proxima tentativa sobrescreve
  }
}

/** Le o manifesto e devolve so quando o APK e mais novo que o app. */
export async function fetchNativeUpdate(): Promise<NativeUpdate | null> {
  if (!ApkInstaller) return null;
  let currentVersionCode: number;
  try {
    currentVersionCode = await ApkInstaller.currentVersionCode();
  } catch {
    // Modulo nativo sem a funcao (build antigo): nao ha como comparar versao.
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MANIFEST_TIMEOUT_MS);
  try {
    const res = await fetch(nativeUpdateManifestUrl(), {
      headers: { 'Cache-Control': 'no-cache' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const text = await res.text();
    const update = parseNativeUpdate(text);
    return isNewerNativeUpdate(update, currentVersionCode) ? update : null;
  } catch {
    // Sem rede, manifesto invalido ou timeout: o app segue com a versao atual.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function apkMatches(file: File, update: NativeUpdate): Promise<boolean> {
  try {
    if (!file.exists || file.size <= 0 || file.size > MAX_APK_BYTES) return false;
    // Tamanho exato e a checagem barata; o hash de 180 MB no JS travava o
    // banner. O nativo ainda confere pacote, assinatura e versionCode.
    return update.size === undefined || file.size === update.size;
  } catch {
    return false;
  }
}

/**
 * Baixa e confere o APK. Reaproveita um arquivo ja baixado quando o hash bate,
 * para o toque em "Instalar" depois de permitir a origem nao baixar de novo.
 */
export async function downloadNativeApk(
  update: NativeUpdate,
  onProgress?: (ratio: number) => void,
): Promise<string> {
  const destination = apkFileFor(update.versionCode);
  if (await apkMatches(destination, update)) return destination.uri;
  try {
    if (destination.exists) destination.delete();
  } catch {
    // arquivo preso: o download idempotente sobrescreve
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const file = await File.downloadFileAsync(update.apkUrl, destination, {
      idempotent: true,
      signal: controller.signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        if (totalBytes <= 0) return;
        onProgress?.(Math.min(1, bytesWritten / totalBytes));
      },
    });
    if (
      file.size <= 0 ||
      file.size > MAX_APK_BYTES ||
      (update.size !== undefined && file.size !== update.size)
    ) {
      if (file.exists) file.delete();
      throw new Error('APK corrompido');
    }
    // Uma versao antiga baixada nao serve para nada e ocupa espaco.
    for (const entry of apkDirectory().list()) {
      if (entry.name !== destination.name && entry.name.endsWith('.apk')) {
        try {
          new File(entry.uri).delete();
        } catch {
          // arquivo em uso: fica para a proxima
        }
      }
    }
    return file.uri;
  } catch (error) {
    try {
      if (destination.exists) destination.delete();
    } catch {
      // sem permissao para limpar agora: a proxima tentativa cobre
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Confere pacote, assinatura e versao antes de qualquer intent de instalacao. */
export async function inspectDownloadedApk(
  uri: string,
  update: NativeUpdate,
): Promise<ApkInspection> {
  if (!ApkInstaller) throw new Error('instalador nativo indisponivel');
  const info = await ApkInstaller.inspect(uri);
  if (!info || !info.samePackage || !info.sameSigner) {
    throw new Error('APK de outro pacote ou assinatura');
  }
  if (info.versionCode !== update.versionCode) {
    throw new Error('versao do APK nao confere com o manifesto');
  }
  if (info.versionCode <= info.currentVersionCode) {
    throw new Error('APK nao e mais novo que o app');
  }
  return info;
}

/** Abre o instalador; `permission` quando falta liberar a origem desconhecida. */
export async function installDownloadedApk(uri: string): Promise<'started' | 'permission'> {
  if (!ApkInstaller) throw new Error('instalador nativo indisponivel');
  return (await ApkInstaller.install(uri)) ? 'started' : 'permission';
}

export async function canInstallApk(): Promise<boolean> {
  if (!ApkInstaller) return false;
  return ApkInstaller.canInstall();
}

export async function openInstallSettings(): Promise<void> {
  if (!ApkInstaller) return;
  await ApkInstaller.openInstallSettings();
}
