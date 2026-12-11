/**
 * Estado da atualizacao nativa (APK) para a interface.
 *
 * A procura e leve: so baixa o manifesto. O APK grande so desce quando o
 * usuario toca em "Atualizar"; depois o instalador do Android e aberto com o
 * arquivo ja conferido.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { NativeUpdate } from '@/core/nativeUpdate';
import {
  canInstallApk,
  discardDownloadedApk,
  downloadNativeApk,
  fetchNativeUpdate,
  inspectDownloadedApk,
  installDownloadedApk,
  nativeUpdateSupported,
  openInstallSettings,
} from '@/services/nativeUpdate';

import { FIRST_CHECK_DELAY_MS, UPDATE_CHECK_INTERVAL_MS } from '@/services/updates';

export type NativeUpdatePhase =
  | 'idle'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'ready'
  | 'permission'
  | 'error';

export interface AppNativeUpdate {
  supported: boolean;
  phase: NativeUpdatePhase;
  version: string | null;
  /** 0..1 durante o download. */
  progress: number | null;
  /** Baixa (se preciso), confere e abre o instalador. */
  update(): Promise<void>;
  /** Reabre o instalador de um APK ja conferido. */
  install(): Promise<void>;
  openSettings(): Promise<void>;
  dismiss(): void;
  checkNow(): Promise<void>;
}

let lastCheckAt = 0;
let inFlight = false;

export function useNativeUpdate(): AppNativeUpdate {
  const supported = nativeUpdateSupported();
  const [phase, setPhase] = useState<NativeUpdatePhase>('idle');
  const [available, setAvailable] = useState<NativeUpdate | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [apkUri, setApkUri] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const busyRef = useRef(false);

  const check = useCallback(async (force = false) => {
    if (!supported || inFlight) return;
    if (!force && Date.now() - lastCheckAt < UPDATE_CHECK_INTERVAL_MS) return;
    inFlight = true;
    lastCheckAt = Date.now();
    try {
      const next = await fetchNativeUpdate();
      if (!next) {
        if (__DEV__) console.log('[update] nativo', { step: 'none' });
        return;
      }
      if (__DEV__) {
        console.log('[update] nativo', {
          step: 'available',
          version: next.version,
          versionCode: next.versionCode,
          size: next.size ?? null,
        });
      }
      setAvailable(next);
      setDismissed(null);
      setPhase((current) =>
        current === 'downloading' || current === 'verifying' ? current : 'available',
      );
    } catch (error) {
      // Sem rede ou manifesto quebrado: nenhum banner, o app segue.
      if (__DEV__) {
        console.log('[update] nativo', {
          step: 'check-error',
          reason: error instanceof Error ? error.message.slice(0, 100) : 'erro',
        });
      }
    } finally {
      inFlight = false;
    }
  }, [supported]);

  useEffect(() => {
    if (!supported) return undefined;
    const timer = setTimeout(() => void check(), FIRST_CHECK_DELAY_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void check();
      // Voltou do ajuste de "instalar apps desconhecidos": se liberou, o APK
      // ja baixado pode ir para o instalador com um toque.
      if (phase === 'permission' && apkUri) {
        void canInstallApk().then((allowed) => {
          if (allowed) setPhase('ready');
        });
      }
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [apkUri, check, phase, supported]);

  const install = useCallback(async () => {
    if (!apkUri || busyRef.current) return;
    busyRef.current = true;
    try {
      const result = await installDownloadedApk(apkUri);
      setPhase(result === 'permission' ? 'permission' : 'ready');
    } catch {
      setPhase('error');
    } finally {
      busyRef.current = false;
    }
  }, [apkUri]);

  const update = useCallback(async () => {
    if (!available || busyRef.current) return;
    busyRef.current = true;
    const started = Date.now();
    const log = (step: string, extra: Record<string, unknown> = {}) => {
      if (__DEV__) {
        console.log('[update] nativo', {
          step,
          versionCode: available.versionCode,
          ms: Date.now() - started,
          ...extra,
        });
      }
    };
    try {
      if (apkUri) {
        log('recheck');
        const info = await inspectDownloadedApk(apkUri, available);
        if (info.versionCode === available.versionCode) {
          log('install-existing');
          const result = await installDownloadedApk(apkUri);
          setPhase(result === 'permission' ? 'permission' : 'ready');
          return;
        }
      }
      setPhase('downloading');
      setProgress(0);
      log('download');
      const uri = await downloadNativeApk(available, setProgress);
      // Sem hash no JS: o nativo confere pacote/assinatura; o banner nao fica
      // parado em 100% hasheando 180 MB.
      setPhase('verifying');
      log('inspect');
      await inspectDownloadedApk(uri, available);
      setApkUri(uri);
      log('install');
      const result = await installDownloadedApk(uri);
      log('install-result', { result });
      setPhase(result === 'permission' ? 'permission' : 'ready');
    } catch (error) {
      log('error', {
        reason: error instanceof Error ? error.message.slice(0, 120) : 'erro',
      });
      // APK que nao passou na inspecao nao pode ser reusado pelo tamanho.
      if (apkUri) {
        discardDownloadedApk(apkUri);
        setApkUri(null);
      }
      setPhase('error');
    } finally {
      setProgress(null);
      busyRef.current = false;
    }
  }, [apkUri, available]);

  const openSettings = useCallback(async () => {
    await openInstallSettings();
    setPhase('permission');
  }, []);

  const dismiss = useCallback(() => {
    if (!available) return;
    setDismissed(available.versionCode);
    setPhase('idle');
  }, [available]);

  const checkNow = useCallback(async () => {
    await check(true);
  }, [check]);

  const hidden = dismissed !== null && available?.versionCode === dismissed;

  return {
    supported,
    phase: hidden ? 'idle' : phase,
    version: available?.version ?? null,
    progress,
    update,
    install,
    openSettings,
    dismiss,
    checkNow,
  };
}

/** Reservado para teste: zera o intervalo entre procuras. */
export function resetNativeUpdateThrottleForTests(): void {
  lastCheckAt = 0;
  inFlight = false;
}
