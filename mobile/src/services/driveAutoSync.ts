/**
 * Envio automatico do cofre: debounced depois de uma mudanca local e ao voltar
 * ao primeiro plano.
 *
 * O envio automatico nunca apaga e nunca substitui: ele le o retrato, aplica a
 * uniao e grava. Uma falha de rede ou uma sessao vencida so interrompe o envio;
 * o cache local fica intacto e o banner de sessao continua visivel.
 */

import { AppState } from 'react-native';

import { driveSessionState, loadDriveSession } from './driveAuth';
import { openDriveVault, type VaultOpenResult } from './driveVault';
import { onLocalChange } from './localChange';
import { backgroundPaused } from './noteVisibility';

/** Uma pausa curta para uma rajada de autosave virar um envio so. */
const DEBOUNCE_MS = 15_000;

/**
 * Rede de seguranca enquanto o app esta aberto. O envio por mudanca local ja
 * cobre o caso normal; cinco minutos garantem que uma nota criada num caminho
 * sem evento (retomada, banco restaurado) tambem chegue ao Drive.
 *
 * Sao poucas requisicoes por ciclo e o cofre so grava quando ha diferenca:
 * cabe com folga na cota gratuita da API do Drive.
 */
const PERIODIC_MS = 5 * 60_000;
/** Nota/mapa aberto: tenta de novo quando a tela livre voltar. */
const BUSY_RETRY_MS = 20_000;

type Listener = (result: VaultOpenResult) => void;

const listeners = new Set<Listener>();
let timer: ReturnType<typeof setTimeout> | null = null;
let current: Promise<void> | null = null;
let pending = false;
let pendingApply = false;
/** Mudanca local agendada: precisa subir, entao o retrato tem que ser lido. */
let pendingLocal = false;
let paused = false;
let started = false;
let periodic: ReturnType<typeof setInterval> | null = null;
let retryArmed = false;

/** Avisa quem mostra o resumo do Drive que um envio automatico terminou. */
export function onDriveAutoSync(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(result: VaultOpenResult): void {
  for (const listener of [...listeners]) {
    try {
      listener(result);
    } catch {
      // Um ouvinte quebrado nao derruba o envio.
    }
  }
}

function armRetry(): void {
  if (retryArmed) return;
  retryArmed = true;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    retryArmed = false;
    void drain();
  }, BUSY_RETRY_MS);
}

async function run(apply: boolean, local: boolean): Promise<void> {
  await loadDriveSession();
  if (driveSessionState() !== 'connected') {
    pending = false;
    return;
  }
  // Com nota/mapa aberto, o cofre inteiro nao pode baixar nem aplicar: so
  // espera a tela livre. A intencao (`pending`) continua guardada.
  if (backgroundPaused()) {
    armRetry();
    return;
  }
  pending = false;
  let result: VaultOpenResult;
  try {
    // Sem mudanca local, primeiro plano so revalida os metadados do Drive:
    // arquivos iguais nao baixam a biblioteca inteira. Num envio local, se os
    // metadados tambem nao mudaram, sobe a uniao sem baixar o retrato.
    result = await openDriveVault({
      apply,
      skipUnchanged: apply && !local,
      reuseRemoteIfUnchanged: true,
    });
  } catch {
    // Sessao vencida ja atualizou o estado do Drive; falha de rede espera a
    // proxima mudanca. Nada e apagado e o cache local continua valendo.
    return;
  }
  if (result.unchanged) return;
  notify(result);
}

async function drain(): Promise<void> {
  if (current) return current;
  if (backgroundPaused()) {
    if (pending) armRetry();
    return Promise.resolve();
  }
  const apply = pendingApply;
  const local = pendingLocal;
  pendingApply = false;
  pendingLocal = false;
  current = (async () => {
    if (pending) await run(apply, local);
  })().finally(() => {
    current = null;
    if (pending && !paused && !retryArmed) void drain();
  });
  return current;
}

/** Agenda um envio. `apply` tambem aplica o retrato remoto (boot/primeiro plano). */
export function scheduleDriveSync(apply = false, delay = DEBOUNCE_MS): void {
  if (paused) return;
  pending = true;
  pendingApply = pendingApply || apply;
  if (!apply) pendingLocal = true;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    // Um agendamento normal cancela um retry de tela ocupada; sem isto a
    // flag ficaria presa e o cofre nunca voltaria a tentar.
    retryArmed = false;
    void drain();
  }, delay);
}

function cancelTimer(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

/** Para o envio automatico enquanto a conta esta sendo encerrada. */
export async function pauseDriveAutoSync(): Promise<void> {
  paused = true;
  cancelTimer();
  if (current) await current.catch(() => undefined);
}

export function resumeDriveAutoSync(): void {
  paused = false;
}

/**
 * Liga o sinal local e o retorno ao primeiro plano. Chamar mais de uma vez e
 * inofensivo; o app chama no layout raiz.
 */
export function startDriveAutoSync(): () => void {
  if (started) return () => undefined;
  started = true;
  const offLocal = onLocalChange(() => scheduleDriveSync(false));

  const stopPeriodic = () => {
    if (periodic) {
      clearInterval(periodic);
      periodic = null;
    }
  };
  const startPeriodic = () => {
    if (periodic) return;
    periodic = setInterval(() => scheduleDriveSync(true, 0), PERIODIC_MS);
  };
  const activate = () => {
    startPeriodic();
    scheduleDriveSync(true, 0);
  };

  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') activate();
    else stopPeriodic();
  });
  if (AppState.currentState === 'active') activate();
  return () => {
    offLocal();
    subscription.remove();
    stopPeriodic();
    cancelTimer();
    started = false;
  };
}
