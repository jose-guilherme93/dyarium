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
      if (!next) return;
      setAvailable(next);
      setDismissed(null);
      setPhase((current) =>
        current === 'downloading' || current === 'verifying' ? current : 'available',
      );
    } catch {
      // Sem rede ou manifesto quebrado: nenhum banner, o app segue.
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
    try {
      if (apkUri) {
        const info = await inspectDownloadedApk(apkUri, available);
        if (info.versionCode === available.versionCode) {
          const result = await installDownloadedApk(apkUri);
          setPhase(result === 'permission' ? 'permission' : 'ready');
          return;
        }
      }
      setPhase('downloading');
      setProgress(0);
      const uri = await downloadNativeApk(available, setProgress);
      // O hash de um APK grande leva alguns segundos; sem esta etapa o banner
      // ficava parado em "Baixando 100%".
      setPhase('verifying');
      await inspectDownloadedApk(uri, available);
      setApkUri(uri);
      const result = await installDownloadedApk(uri);
      setPhase(result === 'permission' ? 'permission' : 'ready');
    } catch {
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
