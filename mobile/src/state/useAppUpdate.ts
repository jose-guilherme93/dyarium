/**
 * Estado da atualizacao OTA para a interface.
 *
 * A procura roda depois do primeiro frame e quando o app volta ao primeiro
 * plano, no maximo a cada `UPDATE_CHECK_INTERVAL_MS`. O download acontece em
 * segundo plano; quando termina, a tela mostra o banner e o reinicio fica a
 * criterio do usuario (ou no proximo cold start, que ja abre a versao nova).
 */

import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import * as Updates from 'expo-updates';

import {
  downloadUpdate,
  FIRST_CHECK_DELAY_MS,
  restartWithUpdate,
  UPDATE_CHECK_INTERVAL_MS,
  updatesEnabled,
} from '@/services/updates';

export interface AppUpdate {
  /** `expo-updates` ativo neste binario (dev client e Expo Go ficam de fora). */
  enabled: boolean;
  /** Atualizacao baixada esperando reinicio. */
  ready: boolean;
  downloading: boolean;
  /** 0..1 enquanto baixa. */
  progress: number | null;
  restart(): Promise<void>;
  dismiss(): void;
  checkNow(): Promise<void>;
}

// Vive no modulo: a home remontar nao pode disparar outra procura.
let lastCheckAt = 0;
let inFlight = false;

export function useAppUpdate(): AppUpdate {
  const live = Updates.useUpdates();
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const enabled = updatesEnabled();

  const check = useCallback(async (force = false) => {
    if (!updatesEnabled() || inFlight) return;
    if (!force && Date.now() - lastCheckAt < UPDATE_CHECK_INTERVAL_MS) return;
    inFlight = true;
    lastCheckAt = Date.now();
    try {
      await downloadUpdate();
    } finally {
      inFlight = false;
    }
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setTimeout(() => void check(), FIRST_CHECK_DELAY_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [check, enabled]);

  const pendingId = live.downloadedUpdate?.updateId ?? null;
  // Um update novo depois de "depois" volta a pedir reinicio.
  const ready = enabled && live.isUpdatePending && pendingId !== dismissedId;

  const restart = useCallback(async () => {
    await restartWithUpdate();
  }, []);

  const dismiss = useCallback(() => {
    setDismissedId(pendingId);
  }, [pendingId]);

  const checkNow = useCallback(async () => {
    await check(true);
  }, [check]);

  return {
    enabled,
    ready,
    downloading: enabled && live.isDownloading,
    progress: live.isDownloading ? live.downloadProgress ?? null : null,
    restart,
    dismiss,
    checkNow,
  };
}

/** Reservado para teste: zera o intervalo entre procuras. */
export function resetUpdateThrottleForTests(): void {
  lastCheckAt = 0;
  inFlight = false;
}

