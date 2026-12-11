/**
 * Transcricao no aparelho com whisper.rn (whisper.cpp).
 *
 * O app grava AAC em ADTS; o modulo nativo local decodifica para WAV 16 kHz mono
 * e o whisper transcreve o WAV. Modulos nativos tem `require` tardio e protegido
 * — no build atual eles nao existem, entao a transcricao local fica indisponivel
 * e o app segue usando o servidor, sem quebrar.
 *
 * O resultado e gravado no SQLite a cada trecho (origem `local`), entao o texto
 * aparece progressivamente na nota e sobrevive a fechar o app.
 */

import { perfLog } from '@/dev/perf';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { AppState } from 'react-native';

import { adtsFrameRange, bytesToMs, liveParagraphs, mergeLiveSegments } from '@/core/liveTranscript';
import { hasTranscribableTail, whisperLanguage } from '@/core/transcription';
import { displayTitle } from '@/core/title';
import { hasFinalTranscript, shouldAutoTranscribe, type Recording, type TranscriptSegment } from '@/core/types';

import { audioDecodeAvailable, decodeToWav } from '../../modules/audio-decode';
import {
  acceptVosk,
  finishVosk,
  loadVoskModel,
  releaseVosk,
  startVosk,
  voskAsrAvailable,
} from '../../modules/vosk-asr';
import {
  startForegroundTask,
  stopForegroundTask,
  updateForegroundTask,
} from '../../modules/foreground-task';
import { cancelActivity, failActivity, finishActivity, startActivity, updateActivity } from './activity';
import { captureTranscriptionFailure } from './diagnostics';
import { DeepgramError, transcribeDeepgramWindow } from './deepgram';
import { getRecording, listRecordings, upsertRecording } from './db';
import { newestRecorderFile } from './files';
import {
  acquireHeavyWork,
  microphoneHeld,
  registerEngineReleaser,
  registerTranscriptionPause,
  reserveEngine,
} from './heavyWork';
import { ensureNotificationPermission, notifyIfHidden } from './notifications';
import { emitRecording } from './uploaderLoop';
import { loadPrefs, loadProviderKey } from './secure';
import { resolveTranscriptionModel, modelFilePath } from './transcriptionModels';
import { voskModelPath } from './voskModel';
import { pushTranscript } from './transcriptSync';
import { transcribeRecordingOnServer } from './transcripts';
import {
  loadWhisper,
  localTranscriptionAvailable,
  transcriptionPlace,
  willTranscribeLocally,
  type WhisperContext,
  type WhisperModule,
  type WhisperSegment,
} from './whisper';
import { DEFAULT_DEEPGRAM_MODEL } from '@/core/providers';

export { localTranscriptionAvailable, willTranscribeLocally };

// O aparelho e pequeno: threads de whisper a mais saturam os nucleos e a
// interface trava enquanto a nota transcreve. A passada final roda sozinha
// (a gravacao ja terminou), entao pode usar quatro nucleos; o rascunho ao vivo
// continua com duas para nao disputar o aparelho com a captura.
const FINAL_THREADS = 4;
const LIVE_THREADS = 2;
/** Sem frame novo por este tempo, o tick morreu no nativo: encerra a previa. */
const LIVE_STALL_MS = 15_000;
/**
 * Intervalo minimo entre gravacoes parciais (evita re-render a cada trecho).
 * A nota aberta nao pode perder digitacao enquanto o texto progride: cada
 * gravacao atualiza a biblioteca e re-renderiza a tela, entao 3 s e o menor
 * intervalo que ainda parece progressivo sem atrapalhar quem escreve.
 */
const PERSIST_THROTTLE_MS = 3000;
/**
 * Tempo que o modelo do whisper fica quente depois de uma passada. Uma nota
 * seguinte (ou a proxima gravacao) aproveita o mesmo contexto e nao paga o
 * carregamento de novo. Tres minutos cobrem o intervalo entre notas sem
 * deixar o modelo residente para sempre em segundo plano.
 */
const CONTEXT_IDLE_RELEASE_MS = 180_000;

const contexts = new Map<string, WhisperContext>();
const running = new Set<string>();

// Progresso (0..100) por gravacao, em memoria: a UI acompanha sem gravar no banco.
const progressValues = new Map<string, number>();
const progressListeners = new Map<string, Set<(percent: number) => void>>();
const runningListeners = new Map<string, Set<(running: boolean) => void>>();
/** Pedido de parada por gravacao (a janela atual termina e o loop para). */
const cancelled = new Set<string>();

/**
 * Notas que o usuario parou nesta sessao. O boot nao tenta de novo sozinho:
 * uma transcricao lenta nao pode virar um laco a cada abertura. O botao
 * "Transcrever" limpa a marca e tenta na hora.
 */
const manualStops = new Set<string>();
/** Handle nativo da janela em andamento, para parar na hora quando possivel. */
const activeRuns = new Map<string, { stop: () => Promise<void> }>();
/** A notificacao de progresso esta na tela (o servico em primeiro plano roda). */
let foregroundOn = false;
let contextReleaseTimer: ReturnType<typeof setTimeout> | null = null;

function cancelContextRelease(): void {
  if (contextReleaseTimer) clearTimeout(contextReleaseTimer);
  contextReleaseTimer = null;
}

function scheduleContextRelease(): void {
  cancelContextRelease();
  contextReleaseTimer = setTimeout(() => {
    contextReleaseTimer = null;
    if (running.size > 0) return;
    void releaseTranscriptionContexts();
  }, CONTEXT_IDLE_RELEASE_MS);
}

/** Acompanha o progresso da transcricao de uma gravacao. */
export function subscribeTranscriptionProgress(
  id: string,
  listener: (percent: number) => void,
): () => void {
  const set = progressListeners.get(id) ?? new Set();
  set.add(listener);
  progressListeners.set(id, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) progressListeners.delete(id);
  };
}

export function transcriptionProgress(id: string): number {
  return progressValues.get(id) ?? 0;
}

/** A transcricao desta gravacao esta rodando agora? */
export function isTranscribing(id: string): boolean {
  return running.has(id);
}

/** Acompanha inicio/fim da transcricao (para o botao do card). */
export function subscribeTranscriptionRunning(
  id: string,
  listener: (running: boolean) => void,
): () => void {
  const set = runningListeners.get(id) ?? new Set();
  set.add(listener);
  runningListeners.set(id, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) runningListeners.delete(id);
  };
}

function setRunning(id: string, value: boolean): void {
  if (running.has(id) === value) return;
  if (value) running.add(id);
  else running.delete(id);
  runningListeners.get(id)?.forEach((listener) => listener(value));
}

/**
 * Grava a parada manual. Sem isto a marca vivia so na memoria e a proxima
 * abertura do app reabria a mesma nota — o laco que travava a digitacao.
 */
async function markTranscriptStopped(id: string): Promise<void> {
  try {
    const current = await getRecording(id);
    if (!current || hasFinalTranscript(current)) return;
    const updated: Recording = {
      ...current,
      transcriptStatus: 'failed',
      updatedAt: new Date().toISOString(),
    };
    await upsertRecording(updated);
    emitRecording(updated);
  } catch {
    // Sem banco agora: a marca em memoria ainda segura esta sessao.
  }
}

/**
 * Para a transcricao desta gravacao.
 *
 * O checkpoint ja gravado fica valido: a proxima execucao (manual ou em
 * segundo plano) retoma de onde parou. O botao do card usa isto para o usuario
 * nunca ficar preso a uma transcricao longa.
 */
export async function stopTranscription(
  id: string,
  options: { manual?: boolean } = {},
): Promise<void> {
  cancelled.add(id);
  // So a parada pedida pelo usuario marca a nota: uma pausa interna (watchdog,
  // analise) nao pode impedir a retomada no proximo boot.
  if (options.manual !== false) {
    manualStops.add(id);
    await markTranscriptStopped(id);
  }
  updateActivity(activityId(id), { detail: 'Parando após o trecho atual' });
  const run = activeRuns.get(id);
  if (!run) {
    setRunning(id, false);
    return;
  }
  // O nativo pode ignorar o pedido de parada; o botao nao pode continuar
  // dizendo "Transcrevendo" por causa disso.
  await Promise.race([
    run.stop().catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
  ]);
  setRunning(id, false);
}

// Analise/revisao pedida pelo usuario tem prioridade: a transcricao em curso
// para no fim desta janela (o checkpoint fica salvo) em vez de disputar CPU e
// memoria com o llama.
registerTranscriptionPause(() => {
  for (const id of [...running]) void stopTranscription(id, { manual: false });
});

registerEngineReleaser('whisper', releaseTranscriptionContexts);

/** Id estavel da atividade: parar/retomar a mesma nota nao cria duas linhas. */
function activityId(id: string): string {
  return `transcription:${id}`;
}

function setProgress(id: string, percent: number): void {
  const next = Math.max(0, Math.min(100, percent));
  const previous = progressValues.get(id);
  // O whisper reporta varias vezes por porcento. A tela inteira re-renderiza a
  // cada aviso; notificar so quando o inteiro muda evita jank durante a leitura.
  if (previous !== undefined && Math.floor(previous) === Math.floor(next)) return;
  progressValues.set(id, next);
  progressListeners.get(id)?.forEach((listener) => listener(next));
  updateActivity(activityId(id), { progress: next });
  if (foregroundOn) {
    // A barra de notificacoes e o unico lugar onde o progresso aparece com o
    // app em segundo plano; o texto acompanha a mesma porcentagem da nota.
    updateForegroundTask(
      'Transcrevendo',
      `${Math.round(next)}% concluído`,
      Math.round(next),
    );
  }
}

let releasingContexts: Promise<void> | null = null;
/** Pedido de liberacao que chegou com uma passada em andamento. */
let releaseRequested = false;
/** Modelo em uso pela passada atual; nunca e liberado debaixo do whisper. */
let activeModelId: string | null = null;

/** Libera os contextos do whisper (ao apagar/trocar de modelo ou por ociosidade). */
export function releaseTranscriptionContexts(): Promise<void> {
  cancelContextRelease();
  const active = activeModelId;
  // Nunca solta um contexto em uso: o modulo nativo nao sobrevive a isso. Ele
  // fica para o fim da passada, quando `releaseRequested` e aplicado.
  const keep = active ? contexts.get(active) : undefined;
  const loaded: WhisperContext[] = [];
  for (const [modelId, context] of contexts) {
    if (modelId !== active) loaded.push(context);
  }
  contexts.clear();
  if (keep && active) contexts.set(active, keep);
  if (keep) releaseRequested = true;
  if (loaded.length === 0) return releasingContexts ?? Promise.resolve();
  // Um novo carregamento espera a liberacao em andamento: dois modelos do
  // whisper residentes ao mesmo tempo tambem pesam.
  const task = (async () => {
    for (const context of loaded) {
      try {
        await context.release();
      } catch {
        // ja liberado
      }
    }
  })();
  releasingContexts = task;
  return task.finally(() => {
    if (releasingContexts === task) releasingContexts = null;
  });
}

async function getContext(
  whisper: WhisperModule,
  modelId: string,
  filePath: string,
): Promise<WhisperContext> {
  const existing = contexts.get(modelId);
  if (existing) {
    activeModelId = modelId;
    cancelContextRelease();
    return existing;
  }
  // Trocar de modelo nao pode deixar o anterior residente: no maximo um
  // contexto de whisper por vez. O modelo em uso so sai no fim da passada.
  if (contexts.size > 0) await releaseTranscriptionContexts();
  // O llama (analise/revisao) nao pode estar residente quando o whisper aloca o
  // modelo: os dois juntos bastam para o Android encerrar o processo.
  await reserveEngine('whisper');
  cancelContextRelease();
  // useGpu liga o acelerador quando o aparelho tem: NPU Hexagon nos Snapdragon
  // 8 Gen 1+ e Metal no iOS. Sem suporte, o modulo cai para a CPU e diz o
  // motivo em `reasonNoGPU` — nunca esconde a escolha.
  const context = await whisper.initWhisper({ filePath, useGpu: true });
  if (__DEV__) {
    console.log('[transcricao] backend', {
      model: modelId,
      gpu: context.gpu === true,
      reason: context.reasonNoGPU || null,
      threads: FINAL_THREADS,
    });
  }
  if (__DEV__) {
    perfLog('[perf] whisper.backend', {
      model: modelId,
      gpu: context.gpu === true,
      reason: context.reasonNoGPU || null,
    });
  }
  lastAcceleration = {
    gpu: context.gpu === true,
    reason: context.reasonNoGPU || '',
  };
  contexts.set(modelId, context);
  activeModelId = modelId;
  return context;
}

/** Ultimo backend aberto pelo motor (para a tela mostrar NPU/CPU). */
let lastAcceleration: { gpu: boolean; reason: string } | null = null;

export function transcriptionAcceleration(): { gpu: boolean; reason: string } | null {
  return lastAcceleration;
}

export interface TranscriptionPerf {
  audioMs: number;
  elapsedMs: number;
  /** Segundos de audio por segundo de processamento; >1 e mais rapido que o tempo real. */
  rtf: number;
  engine: 'device' | 'online';
}

/** Ultima passada medida (para a tela e para comparar modelos no aparelho). */
let lastPerf: TranscriptionPerf | null = null;

export function transcriptionPerf(): TranscriptionPerf | null {
  return lastPerf;
}

/*
 * Transcricao ao vivo.
 *
 * Nao abre um segundo microfone: a gravacao continua sendo o ADTS do
 * expo-audio. A cada janela o servico copia a cauda do arquivo (com alguns KB
 * de sobreposicao para o parser ADTS achar o sincronismo), decodifica para WAV
 * e transcreve so o trecho novo. O texto e gravado no SQLite e
 * o checkpoint avanca; a passada final, depois do stop, continua daqui.
 *
 * Pausar a gravacao encerra o ao vivo: o arquivo seguinte comeca em zero, e o
 * checkpoint da passada principal continua valendo para o audio ja transcrito.
 */
/** Menos que isto nao paga abrir o decoder e o motor (~6 s de fala). */
const LIVE_MIN_NEW_BYTES = 96_000;
const LIVE_OVERLAP_BYTES = 4_096;
const LIVE_WINDOW_TIMEOUT_MS = 90_000;
/** Vosk e leve: bloco de ~0,8 s ja devolve parcial com atraso de ~1 s. */
const VOSK_INTERVAL_MS = 800;
const VOSK_MIN_NEW_BYTES = 12_000;
/**
 * Depois disto o reconhecedor do Vosk e fechado e reaberto.
 *
 * O Kaldi acumula a fala inteira enquanto nao ha pausa: o custo do
 * `acceptWaveForm` cresce com a janela e, num monologo continuo, fica mais
 * lento que o tempo real (13 s para 9 s de audio no aparelho) — a previa
 * atrasava ate o watchdog encerrar. Fechar a cada 15 s mantem a janela curta;
 * o texto ja reconhecido e guardado antes de reabrir.
 */
const LIVE_VOSK_WINDOW_MS = 15_000;
/** O rascunho ao vivo nao precisa gravar no SQLite a cada bloco. */
const LIVE_PREVIEW_PERSIST_MS = 2_000;

interface LiveSession {
  timer: ReturnType<typeof setInterval> | null;
  stopped: boolean;
  busy: boolean;
  /** Vosk entrega parcial em ~1 s; sem ele, o whisper faz a previa lenta. */
  mode: 'vosk' | 'whisper';
  lastByte: number;
  /** Fim do audio ja transcrito pelo whisper, medido no WAV (sem drift). */
  nextMs: number;
  modelId: string;
  /** Texto fechado antes da janela atual do Vosk. */
  finalized: string;
  /** Endpoints da janela atual (o Vosk nativo acumula o mesmo texto). */
  windowText: string;
  /** Audio ja aceito nesta janela, em ms de PCM 16 kHz. */
  windowMs: number;
  partial: string;
  lastPersist: number;
  /** Tick em andamento e desde quando, para o watchdog da previa morta. */
  busySince?: number;
  ticks?: number;
  stopWindow?: () => Promise<void>;
}

const liveSessions = new Map<string, LiveSession>();
const liveParagraphValues = new Map<string, string[]>();
const liveParagraphListeners = new Map<string, Set<(paragraphs: string[]) => void>>();

/** Acompanha os paragrafos ao vivo de uma gravacao. */
export function subscribeLiveTranscript(
  id: string,
  listener: (paragraphs: string[]) => void,
): () => void {
  const set = liveParagraphListeners.get(id) ?? new Set();
  set.add(listener);
  liveParagraphListeners.set(id, set);
  listener(liveParagraphValues.get(id) ?? []);
  return () => {
    set.delete(listener);
    if (set.size === 0) liveParagraphListeners.delete(id);
  };
}

export function liveTranscriptParagraphs(id: string): string[] {
  return liveParagraphValues.get(id) ?? [];
}

function publishLive(id: string, paragraphs: string[]): void {
  liveParagraphValues.set(id, paragraphs);
  liveParagraphListeners.get(id)?.forEach((listener) => listener(paragraphs));
}

function livePath(id: string, extension: string): string {
  return new File(workDirectory(), `${id}.live.${extension}`).uri;
}

/** Copia um intervalo de bytes do arquivo em crescimento para um temporario. */
function copyRange(sourcePath: string, targetPath: string, from: number, to: number): void {
  const source = new File(sourcePath);
  const target = new File(targetPath);
  if (target.exists) target.delete();
  target.create({ intermediates: true, overwrite: true });
  const input = source.open(FileMode.ReadOnly);
  const output = target.open(FileMode.Append);
  try {
    input.offset = Math.max(0, from);
    let remaining = Math.max(0, to - from);
    while (remaining > 0) {
      const chunk = input.readBytes(Math.min(1 << 20, remaining));
      if (chunk.length === 0) break;
      output.writeBytes(chunk);
      remaining -= chunk.length;
    }
  } finally {
    input.close();
    output.close();
  }
}

/** Grava um trecho ja recortado num temporario (sem copiar de novo a origem). */
function writeBytesFile(targetPath: string, bytes: Uint8Array): void {
  const target = new File(targetPath);
  if (target.exists) target.delete();
  target.create({ intermediates: true, overwrite: true });
  const output = target.open(FileMode.Append);
  try {
    output.writeBytes(bytes);
  } finally {
    output.close();
  }
}

function joinSegmentsText(segments: readonly TranscriptSegment[]): string {
  return segments.map((segment) => segment.text).join(' ').trim();
}

/** Divide o rascunho em frases para o overlay animar por paragrafo. */
function previewParagraphs(text: string): string[] {
  const parts = text.match(/[^.!?]+[.!?]*/g) ?? [text];
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(-3);
}

async function liveTick(id: string): Promise<void> {
  const session = liveSessions.get(id);
  if (!session || session.stopped) return;
  if (session.busy) {
    // O nativo pode travar numa janela (decoder/codec). Sem este corte, a
    // previa ficava "viva" mas sem texto para sempre, e o stop esperava 60 s.
    const since = session.busySince ?? 0;
    if (since > 0 && Date.now() - since > LIVE_STALL_MS) {
      if (__DEV__) console.warn('[ao-vivo] travou', { id, ms: Date.now() - since });
      session.stopped = true;
      if (session.timer) clearInterval(session.timer);
      liveSessions.delete(id);
    }
    return;
  }
  session.busy = true;
  session.busySince = Date.now();
  const byte = session.lastByte;
  const startedAt = Date.now();
  try {
    if (session.mode === 'vosk') await voskTick(id, session, startedAt);
    else await whisperTick(id, session, startedAt);
  } catch (error) {
    // Ao vivo e opcional: uma janela que falha nao pode derrubar a gravacao.
    if (__DEV__) {
      console.warn('[ao-vivo] falhou', {
        id,
        mode: session.mode,
        byte,
        reason: error instanceof Error ? error.message.slice(0, 120) : 'erro',
      });
    }
  } finally {
    session.busy = false;
    session.busySince = 0;
  }
}

/**
 * Rascunho ao vivo no Vosk: blocos de ~1 s de PCM 16 kHz, parcial a cada bloco.
 * Nao toca no checkpoint do whisper: o texto final continua sendo transcrito
 * do zero depois do stop.
 */
async function voskTick(id: string, session: LiveSession, startedAt: number): Promise<void> {
  const file = newestRecorderFile();
  if (!file) return;
  const size = file.size ?? 0;
  if (size - session.lastByte < VOSK_MIN_NEW_BYTES) return;
  const from = session.lastByte;
  // O trecho novo e lido uma vez e aparado em fronteira de frame ADTS. Copiar
  // bytes crus a partir do ultimo tamanho deixava o primeiro frame pela metade:
  // o decoder nativo recebia lixo e a previa parava de avancar.
  const chunk = readBytesAt(file.uri, from, Math.max(0, size - from));
  const range = adtsFrameRange(chunk);
  if (range.end <= range.start) return;
  const aacPath = livePath(id, 'aac');
  const wavPath = livePath(id, 'wav');
  const copyAt = Date.now();
  writeBytesFile(aacPath, chunk.subarray(range.start, range.end));
  // Avanca antes de decodificar: uma janela ruim nao pode prender o ao vivo no
  // mesmo trecho para sempre.
  session.lastByte = from + range.end;
  await decodeToWav(aacPath, wavPath);
  const decodeMs = Date.now() - copyAt;
  const wav = readWholeFile(wavPath);
  const pcm = wav.length > WAV_HEADER_BYTES ? wav.slice(WAV_HEADER_BYTES) : new Uint8Array();
  if (pcm.length === 0) return;
  const acceptAt = Date.now();
  const result = await acceptVosk(pcm);
  const acceptMs = Date.now() - acceptAt;
  if (result.final) {
    session.windowText = [session.windowText, result.final].filter(Boolean).join(' ').trim();
  }
  session.partial = result.partial;
  // 16 kHz mono 16-bit = 32 bytes por ms.
  session.windowMs += pcm.length / 32;
  const preview = [session.finalized, session.windowText, session.partial]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (preview) {
    publishLive(id, previewParagraphs(preview));
    if (Date.now() - session.lastPersist >= LIVE_PREVIEW_PERSIST_MS) {
      session.lastPersist = Date.now();
      const current = await getRecording(id);
      if (current) {
        // Previa no banco para a nota abrir ja com texto; sem segments e sem
        // checkpoint, a passada final do whisper substitui tudo.
        await persist(current, {
          transcript: preview,
          transcriptStatus: 'pending',
          transcriptOrigin: 'local',
        });
      }
    }
  }
  // O Kaldi nao fecha a fala sozinho em monologo: a janela cresce e o accept
  // fica mais lento que o tempo real. Fecha e reabre mantendo o texto.
  if (session.windowMs >= LIVE_VOSK_WINDOW_MS) {
    const flushed = await finishVosk().catch(() => null);
    if (flushed && flushed.trim()) {
      session.finalized = [session.finalized, flushed.trim()].filter(Boolean).join(' ').trim();
    } else if (session.windowText) {
      // Sem final do nativo, o que ja tinha sido fechado nesta janela nao pode
      // sumir: entra como texto da janela mesmo sem a pontuacao do fim.
      session.finalized = [session.finalized, session.windowText].filter(Boolean).join(' ').trim();
    }
    session.windowText = '';
    session.partial = '';
    session.windowMs = 0;
    const restarted = await startVosk().catch(() => false);
    if (__DEV__) {
      console.log('[ao-vivo] janela fechada', { chars: flushed?.length ?? 0, restarted });
    }
    if (!restarted) {
      session.stopped = true;
      if (session.timer) clearInterval(session.timer);
      liveSessions.delete(id);
      return;
    }
  }
  session.ticks = (session.ticks ?? 0) + 1;
  if (__DEV__ && session.ticks % 10 === 1) {
    // Uma linha a cada ~8 s: mostra tamanho, recorte, decodificacao e Vosk sem
    // encher o Metro. Sem isso, a previa que para nao deixa rastro nenhum.
    console.log('[ao-vivo]', {
      size,
      from,
      bytes: range.end - range.start,
      pcmBytes: pcm.length,
      decodeMs,
      acceptMs,
      ms: Date.now() - startedAt,
    });
  }
  if (__DEV__) {
    const audioMs = Math.round(pcm.length / 32);
    const elapsedMs = Math.max(1, Date.now() - startedAt);
    perfLog('[perf] ao-vivo.vosk', {
      audioMs,
      decodeMs,
      acceptMs,
      elapsedMs,
      rtf: Number((audioMs / elapsedMs).toFixed(2)),
    });
  }
}

/** Previa lenta pelo whisper (fallback quando o Vosk nao esta instalado). */
async function whisperTick(id: string, session: LiveSession, startedAt: number): Promise<void> {
  const file = newestRecorderFile();
  if (!file) return;
  const size = file.size ?? 0;
  if (size - session.lastByte < LIVE_MIN_NEW_BYTES) return;
  const from = Math.max(0, session.lastByte - LIVE_OVERLAP_BYTES);
  const overlapMs = from > 0 ? bytesToMs(session.lastByte - from) : 0;
  const aacPath = livePath(id, 'aac');
  const wavPath = livePath(id, 'wav');
  const copyAt = Date.now();
  copyRange(file.uri, aacPath, from, size);
  await decodeToWav(aacPath, wavPath);
  const decodeMs = Date.now() - copyAt;
  const tailMs = wavDurationMs(wavPath);
  if (tailMs <= 0) return;
  const context = contexts.get(session.modelId);
  if (!context) return;
  const guard = stallGuard(LIVE_WINDOW_TIMEOUT_MS);
  const transcribeAt = Date.now();
  const { promise, stop } = context.transcribe(wavPath, {
    language: 'pt',
    // O ao vivo roda junto com a gravacao; duas threads acompanham melhor o
    // tempo real sem saturar os nucleos como quatro fariam.
    maxThreads: LIVE_THREADS,
  });
  session.stopWindow = stop;
  let result: Awaited<typeof promise>;
  try {
    result = await Promise.race([promise, guard.promise]);
  } finally {
    guard.clear();
    session.stopWindow = undefined;
    // Depois de concluida a janela, parar nao tem efeito.
    void stop().catch(() => undefined);
  }
  const transcribeMs = Date.now() - transcribeAt;
  // O offset vem do WAV decodificado, nao do tamanho do ADTS: cabecalhos de
  // frame e variacao de bitrate fariam o checkpoint derrapar em audios longos.
  const baseMs = Math.max(0, session.nextMs - overlapMs);
  const incoming = toSegments(result.segments, baseMs);
  session.nextMs = baseMs + tailMs;
  const current = await getRecording(id);
  if (!current) return;
  const merged = mergeLiveSegments(current.transcriptSegments ?? [], incoming);
  await persist(current, {
    transcript: joinSegmentsText(merged) || current.transcript,
    transcriptSegments: merged,
    transcriptCheckpointMs: session.nextMs,
    transcriptStatus: 'pending',
    transcriptOrigin: 'local',
  });
  session.lastByte = size;
  publishLive(id, liveParagraphs(merged));
  if (__DEV__) {
    const audioMs = Math.max(0, tailMs - overlapMs);
    const elapsedMs = Math.max(1, Date.now() - startedAt);
    perfLog('[perf] ao-vivo.janela', {
      audioMs: Math.round(audioMs),
      decodeMs,
      transcribeMs,
      elapsedMs,
      rtf: Number((audioMs / elapsedMs).toFixed(2)),
    });
  }
}

/**
 * Liga o ao vivo para uma gravacao, se a preferencia estiver ligada e houver
 * modelo no aparelho. O contexto do whisper e o mesmo da passada final.
 */
export async function startLiveTranscription(id: string): Promise<void> {
  if (liveSessions.has(id)) return;
  const prefs = await loadPrefs().catch(() => null);
  if (!prefs?.liveTranscription) return;

  // A previa so roda com o Vosk instalado. O fallback do whisper durante a
  // gravacao carregava o modelo e transcrevia no meio da captura: era ele que
  // congelava a onda e a interface no celular. Sem Vosk, nao ha previa; o texto
  // final continua sendo feito depois do stop, como antes.
  const voskPath = voskAsrAvailable() ? voskModelPath() : null;
  if (!voskPath) return;
  try {
    await loadVoskModel(voskPath);
    await startVosk();
  } catch {
    releaseVosk();
    return;
  }

  const session: LiveSession = {
    timer: null,
    stopped: false,
    busy: false,
    mode: 'vosk',
    lastByte: 0,
    nextMs: 0,
    modelId: '',
    finalized: '',
    windowText: '',
    windowMs: 0,
    partial: '',
    lastPersist: 0,
  };
  session.timer = setInterval(() => void liveTick(id), VOSK_INTERVAL_MS);
  liveSessions.set(id, session);
  void liveTick(id);
}

/** Encerra o ao vivo (pausa, stop ou descarte) e espera a janela em curso. */
export async function stopLiveTranscription(id: string): Promise<void> {
  const session = liveSessions.get(id);
  if (!session) return;
  if (__DEV__) console.log('[ao-vivo] parando', { id, busy: session.busy, mode: session.mode });
  session.stopped = true;
  if (session.timer) clearInterval(session.timer);
  liveSessions.delete(id);
  await session.stopWindow?.().catch(() => undefined);
  // A janela pode estar decodificando (nao abortavel). Esperar para sempre
  // travava o botao Parar; esperar de menos e liberar o Vosk com um accept em
  // voo derrubava o processo. Espera curta e, se ainda estiver ocupado, NAO
  // libera o modelo nesta hora: fica para a proxima gravacao, que recarrega.
  const waitUntil = Date.now() + 3_000;
  while (session.busy && Date.now() < waitUntil) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (session.busy) {
    if (__DEV__) console.warn('[ao-vivo] ocupado ao parar; modelo fica carregado', { id });
  } else if (session.mode === 'vosk') {
    try {
      // O `finish` devolve so o texto da janela atual (o Vosk foi reaberto a
      // cada 15 s); o que veio antes ja esta em `session.finalized`.
      const tail = await finishVosk();
      const preview = [session.finalized, tail].filter(Boolean).join(' ').trim();
      if (preview) {
        const current = await getRecording(id).catch(() => null);
        if (current) {
          // A nota abre com o rascunho ja inteiro; a passada do whisper troca
          // pelo texto de qualidade assim que terminar.
          await persist(current, {
            transcript: preview,
            transcriptStatus: 'pending',
            transcriptOrigin: 'local',
          }).catch(() => undefined);
        }
      }
    } catch {
      // Sem final do Vosk, o que ja foi fechado na janela ainda vale.
      const preview = [session.finalized, session.windowText].filter(Boolean).join(' ').trim();
      if (preview) {
        const current = await getRecording(id).catch(() => null);
        if (current) {
          await persist(current, {
            transcript: preview,
            transcriptStatus: 'pending',
            transcriptOrigin: 'local',
          }).catch(() => undefined);
        }
      }
    }
    releaseVosk();
  }
  // Com uma janela ainda em voo, os temporarios ficam para a limpeza do proximo
  // inicio: apagar o arquivo aberto pelo decoder nativo nao vale o risco.
  if (!session.busy) {
    deleteWorkFiles(id, [livePath(id, 'aac'), livePath(id, 'wav')]);
  }
}

export function isLiveTranscribing(id: string): boolean {
  return liveSessions.has(id);
}

function measurePass(
  engine: 'device' | 'online',
  audioMs: number,
  elapsedMs: number,
): TranscriptionPerf | null {
  if (audioMs <= 0 || elapsedMs <= 0) return null;
  const perf: TranscriptionPerf = {
    audioMs,
    elapsedMs,
    rtf: audioMs / elapsedMs,
    engine,
  };
  lastPerf = perf;
  if (__DEV__) {
    perfLog('[perf] transcricao.terminou', {
      engine,
      audioMs,
      elapsedMs,
      rtf: Number(perf.rtf.toFixed(2)),
      gpu: lastAcceleration?.gpu === true,
    });
  }
  return perf;
}

async function persist(base: Recording, patch: Partial<Recording>): Promise<void> {
  const current = (await getRecording(base.id)) ?? base;
  const updated: Recording = { ...current, ...patch, updatedAt: new Date().toISOString() };
  await upsertRecording(updated);
  emitRecording(updated);
}

function toSegments(segments: WhisperSegment[], offsetMs = 0): TranscriptSegment[] {
  return segments.map((segment) => ({
    // whisper.cpp mede os tempos em centesimos de segundo.
    start_ms: offsetMs + segment.t0 * 10,
    end_ms: offsetMs + segment.t1 * 10,
    text: segment.text.trim(),
  }));
}

/**
 * Diretorio de trabalho da transcricao.
 *
 * Documentos, nao cache: o sistema pode limpar o cache no meio de uma passada
 * longa, e o WAV decodificado sumiria entre uma janela e a seguinte. Os
 * arquivos sao apagados no fim (ou no inicio da proxima passada da nota).
 */
function workDirectory(): Directory {
  const dir = new Directory(Paths.document, 'whisper-work');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Caminho do WAV decodificado usado na transcricao. */
function wavPathFor(id: string): string {
  return new File(workDirectory(), `${id}.wav`).uri;
}

/** Janela de cada chamada do motor. O checkpoint fica no fim da janela. */
const CHUNK_MS = 60_000;
/** WAV do decoder: PCM 16-bit mono a 16 kHz = 32 bytes por ms. */
const WAV_HEADER_BYTES = 44;
const WAV_BYTES_PER_MS = (16_000 * 2) / 1000;

function readBytesAt(path: string, offset: number, length: number): Uint8Array {
  const handle = new File(path).open(FileMode.ReadOnly);
  try {
    if (offset > 0) handle.offset = offset;
    return handle.readBytes(length);
  } finally {
    handle.close();
  }
}

/** Duracao do WAV decodificado, pelo tamanho do chunk de dados. */
function wavDurationMs(path: string): number {
  try {
    const size = new File(path).size ?? 0;
    return Math.max(0, (size - WAV_HEADER_BYTES) / WAV_BYTES_PER_MS);
  } catch {
    return 0;
  }
}

/**
 * Copia um trecho do WAV para outro arquivo, com header ajustado. E o que
 * permite transcrever em janelas e retomar de um checkpoint sem decodificar o
 * audio original de novo.
 */
async function writeWavRange(
  sourcePath: string,
  targetPath: string,
  fromMs: number,
  toMs: number,
): Promise<{ startMs: number; endMs: number }> {
  const source = new File(sourcePath);
  const dataBytes = Math.max(0, (source.size ?? 0) - WAV_HEADER_BYTES);
  const startByte = Math.min(
    dataBytes,
    Math.max(0, Math.floor((fromMs * WAV_BYTES_PER_MS) / 2) * 2),
  );
  const endByte = Math.min(
    dataBytes,
    Math.max(startByte, Math.ceil((toMs * WAV_BYTES_PER_MS) / 2) * 2),
  );

  const header = readBytesAt(sourcePath, 0, WAV_HEADER_BYTES);
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  view.setUint32(4, 36 + (endByte - startByte), true);
  view.setUint32(40, endByte - startByte, true);

  const target = new File(targetPath);
  if (target.exists) target.delete();
  target.create({ intermediates: true, overwrite: true });
  const output = target.open(FileMode.Append);
  try {
    output.writeBytes(header);
    const input = source.open(FileMode.ReadOnly);
    try {
      input.offset = WAV_HEADER_BYTES + startByte;
      let remaining = endByte - startByte;
      while (remaining > 0) {
        const chunk = input.readBytes(Math.min(1 << 20, remaining));
        if (chunk.length === 0) break;
        output.writeBytes(chunk);
        remaining -= chunk.length;
      }
    } finally {
      input.close();
    }
  } finally {
    output.close();
  }
  return {
    startMs: startByte / WAV_BYTES_PER_MS,
    endMs: endByte / WAV_BYTES_PER_MS,
  };
}

function chunkPathFor(id: string): string {
  return new File(workDirectory(), `${id}.chunk.wav`).uri;
}

/** Le um arquivo inteiro (janela de 60 s = ~2 MB). */
function readWholeFile(path: string): Uint8Array {
  const file = new File(path);
  const handle = file.open(FileMode.ReadOnly);
  try {
    return handle.readBytes(file.size ?? 0);
  } finally {
    handle.close();
  }
}

/** Apaga os arquivos de trabalho desta nota, se existirem. */
function deleteWorkFiles(id: string, paths: string[]): void {
  for (const path of paths) {
    if (!path) continue;
    try {
      const file = new File(path);
      if (file.exists) file.delete();
    } catch {
      // arquivo ja removido ou sem permissao: a proxima passada limpa de novo
    }
  }
}

/** Maior fim de segmento (checkpoint de uma transcricao antiga sem campo). */
function lastSegmentEnd(segments: TranscriptSegment[]): number {
  let end = 0;
  for (const segment of segments) {
    if (segment.end_ms > end) end = segment.end_ms;
  }
  return end;
}


/** Motivo de uma transcorrencia que nao terminou. A tela traduz; nada vaza. */
export type TranscriptionFailure =
  | 'no_model'
  | 'no_key'
  | 'invalid_key'
  | 'provider'
  | 'unsupported'
  | 'decode'
  | 'cancelled'
  | 'engine';

export interface TranscriptionOutcome {
  status: 'ready' | 'pending' | 'failed' | 'skipped';
  reason?: TranscriptionFailure;
}

/** Um pedido de parada da janela em andamento (nativo ou HTTP). */
interface ActiveRun {
  stop(): Promise<void>;
}

function failureReason(error: unknown): TranscriptionFailure {
  if (error instanceof DeepgramError) {
    if (error.code === 'invalid_key') return 'invalid_key';
    if (error.code === 'forbidden') return 'invalid_key';
    return 'provider';
  }
  // O decoder nativo recusa quando nao acha uma faixa/frame de audio. Para o
  // usuario isso e formato nao suportado, nao uma falha generica do motor.
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  if (
    message.includes('frame aac') ||
    message.includes('decod') ||
    message.includes('codec') ||
    message.includes('audio de origem') ||
    message.includes('audio track')
  ) {
    return 'decode';
  }
  return 'engine';
}

/** Espera curta entre tentativas de uma janela online. */
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Watchdog de janela: o prazo reinicia a cada progresso do motor. Nao existe
 * prazo para a passada inteira — um audio de 41 minutos tem 41 janelas e cada
 * uma vale por si. So para quando o motor fica parado de verdade.
 */
function stallGuard(ms: number): {
  promise: Promise<never>;
  tick(): void;
  clear(): void;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let rejectFn: ((error: Error) => void) | null = null;
  const promise = new Promise<never>((_, reject) => {
    rejectFn = reject;
  });
  const arm = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => rejectFn?.(new Error('motor parado')), ms);
  };
  arm();
  return {
    promise,
    tick: arm,
    clear: () => {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

/** Uma janela na Deepgram, com nova tentativa para falha passageira. */
async function onlineWindow(
  id: string,
  input: Parameters<typeof transcribeDeepgramWindow>[0],
): Promise<Awaited<ReturnType<typeof transcribeDeepgramWindow>>> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (cancelled.has(id)) throw new Error('transcricao cancelada');
    try {
      return await transcribeDeepgramWindow(input);
    } catch (error) {
      lastError = error;
      const retryable = error instanceof DeepgramError && error.retryable;
      if (!retryable) throw error;
      await wait(800 * 2 ** attempt);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('deepgram falhou');
}

/**
 * Transcreve no aparelho (whisper.cpp). Idempotente por gravacao: grava o texto
 * a cada trecho (progressivo) e marca `hasTranscript` ao final.
 */
export async function transcribeLocally(id: string): Promise<TranscriptionOutcome> {
  return runTranscription(id, 'device');
}

/**
 * Transcreve no provedor online com a chave do aparelho. Mesmas janelas,
 * mesmo checkpoint e mesma retomada do motor local.
 */
export async function transcribeOnline(id: string): Promise<TranscriptionOutcome> {
  return runTranscription(id, 'online');
}

/** Motor conforme o lugar escolhido agora (aparelho ou online). */
export async function transcribeRecording(id: string): Promise<TranscriptionOutcome> {
  const place = await transcriptionPlace();
  if (place.place === 'online') return transcribeOnline(id);
  if (place.place === 'device') return transcribeLocally(id);
  // Servidor (ou desligada): quem comeca a etapa e o outro lado, nunca este.
  return { status: 'skipped', reason: place.place === 'server' ? 'engine' : undefined };
}

async function runTranscription(
  id: string,
  engine: 'device' | 'online',
): Promise<TranscriptionOutcome> {
  if (running.has(id)) return { status: 'skipped', reason: 'engine' };
  // Qualquer pedido explicito (botao, retry) vence uma parada manual anterior.
  manualStops.delete(id);
  const recording = await getRecording(id);
  // Nota apagada: nao tenta transcrever; mantem a atividade no historico
  // marcada como interrompida (so o usuario apaga).
  if (!recording) {
    cancelActivity(activityId(id), 'Nota apagada');
    return { status: 'skipped' };
  }
  if (!recording.filePath) return { status: 'skipped' };
  // Transcricao terminada, local ou do servidor, nao e refeita sozinha.
  if (hasFinalTranscript(recording)) return { status: 'ready' };

  const prefs = await loadPrefs();
  const isOnline = engine === 'online';
  // O modelo vem dos arquivos instalados: preferencia apontando para um id que
  // sumiu do disco nao vira "sem modelo" se outro modelo esta la.
  let model: ReturnType<typeof resolveTranscriptionModel> = null;
  let modelPath: string | null = null;
  if (!isOnline) {
    model = resolveTranscriptionModel(prefs.transcriptionModel);
    modelPath = model ? modelFilePath(model.id) : null;
    if (!model || !modelPath) return { status: 'skipped', reason: 'no_model' };
    if (!new File(modelPath).exists) return { status: 'skipped', reason: 'no_model' };
  }
  const onlineKey = isOnline ? await loadProviderKey('transcription') : null;
  if (isOnline && !onlineKey) return { status: 'skipped', reason: 'no_key' };
  if (!audioDecodeAvailable()) return { status: 'skipped', reason: 'unsupported' };
  const whisper = isOnline ? null : loadWhisper();
  if (!isOnline && !whisper) return { status: 'skipped', reason: 'unsupported' };

  if (__DEV__) perfLog('[perf] transcricao.comecou', { id, engine, ms: Date.now() });

  const priorSegments = recording.transcriptSegments ?? [];
  const priorCheckpoint =
    recording.transcriptCheckpointMs ?? (priorSegments.length > 0 ? lastSegmentEnd(priorSegments) : 0);
  let checkpoint = Math.max(0, priorCheckpoint);
  // Segmentos de uma janela interrompida ficam de fora: ela sera transcrita de
  // novo a partir do checkpoint (no maximo 60 s repetidos, nunca a nota inteira).
  let committed = priorSegments.filter((segment) => segment.start_ms < checkpoint);
  const knownDuration = recording.durationMs ?? 0;

  // A atividade nasce antes da fila: um trabalho que espera a vez (ou uma fila
  // travada por um lease antigo) precisa aparecer para o usuario. Sem isto, o
  // toque em "continuar" parecia nao ter feito nada.
  const activity = activityId(id);
  startActivity({
    id: activity,
    kind: 'transcription',
    title: displayTitle(recording),
    detail: checkpoint > 0 ? 'Retomando transcrição' : 'Na fila',
    progress: transcriptionProgress(id) > 0 ? transcriptionProgress(id) : undefined,
    action: { label: 'Tentar de novo', run: () => retryTranscription(id) },
    stop: { label: 'Parar', run: () => stopTranscription(id) },
  });

  // A fila garante um motor por vez. Enquanto espera, a nota pode ter sido
  // transcrita por outro caminho ou o usuario pode ter parado a passada.
  const lease = await acquireHeavyWork('transcription');
  // A gravacao reserva o microfone: mesmo tendo chegado o lease antes, nao
  // inicia uma passada que disputaria o aparelho com o audio sendo capturado.
  if (microphoneHeld()) {
    cancelActivity(activity, 'Gravando agora');
    lease.release();
    return { status: 'pending', reason: 'engine' };
  }
  let afterWait: Recording | null = null;
  try {
    afterWait = await getRecording(id);
  } catch {
    cancelActivity(activity, 'Não foi possível ler a nota');
    lease.release();
    return { status: 'skipped', reason: 'engine' };
  }
  if (
    running.has(id) ||
    cancelled.has(id) ||
    !afterWait?.filePath ||
    hasFinalTranscript(afterWait)
  ) {
    cancelled.delete(id);
    cancelActivity(activity, 'Já não precisa');
    lease.release();
    return { status: 'skipped' };
  }
  // A vez chegou com o app ja em segundo plano: nao inicia uma passada nova
  // sem servico em primeiro plano. O checkpoint fica para a proxima abertura.
  if (AppState.currentState !== 'active') {
    cancelled.delete(id);
    cancelActivity(activity, 'Aguardando o app');
    lease.release();
    return { status: 'pending', reason: 'engine' };
  }
  cancelled.delete(id);
  cancelContextRelease();
  setRunning(id, true);
  setProgress(id, knownDuration > 0 ? Math.min(100, (checkpoint / knownDuration) * 100) : 0);
  // Marca a nota como "transcrevendo" so depois de ter a vez: uma nota que
  // ganhou texto final enquanto esperava nao pode voltar para pending.
  try {
    await persist(recording, {
      transcriptStatus: 'pending',
      transcriptOrigin: 'local',
      transcriptCheckpointMs: checkpoint,
      transcriptSegments: committed,
      // Refazer a passada nao apaga o texto que o usuario ja le: ele so e
      // trocado quando o primeiro trecho novo chega.
      transcript: committed.map((segment) => segment.text).join(' ').trim() || recording.transcript,
    });
  } catch {
    setRunning(id, false);
    cancelActivity(activity, 'Não foi possível marcar a nota');
    lease.release();
    return { status: 'skipped', reason: 'engine' };
  }
  // A gravacao do estado pode ter demorado: se o app saiu da frente nesse
  // meio-tempo, nao tenta abrir o servico em primeiro plano a partir do fundo.
  if (AppState.currentState !== 'active') {
    setRunning(id, false);
    cancelActivity(activity, 'Aguardando o app');
    lease.release();
    return { status: 'pending', reason: 'engine' };
  }

  // Mantem o processo vivo e mostra o progresso na barra de notificacoes.
  startForegroundTask('Transcrevendo', recording.title || 'Nota', 0);
  foregroundOn = true;
  // O pedido de permissao pode abrir um dialogo; pedir so depois que o servico
  // ja esta na frente evita que a abertura concorra com o inicio da passada.
  void ensureNotificationPermission();

  // Fila de gravacoes parciais: garante que o estado final (ready) seja sempre o
  // ultimo gravado. Sem isso, um persist parcial atrasado sobrescrevia para
  // "pending" e a transcricao era re-disparada (loop).
  let chain: Promise<unknown> = Promise.resolve();
  const queuePersist = (patch: Partial<Recording>) => {
    chain = chain.then(() => persist(recording, patch));
  };
  const textOf = (segments: TranscriptSegment[]) =>
    segments.map((segment) => segment.text).join(' ').trim();
  /**
   * Texto mais novo ja conhecido da passada. O parcial aparece e sobrevive a
   * uma falha: o catch nao pode regravar o texto antigo por cima dele.
   */
  let latestText = recording.transcript ?? '';

  startActivity({
    id: activity,
    kind: 'transcription',
    title: displayTitle(recording),
    detail: checkpoint > 0 ? 'Retomando transcrição' : 'Preparando áudio',
    progress: transcriptionProgress(id),
    action: { label: 'Tentar de novo', run: () => retryTranscription(id) },
    // O centro de atividade para a passada no fim da janela atual; o
    // checkpoint salvo continua valendo para retomar depois.
    stop: { label: 'Parar', run: () => stopTranscription(id) },
  });

  let wavPath = '';
  let chunkPath = '';
  const passStartedAt = Date.now();
  try {
    wavPath = wavPathFor(id);
    chunkPath = chunkPathFor(id);
    // Restos de uma passada interrompida nao entram nesta: o WAV e decodificado
    // de novo a partir do audio original (que nunca muda).
    deleteWorkFiles(id, [wavPath, chunkPath]);
    const sourceBytes = (() => {
      try {
        return new File(recording.filePath).size ?? 0;
      } catch {
        return 0;
      }
    })();
    if (__DEV__) {
      console.log('[transcricao] inicio', {
        id,
        engine,
        model: model?.id ?? null,
        bytes: sourceBytes,
        checkpoint,
      });
    }
    const decodeStartedAt = Date.now();
    await decodeToWav(recording.filePath, wavPath);
    const durationMs = wavDurationMs(wavPath);
    if (__DEV__) {
      console.log('[transcricao] decodificado', {
        ms: Date.now() - decodeStartedAt,
        durationMs: Math.round(durationMs),
      });
    }
    if (durationMs <= 0) {
      throw new Error('wav sem dados');
    }

    let context: WhisperContext | null = null;
    if (isOnline) {
      updateActivity(activity, { detail: 'Conferindo a chave' });
    } else {
      updateActivity(activity, { detail: 'Carregando modelo' });
      context = await getContext(whisper as WhisperModule, (model as NonNullable<typeof model>).id, modelPath as string);
    }
    setProgress(id, Math.min(100, (checkpoint / durationMs) * 100));

    const totalChunks = Math.max(1, Math.ceil(durationMs / CHUNK_MS));
    let language = recording.transcriptLanguage ?? '';
    let lastPersist = 0;
    // Sobra curta demais vira lixo: fecha a passada com o que ja existe em vez
    // de tentar a janela final e ficar preso nela.
    while (hasTranscribableTail(checkpoint, durationMs) && !cancelled.has(id)) {
      const windowStartedAt = Date.now();
      const chunkNumber = Math.min(totalChunks, Math.floor(checkpoint / CHUNK_MS) + 1);
      updateActivity(activity, {
        detail: isOnline
          ? `Deepgram · trecho ${chunkNumber} de ${totalChunks}`
          : `Transcrevendo trecho ${chunkNumber} de ${totalChunks}`,
      });
      const slice = await writeWavRange(wavPath, chunkPath, checkpoint, checkpoint + CHUNK_MS);
      if (slice.endMs <= slice.startMs) break;
      const chunkStart = slice.startMs;
      const chunkEnd = slice.endMs;

      if (isOnline) {
        const controller = new AbortController();
        const run: ActiveRun = { stop: async () => controller.abort() };
        activeRuns.set(id, run);
        try {
          const audio = readWholeFile(chunkPath);
          const result = await onlineWindow(id, {
            audio,
            apiKey: onlineKey as string,
            model: prefs.transcriptionOnlineModel || DEFAULT_DEEPGRAM_MODEL,
            language: whisperLanguage(prefs.transcriptionLanguage),
            offsetMs: chunkStart,
            signal: controller.signal,
          });
          language = result.language || language;
          committed = [...committed, ...result.segments];
        } finally {
          activeRuns.delete(id);
        }
      } else if (context) {
        const partial: TranscriptSegment[] = [];
        const guard = stallGuard(90_000);
        const { promise, stop } = context.transcribe(chunkPath, {
          language: whisperLanguage(prefs.transcriptionLanguage),
          maxThreads: FINAL_THREADS,
          // Janelas curtas (a ultima sobra) encodem menos contexto e terminam
          // antes; nas janelas de 60 s o valor efetivo continua o do modelo.
          audioCtx: 'auto',
          onProgress: (percent) => {
            // Cada aviso do motor empurra o prazo: so para quem realmente travou.
            guard.tick();
            const done =
              chunkStart + (Math.max(0, Math.min(100, percent)) / 100) * (chunkEnd - chunkStart);
            setProgress(id, Math.min(100, (done / durationMs) * 100));
          },
          onNewSegments: (event) => {
            guard.tick();
            partial.push(...toSegments(event.segments, chunkStart));
            latestText = textOf([...committed, ...partial]) || latestText;
            // Grava no maximo a cada PERSIST_THROTTLE_MS: evita re-render da nota
            // a cada trecho, mas o texto aparece progressivo.
            const now = Date.now();
            if (now - lastPersist < PERSIST_THROTTLE_MS) return;
            lastPersist = now;
            queuePersist({
              transcript: latestText,
              transcriptSegments: [...committed, ...partial],
              transcriptStatus: 'pending',
              transcriptOrigin: 'local',
              // A janela atual ainda nao terminou: retomar daqui re-transcreve
              // este trecho, nunca o anterior.
              transcriptCheckpointMs: checkpoint,
            });
          },
        });
        activeRuns.set(id, { stop });
        try {
          const result = await Promise.race([promise, guard.promise]);
          language = result.language || language;
          committed = [...committed, ...toSegments(result.segments, chunkStart)];
        } finally {
          guard.clear();
          // Se o prazo venceu, o nativo pode continuar rodando; parar aqui
          // libera a thread. Depois de concluido, parar nao tem efeito.
          void stop().catch(() => undefined);
          activeRuns.delete(id);
        }
      }

      latestText = textOf(committed) || latestText;
      checkpoint = chunkEnd;
      if (__DEV__) {
        const windowMs = Math.max(1, Date.now() - windowStartedAt);
        console.log('[transcricao] janela', {
          n: chunkNumber,
          audioMs: Math.round(chunkEnd - chunkStart),
          ms: windowMs,
          rtf: Number(((chunkEnd - chunkStart) / windowMs).toFixed(2)),
        });
      }
      setProgress(id, Math.min(100, (checkpoint / durationMs) * 100));
      queuePersist({
        transcript: latestText,
        transcriptSegments: committed,
        transcriptStatus: 'pending',
        transcriptOrigin: 'local',
        transcriptCheckpointMs: checkpoint,
      });
      // Durable antes da proxima janela: se o app morrer agora, retoma daqui.
      await chain.catch(() => undefined);
    }

    await chain.catch(() => undefined);
    // Cancelada pelo usuario: o que ja foi transcrito fica salvo como pending
    // (checkpoint), nao como concluido.
    if (cancelled.has(id)) {
      cancelActivity(activity, 'Transcrição interrompida');
      return { status: 'pending', reason: 'cancelled' };
    }
    updateActivity(activity, { detail: 'Salvando transcrição' });
    setProgress(id, 100);
    await persist(recording, {
      transcript: textOf(committed) || latestText,
      transcriptLanguage: language || recording.transcriptLanguage,
      transcriptSegments: committed,
      transcriptCheckpointMs: durationMs,
      transcriptStatus: 'ready',
      transcriptOrigin: 'local',
      hasTranscript: true,
    });
    finishActivity(activity, 'Transcrição pronta');
    measurePass(engine, durationMs, Date.now() - passStartedAt);
    // Avisa o servidor (best-effort) para ele nao transcrever de novo e mostrar
    // o texto no dashboard. Se o entryId ainda nao existir, tenta apos o upload.
    await pushTranscript(id);
    await notifyTranscriptionDone();
    return { status: 'ready' };
  } catch (error) {
    // Falhou no meio: guarda o que ja foi transcrito e o ponto de retomada.
    // A proxima abertura do app continua daqui em vez de recomecar do zero.
    const reason = failureReason(error);
    // Parada interna (pausa para gravar/analisar) retoma no proximo boot;
    // falha real ou parada do usuario vira `failed` e so o botao tenta de novo.
    const manual = manualStops.has(id);
    const failed = !cancelled.has(id) || manual;
    // O ao vivo pode ter coberto o audio inteiro antes de a passada final
    // tropecar (decoder/contexto). Nesse caso o texto esta completo: entrega
    // pronto em vez de pintar erro e esconder o que o usuario ja leu.
    const covered =
      knownDuration > 0 && checkpoint >= knownDuration - 1_000 && committed.length > 0;
    if (__DEV__) {
      perfLog('[perf] transcricao.falhou', {
        engine,
        reason,
        checkpoint,
        audioMs: knownDuration,
        cancelled: cancelled.has(id),
        covered,
      });
    }
    if (covered && !cancelled.has(id)) {
      await chain.catch(() => undefined);
      await persist(recording, {
        transcript: joinSegmentsText(committed) || latestText || recording.transcript,
        transcriptSegments: committed,
        transcriptCheckpointMs: knownDuration,
        transcriptStatus: 'ready',
        transcriptOrigin: 'local',
        hasTranscript: true,
      });
      finishActivity(activity, 'Transcrição pronta');
      measurePass(engine, knownDuration, Date.now() - passStartedAt);
      await pushTranscript(id).catch(() => undefined);
      await notifyTranscriptionDone();
      return { status: 'ready' };
    }
    if (cancelled.has(id)) {
      cancelActivity(activity, 'Transcrição interrompida');
    } else if (reason === 'invalid_key') {
      failActivity(activity, 'Chave do provedor inválida');
    } else if (reason === 'decode') {
      failActivity(activity, 'Formato de áudio não suportado');
    } else {
      failActivity(activity, 'Não foi possível transcrever');
    }
    measurePass(engine, knownDuration, Date.now() - passStartedAt);
    if (!cancelled.has(id)) {
      // O Sentry nao via este laco: a falha era so uma atividade local. Sem
      // este evento, "travou de novo" nao deixava rastro nenhum.
      captureTranscriptionFailure(
        {
          engine,
          reason,
          stage: reason === 'decode' ? 'decode' : 'engine',
          audioMs: knownDuration,
          checkpointMs: checkpoint,
          elapsedMs: Date.now() - passStartedAt,
        },
        error,
      );
    }
    await chain.catch(() => undefined);
    await persist(recording, {
      transcript: latestText || textOf(committed) || recording.transcript,
      transcriptSegments: committed,
      transcriptCheckpointMs: checkpoint,
      transcriptStatus: failed ? 'failed' : 'pending',
      transcriptOrigin: 'local',
    });
    return {
      status: failed ? 'failed' : 'pending',
      reason: cancelled.has(id) ? 'cancelled' : reason,
    };
  } finally {
    deleteWorkFiles(id, [wavPath, chunkPath]);
    activeRuns.delete(id);
    cancelled.delete(id);
    activeModelId = null;
    setRunning(id, false);
    foregroundOn = false;
    stopForegroundTask();
    if (releaseRequested) {
      releaseRequested = false;
      void releaseTranscriptionContexts();
    } else {
      // A proxima nota aproveita o modelo quente; sozinho, ele sai depois.
      scheduleContextRelease();
    }
    lease.release();
  }
}

/**
 * Tenta a transcricao de novo depois de uma falha ou interrupcao. O checkpoint
 * salvo continua valendo, entao a retomada nao recomeca o audio inteiro.
 */
export async function retryTranscription(id: string): Promise<void> {
  const place = await transcriptionPlace();
  if (place.place === 'server') {
    // Servidor escolhido mas ausente: nao ha fila para pedir e repetir aqui
    // so criaria a mesma promessa vazia. A escolha e do usuario; a tela de
    // processamento e quem a oferece.
    if (place.needsServer) return;
    // A nota pertence ao servidor: tentar de novo e pedir a fila dele, nunca
    // rodar o motor do aparelho por conta propria.
    const recording = await getRecording(id);
    if (recording) await transcribeRecordingOnServer(recording);
    return;
  }
  await transcribeRecording(id);
}

/**
 * Remove WAVs de trabalho de passadas que morreram com o app. Roda so quando
 * nenhuma passada esta em andamento; o arquivo da nota atual e recriado.
 */
function cleanupStaleWorkFiles(): void {
  if (running.size > 0) return;
  try {
    const dir = workDirectory();
    for (const entry of dir.list()) {
      try {
        const file = new File(entry.uri);
        if (file.exists) file.delete();
      } catch {
        // arquivo em uso ou sem permissao: ignora
      }
    }
  } catch {
    // diretorio ainda nao existe
  }
}

/**
 * Notifica o fim da transcricao. Se nao sobrou nenhum audio sem transcricao,
 * avisa que esta tudo pronto.
 */
async function notifyTranscriptionDone(): Promise<void> {
  let pending = 0;
  try {
    const list = await listRecordings();
    pending = list.filter((r) => Boolean(r.filePath) && !hasFinalTranscript(r)).length;
  } catch {
    // sem banco: notifica generico
  }
  if (pending === 0) {
    await notifyIfHidden('Tudo transcrito', 'Todas as notas com áudio têm transcrição.');
  } else {
    await notifyIfHidden('Nota transcrita', 'A transcrição ficou pronta.');
  }
}

/**
 * Transcreve as gravacoes pendentes que podem comecar sozinhas (audio no
 * aparelho, sem texto final, fora do servidor). Vale para o motor local e para
 * o online escolhido; roda no boot e ao voltar para a frente.
 */
export async function transcribePendingLocally(): Promise<void> {
  if (!(await willTranscribeLocally())) return;
  cleanupStaleWorkFiles();
  let list: Recording[] = [];
  try {
    list = await listRecordings();
  } catch {
    return;
  }
  for (const recording of list) {
    // O Android 12+ nao deixa abrir um servico em primeiro plano a partir do
    // fundo. Sem ele o processo seria encerrado no meio da passada: melhor
    // parar aqui e retomar quando o app voltar.
    if (AppState.currentState !== 'active') break;
    if (running.has(recording.id)) continue;
    // Parada manual nesta sessao: o usuario decidiu parar; o boot nao insiste.
    if (manualStops.has(recording.id)) continue;
    if (!shouldAutoTranscribe(recording)) continue;
    await transcribeRecording(recording.id);
  }
}

/**
 * Dispara a transcricao quando faz sentido: a etapa ligada (aparelho ou
 * online), com o que ela precisa pronto. Caso contrario nao faz nada; quem
 * comeca a etapa e o outro lado, nunca uma troca silenciosa de motor.
 */
export async function maybeTranscribeLocally(id: string): Promise<TranscriptionOutcome> {
  if (__DEV__) console.log('[transcricao] pedido', id);
  const place = await transcriptionPlace();
  if (!place.runsHere) {
    if (__DEV__) {
      console.log('[transcricao] pulou', {
        place: place.place,
        needsModel: place.needsModel,
        needsKey: place.needsKey,
        needsServer: place.needsServer,
        blocked: place.blocked,
      });
    }
    return { status: 'skipped', reason: 'engine' };
  }
  const recording = await getRecording(id);
  if (!recording?.filePath) {
    if (__DEV__) console.log('[transcricao] pulou sem arquivo', id);
    return { status: 'skipped' };
  }
  // Transcricao terminada, local ou do servidor, nao e refeita sozinha.
  if (hasFinalTranscript(recording)) return { status: 'ready' };
  const outcome = await transcribeRecording(id);
  if (__DEV__ && outcome.status === 'skipped') {
    console.log('[transcricao] ignorada', { id, reason: outcome.reason ?? null });
  }
  return outcome;
}
