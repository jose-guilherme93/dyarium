/**
 * Estado da tela do Drive: sessao do Google + sincronizacao do cofre.
 *
 * A tela nao fala com o Google nem com o Drive; ela so le este estado. A
 * sessao e opcional: sem client id, `configured` falso e a tela mostra o
 * caminho indisponivel; sem conta, o app continua inteiro no aparelho.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type { VaultRestoreCounts, VaultStage, VaultSummary } from '@/services/driveVault';
import {
  lastVaultFailure,
  openDriveVault,
  readVaultSummary,
  VaultSyncError,
} from '@/services/driveVault';
import { vaultErrorDetail, vaultErrorText } from '@/core/vaultError';
import {
  connectDrive,
  driveProfile,
  driveSessionState,
  expireDriveSession,
  loadDriveSession,
  onDriveSessionChange,
  type DriveSessionState,
  type GoogleProfile,
} from '@/services/driveAuth';
import { driveConfigured } from '@/services/driveConfig';
import { onDriveAutoSync, scheduleDriveSync } from '@/services/driveAutoSync';
import { DriveLeaveError, leaveDriveAccount } from '@/services/driveLeave';
import { useLibrary } from '@/state/LibraryContext';

export type DriveStage = 'auth' | VaultStage;

export interface DriveProgress {
  done: number;
  total: number;
}

export interface DriveValue {
  configured: boolean;
  status: DriveSessionState;
  busy: boolean;
  stage: DriveStage | null;
  progress: DriveProgress | null;
  summary: VaultSummary | null;
  profile: GoogleProfile | null;
  restored: VaultRestoreCounts | null;
  /** O Drive nao tinha `key.txt` e o cofre foi criado neste login. */
  created: boolean;
  /** O Drive tem outro cofre; a tela oferece usar o do Drive. */
  mismatch: boolean;
  error: string;
  /** Motivo tecnico da ultima falha do cofre (etapa + causa), para "detalhes". */
  errorDetail: string;
  connect(): Promise<void>;
  sync(): Promise<void>;
  adopt(): Promise<void>;
  disconnect(): Promise<void>;
  clearError(): void;
}

function describe(error: unknown): string {
  if (error instanceof VaultSyncError) return vaultErrorText(error.kind);
  const message = error instanceof Error ? error.message : '';
  if (/autorizou o Drive/i.test(message)) return 'Marque o Drive na tela do Google.';
  if (/cancelad|recusad/i.test(message)) return 'Login cancelado.';
  if (/janela|popup|respondeu/i.test(message)) return 'A janela do Google não abriu.';
  return 'Não foi possível conectar ao Drive.';
}

function describeLeave(code: DriveLeaveError['code']): string {
  switch (code) {
    case 'unsynced':
      return 'Reconecte e sincronize antes de sair.';
    case 'sync_failed':
      return 'Não foi possível enviar tudo ao Drive.';
    default:
      return 'Não foi possível apagar os dados da conta.';
  }
}

export function useDrive(): DriveValue {
  const { refresh, refreshNotebooks } = useLibrary();
  const [configured] = useState(() => driveConfigured());
  const [status, setStatus] = useState<DriveSessionState>(() => driveSessionState());
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<DriveStage | null>(null);
  const [progress, setProgress] = useState<DriveProgress | null>(null);
  const [summary, setSummary] = useState<VaultSummary | null>(null);
  const [profile, setProfile] = useState<GoogleProfile | null>(null);
  const [restored, setRestored] = useState<VaultRestoreCounts | null>(null);
  const [created, setCreated] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const [error, setError] = useState('');
  const [errorDetail, setErrorDetail] = useState('');
  const alive = useRef(true);
  const running = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    void readVaultSummary().then((cached) => {
      if (alive.current && cached) setSummary(cached);
    });
  }, []);

  useEffect(() => {
    void loadDriveSession().then(() => {
      if (!alive.current) return;
      setStatus(driveSessionState());
      setProfile(driveProfile());
      // O envio de abertura corre no layout raiz, antes desta tela montar; uma
      // leitura do banco aqui garante que as notas que chegaram do Drive
      // aparecem sem esperar o proximo ciclo.
      if (driveSessionState() === 'connected') {
        void refresh().catch(() => undefined);
        void refreshNotebooks().catch(() => undefined);
      }
    });
  }, [refresh, refreshNotebooks]);

  useEffect(
    () =>
      onDriveSessionChange(() => {
        if (alive.current) {
          setStatus(driveSessionState());
          setProfile(driveProfile());
        }
      }),
    [],
  );

  // Envio automatico (mudanca local e primeiro plano): o resumo e a lista
  // precisam refletir o que chegou do outro cliente.
  useEffect(
    () =>
      onDriveAutoSync((opened) => {
        if (!alive.current) return;
        setSummary(opened.summary);
        setStatus(driveSessionState());
        setProfile(driveProfile());
        if (opened.restored.notes > 0 || opened.restored.notebooks > 0) {
          void refresh().catch(() => undefined);
          void refreshNotebooks().catch(() => undefined);
        }
      }),
    [refresh, refreshNotebooks],
  );

  const run = useCallback(
    async (login: boolean, adoptRemote = false) => {
      if (busy || running.current) return;
      running.current = true;
      setBusy(true);
      setError('');
      setErrorDetail('');
      setMismatch(false);
      setRestored(null);
      setProgress(null);
      setStage(login ? 'auth' : 'reading');
      try {
        if (login) await connectDrive();
        const opened = await openDriveVault({
          // O login nao espera anexo nem o retrato subir: le, aplica os
          // metadados e volta. O envio automatico faz o resto em segundo plano.
          ...(login ? { push: false } : {}),
          ...(adoptRemote ? { adoptRemote: true } : {}),
          onStage: (next) => {
            if (alive.current) setStage(next);
          },
          onProgress: (next) => {
            if (alive.current) setProgress({ done: next.done, total: next.total });
          },
        });
        if (alive.current) {
          setSummary(opened.summary);
          setRestored(opened.restored);
          setCreated(opened.created);
          setMismatch(false);
          setStatus(driveSessionState());
          setProfile(driveProfile());
        }
        if (login) {
          // Depois do apply a fila do cofre esta livre: o auto-sync envia o
          // retrato e devolve o resumo atualizado a esta tela.
          scheduleDriveSync(false, 0);
        }
        await refresh();
        await refreshNotebooks();
      } catch (caught) {
        // Token recusado (vencido ou de escopo antigo): derruba o token local
        // para a tela oferecer "Entrar com Google" de novo, sem apagar nada.
        if (caught instanceof VaultSyncError && caught.kind === 'auth') {
          await expireDriveSession().catch(() => undefined);
        }
        if (alive.current) {
          const vaultError = caught instanceof VaultSyncError ? caught : null;
          setMismatch(vaultError?.kind === 'mismatch');
          setError(describe(caught));
          // Um erro de login nao herda o detalhe tecnico da ultima falha do cofre.
          setErrorDetail(vaultError ? vaultErrorDetail(lastVaultFailure()) : '');
          setStatus(driveSessionState());
          setProfile(driveProfile());
        }
      } finally {
        if (alive.current) {
          setBusy(false);
          setStage(null);
          setProgress(null);
        }
        running.current = false;
      }
    },
    [busy, refresh, refreshNotebooks],
  );

  const connect = useCallback(async () => {
    if (!configured) {
      setError('Google não configurado neste app.');
      return;
    }
    await run(true);
  }, [configured, run]);

  const sync = useCallback(async () => {
    await run(false);
  }, [run]);

  /** Confirmado pelo usuario: une o aparelho ao cofre que ja esta no Drive. */
  const adopt = useCallback(async () => {
    await run(false, true);
  }, [run]);

  const disconnect = useCallback(async () => {
    if (busy || running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    setErrorDetail('');
    setStage(null);
    setProgress(null);
    try {
      await leaveDriveAccount();
      setSummary(null);
      setProfile(null);
      setRestored(null);
      setCreated(false);
      setMismatch(false);
      // A conta saiu: a biblioteca local foi apagada. Reler o banco (agora
      // vazio) e o que deixa o app no modo local-first, sem tela de login.
      await refresh().catch(() => undefined);
      await refreshNotebooks().catch(() => undefined);
    } catch (caught) {
      setError(caught instanceof DriveLeaveError ? describeLeave(caught.code) : 'Não foi possível desconectar.');
    } finally {
      if (alive.current) {
        setStatus(driveSessionState());
        setBusy(false);
      }
      running.current = false;
    }
  }, [busy, refresh, refreshNotebooks]);

  const clearError = useCallback(() => {
    setError('');
    setErrorDetail('');
    setMismatch(false);
  }, []);

  return {
    configured,
    status,
    busy,
    stage,
    progress,
    summary,
    profile,
    restored,
    created,
    mismatch,
    error,
    errorDetail,
    connect,
    sync,
    adopt,
    disconnect,
    clearError,
  };
}
