/**
 * Diagnostico anonimo do app.
 *
 * O Expo Insights ja esta no projeto e manda so o evento de abertura, agregado
 * e sem identidade; ele nao tem como ser desligado no aparelho. Para o que o
 * app precisa consertar em producao — erro com pilha, versao, modelo e sistema
 * — o Sentry e o caminho, e ele respeita a opcao "Enviar diagnostico".
 *
 * Nada de identidade: sem usuario, sem e-mail, sem token, sem conteudo de nota.
 * Sem DSN configurada, o SDK nao inicia e nada sai do aparelho.
 */

import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';
import { AppState } from 'react-native';

import { getAppFlag, setAppFlag } from './db';
import { installHttpMonitor, type HttpBurstReport } from './httpMonitor';
import { setCurrentRoute } from './routeStore';
import { markSpan, operationSnapshot } from './trace';

const FLAG = 'diagnostics.enabled';

let enabled = true;
let started = false;
/**
 * Ultima rota vista. Entra como tag em todo evento e span para o travamento
 * chegar com a tela onde aconteceu, mesmo quando a pilha nao aponta para ela.
 */
let route = '';

/**
 * Vigia de travamento da thread de JS.
 *
 * O SDK so mede quadro e stall em transacao amostrada, e o painel deste
 * projeto guarda spans, nao transacoes: sem este relogio, "o app congelou" nao
 * vira dado nenhum. Um timer de 500 ms que atrasa mais de 250 ms significa JS
 * ocupado — e o span diz ha quanto tempo e em que rota.
 */
const STALL_TICK_MS = 500;
const STALL_MIN_MS = 250;
/** Acima disto o travamento vira evento no Sentry, nao so span de trace. */
const STALL_ALERT_MS = 3_000;
/** Um aviso por rota a cada cinco minutos; o span continua registrando todos. */
const STALL_ALERT_COOLDOWN_MS = 5 * 60_000;
const stallAlertAt = new Map<string, number>();
/** Atraso maior que isto veio de segundo plano, nao de trabalho na tela. */
const STALL_BACKGROUND_MS = 10_000;
const STALL_BUDGET = 40;
let stallTimer: ReturnType<typeof setInterval> | null = null;
let stallSent = 0;

function stopStallMonitor(): void {
  if (!stallTimer) return;
  clearInterval(stallTimer);
  stallTimer = null;
}

function startStallMonitor(): void {
  if (stallTimer) return;
  let last = Date.now();
  stallTimer = setInterval(() => {
    const now = Date.now();
    const lag = now - last - STALL_TICK_MS;
    last = now;
    if (!enabled || lag < STALL_MIN_MS || lag > STALL_BACKGROUND_MS) return;
    if (AppState.currentState !== 'active') return;
    if (stallSent >= STALL_BUDGET) return;
    stallSent += 1;
    markSpan('js.stall', 'ui', now - lag, now, { ms: lag });
    // Um span so aparece para quem abre Performance. O travamento que o
    // usuario sente precisa chegar como problema, com a tela onde ocorreu.
    if (lag >= STALL_ALERT_MS) {
      const key = route || 'boot';
      const last = stallAlertAt.get(key) ?? 0;
      if (now - last < STALL_ALERT_COOLDOWN_MS) return;
      stallAlertAt.set(key, now);
      Sentry.captureMessage('thread de JS travada', {
        level: 'warning',
        tags: { rota: key },
        extra: { ms: Math.round(lag), operacoes: operationSnapshot() },
        fingerprint: ['js-stall', key],
      });
    }
  }, STALL_TICK_MS);
  // Em teste (Node) o timer nao pode segurar o processo; no aparelho e numero.
  (stallTimer as unknown as { unref?: () => void }).unref?.();
}

/**
 * Encerra o vigia de travamento. O app nao chama em producao; os testes usam
 * para nao deixar o intervalo vivo depois do teardown do Jest.
 */
export function stopDiagnostics(): void {
  stopStallMonitor();
}

function dsn(): string {
  const inline = (process.env.EXPO_PUBLIC_SENTRY_DSN ?? '').trim();
  if (inline) return inline;
  const extra = Constants.expoConfig?.extra as Record<string, unknown> | undefined;
  const value = extra?.sentryDsn;
  return typeof value === 'string' ? value.trim() : '';
}

/** Ha projeto Sentry configurado neste build? */
export function diagnosticsConfigured(): boolean {
  return dsn().length > 0;
}

/** Le a opcao salva, sem iniciar nada. */
export async function readDiagnosticsEnabled(): Promise<boolean> {
  const stored = await getAppFlag(FLAG).catch(() => null);
  enabled = stored !== '0';
  return enabled;
}

/** A opcao do usuario; aplicada no inicio do app e no toggle das opcoes. */
export async function initDiagnostics(): Promise<void> {
  await readDiagnosticsEnabled();
  const projectDsn = dsn();
  if (!enabled || !projectDsn || started) return;

  Sentry.init({
    dsn: projectDsn,
    // Erro de desenvolvimento nao se mistura com o de producao no painel.
    environment: __DEV__ ? 'development' : 'production',
    // Performance: amostra total. Um aparelho nao chega perto dos 5M de spans
    // do plano gratuito, e amostra parcial escondia justamente o travamento
    // raro que se quer investigar (o SDK ja mede stall de JS, inicio do app e
    // quadros lentos/congelados, mas so no trace amostrado).
    tracesSampleRate: 1,
    // Log tecnico do proprio SDK (nunca conteudo de nota).
    enableLogs: true,
    sendDefaultPii: false,
    // Trilha curta: so navegacao, que e o que localiza o travamento. Nada de
    // console, fetch, toque ou conteudo de nota.
    maxBreadcrumbs: 50,
    enableAutoSessionTracking: true,
    enableNativeCrashHandling: true,
    debug: false,
    beforeBreadcrumb(breadcrumb) {
      return breadcrumb.category === 'navigation' ? breadcrumb : null;
    },
    beforeSend(event) {
      if (!enabled) return null;
      // O evento nao carrega quem e o dono. request pode ter URL de anexo;
      // o detalhe util (stack, versao, aparelho) fica.
      if (event.user) delete event.user;
      if (event.request) delete event.request;
      return event;
    },
  });
  started = true;
  installHttpMonitor(reportHttpBurst);
  if (route) Sentry.setTag('rota', route);
  // O vigia comeeca depois do init: antes dele nao ha cliente para receber o
  // span, e medir travamento na abertura nao ajudaria (o boot ja tem marcos).
  startStallMonitor();
  Sentry.logger.info('diagnostico iniciado', {
    version: Constants.expoConfig?.version ?? '',
  });
}

/**
 * Rota atual no formato de padrao (`note/[id]`), nunca com o id: agrupa os
 * travamentos por tela sem mandar identificador de nota. Aplicada no inicio e
 * a cada navegacao.
 */
export function setDiagnosticsRoute(next: string): void {
  const value = next.trim();
  if (!value || value === route) return;
  route = value;
  setCurrentRoute(value);
  if (!started) return;
  Sentry.setTag('rota', value);
  Sentry.addBreadcrumb({ category: 'navigation', level: 'info', message: value });
  // Cada tela vira uma transacao: stall de JS e quadro congelado passam a ter
  // onde se prender, em vez de so existirem na abertura do app.
  Sentry.startIdleNavigationSpan({ name: value, op: 'navigation' });
}

/** Liga/desliga o envio. Desligar fecha o cliente desta execucao. */
export async function setDiagnosticsEnabled(next: boolean): Promise<void> {
  enabled = next;
  await setAppFlag(FLAG, next ? '1' : '0');
  if (!next) {
    started = false;
    stopStallMonitor();
    await Sentry.close().catch(() => undefined);
    return;
  }
  if (!started) await initDiagnostics();
}

export function diagnosticsEnabled(): boolean {
  return enabled;
}

/** Contexto de uma passada de transcricao que falhou. Sem id, texto ou audio. */
export interface TranscriptionFailureReport {
  engine: 'device' | 'online';
  reason: string;
  stage: 'decode' | 'model' | 'engine' | 'persist';
  audioMs: number;
  checkpointMs: number;
  elapsedMs: number;
}

/**
 * Reporta uma passada de transcricao que falhou.
 *
 * Sem isto, "nao foi possivel transcrever" so existia como atividade local e o
 * Sentry nao via o laco que travava o app. O evento leva so o motivo tecnico e
 * o ponto da passada; nunca nota, titulo nem audio.
 */
export function captureTranscriptionFailure(
  report: TranscriptionFailureReport,
  error: unknown,
): void {
  if (!started) return;
  const cause = error instanceof Error ? error : new Error('falha de transcricao');
  Sentry.withScope((scope) => {
    scope.setLevel('error');
    // Agrupa por motivo e motor: 200 falhas do mesmo audio sao um problema so.
    scope.setFingerprint(['transcricao', report.reason, report.engine]);
    scope.setTags({
      transcricao_motivo: report.reason,
      transcricao_motor: report.engine,
      transcricao_etapa: report.stage,
    });
    scope.setExtras({
      audio_ms: Math.round(report.audioMs),
      checkpoint_ms: Math.round(report.checkpointMs),
      passada_ms: Math.round(report.elapsedMs),
    });
    Sentry.captureException(cause);
  });
}

/**
 * Rajada de requisicoes: muitas chamadas ou uma resposta grande demais.
 *
 * E o unico jeito de "abrir uma nota de 5 KB virou 1,5 MB" aparecer no painel
 * como problema, com os caminhos que causaram. Sem query, sem id, sem corpo.
 */
export function reportHttpBurst(report: HttpBurstReport): void {
  if (!started) return;
  Sentry.withScope((scope) => {
    scope.setLevel('warning');
    scope.setFingerprint(['http-burst']);
    scope.setTag('rota', route || 'boot');
    scope.setExtras({
      requisicoes: report.count,
      bytes: report.bytes,
      janela_ms: report.windowMs,
      mais_lenta_ms: report.slowestMs,
      // Caminhos no mesmo campo dos outros numeros: `setContext` com nome
      // proprio nao apareceu no evento do RN.
      caminhos: report.paths
        .map((item) => `${item.count}x ${item.path} (${item.bytes} bytes)`)
        .join('; '),
    });
    Sentry.captureMessage('rajada de requisicoes', 'warning');
  });
}
