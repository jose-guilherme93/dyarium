import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { aacDurationMs } from '@/core/audioDuration';
import { concatenateSegments } from '@/core/concat';
import { ownsLiveRecorderFile } from '@/core/recordingRecovery';
import { newId } from '@/core/id';
import { METER_SILENCE_DB } from '@/core/waveform';
import { markRecorded } from '@/core/queue';
import { formatTitle, toRecordedAt } from '@/core/title';
import type { Recording } from '@/core/types';
import { bumpRender, mark } from '@/dev/perf';
import { getRecording, listRecordings, markInterruptedRecordings, upsertRecording } from '@/services/db';
import { concatIO, newestRecorderFile, outputFileUri, sessionDirUri, storeSegment, verifySessionAudio } from '@/services/files';
import { holdMicrophone, releaseMicrophone } from '@/services/heavyWork';
import { startLiveTranscription, stopLiveTranscription } from '@/services/localTranscription';
import { notificationPermissionGranted } from '@/services/notifications';

import { useLibrary } from './LibraryContext';

/** Duracao de cada segmento: limita a perda no pior caso e da checkpoints. */
export const SEGMENT_MS = 60_000;

const RECORDING_OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  directory: 'document',
  isMeteringEnabled: true,
  extension: '.aac',
  sampleRate: 48_000,
  numberOfChannels: 1,
  bitRate: 128_000,
  android: {
    ...RecordingPresets.HIGH_QUALITY.android,
    outputFormat: 'aac_adts',
    audioEncoder: 'aac',
    extension: '.aac',
    sampleRate: 48_000,
  },
};

interface RecordingValue {
  active: Recording | null;
  error: string | null;
  busy: boolean;
  /** Preparando o microfone (permissao/audio mode/arquivo). */
  starting: boolean;
  /** Gravacao pausada (o tempo da pausa nao conta). */
  paused: boolean;
  pause(): Promise<void>;
  unpause(): Promise<void>;
  start(): Promise<void>;
  /**
   * Finaliza a gravacao. Por padrao enfileira; com `enqueue: false` devolve a
   * nota pronta sem enviar (para anexar a uma nota em composicao).
   */
  stop(options?: { enqueue?: boolean }): Promise<Recording | null>;
  /** Continua uma gravacao interrompida, mantendo o horario de inicio original. */
  resume(id: string): Promise<void>;
  /** Finaliza (concatena) uma gravacao interrompida e a coloca na fila. */
  finalizeInterrupted(id: string): Promise<void>;
  /**
   * Nivel do microfone em dB (aprox. -160..0) lido na hora. E a waveform que
   * amostra, no ritmo dela, sem passar pelo estado do React (nada de render
   * por amostra).
   */
  readMetering(): number;
  /** Rotaciona o segmento atual (uso interno/testes). */
  rotate?(): Promise<void>;
}

/**
 * Medidas ao vivo da gravacao (tempo e nivel).
 *
 * Separadas do contexto principal de proposito: elas mudam varias vezes por
 * segundo. A home e as outras telas so precisam de `start`/`stop`, entao nao
 * podem re-renderizar a lista inteira a cada amostra do microfone.
 */
interface RecordingLiveValue {
  elapsedMs: number;
}

const RecordingContext = createContext<RecordingValue | null>(null);
const RecordingLiveContext = createContext<RecordingLiveValue | null>(null);

export function RecordingProvider({ children }: { children: ReactNode }) {
  const library = useLibrary();
  bumpRender('RecordingProvider');
  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  /** Nivel do microfone (dB) sob demanda: a waveform amostra no ritmo dela. */
  const readMetering = useCallback(
    () => recorder.getStatus().metering ?? METER_SILENCE_DB,
    [recorder],
  );

  const [active, setActive] = useState<Recording | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [paused, setPaused] = useState(false);

  const activeRef = useRef<Recording | null>(null);
  const startedAtRef = useRef<number>(0);
  const segmentIndexRef = useRef<number>(0);
  const rotatingRef = useRef(false);
  const stoppingRef = useRef(false);
  const pendingSegmentsRef = useRef<Promise<void>[]>([]);
  const startingRef = useRef(false);
  const pausedRef = useRef(false);
  const pausedAtRef = useRef(0);
  const accumulatedPauseRef = useRef(0);
  /** Pausa em andamento (stop + guarda do segmento): o stop espera ela. */
  const pausingRef = useRef<Promise<void> | null>(null);
  /** Modo de audio decidido no inicio: o unpause precisa reabrir com o mesmo. */
  const backgroundRecordingRef = useRef(true);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Sessoes que ficaram "gravando" apos um crash viram "interrompida".
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        // Um UPDATE no banco, sem ler a biblioteca inteira no boot.
        const changed = await markInterruptedRecordings();
        // A LibraryProvider ja leu a lista; so vale reler se o UPDATE mexeu em
        // alguma linha (a segunda varredura inteira no boot era desperdicio).
        if (alive && changed > 0) await library.refresh();
      } catch {
        // Sem banco disponivel: o app segue; a fila fica vazia ate o banco voltar.
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearTimers = useCallback(() => {
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = null;
  }, []);

  const elapsed = useCallback(() => {
    const reference = pausedRef.current ? pausedAtRef.current : Date.now();
    return Math.max(0, reference - startedAtRef.current - accumulatedPauseRef.current);
  }, []);

  const rotate = useCallback(async () => {
    if (rotatingRef.current || stoppingRef.current || !activeRef.current || pausedRef.current) return;
    rotatingRef.current = true;
    try {
      await recorder.stop();
      const session = activeRef.current;
      if (!session) return;
      // Captura o arquivo do segmento antes de reabrir o microfone: depois da
      // reabertura o expo-audio pode apontar para o arquivo do proximo segmento.
      let capturedUri = recorder.uri ?? undefined;
      if (!capturedUri) {
        const newest = newestRecorderFile();
        capturedUri = newest?.uri;
      }
      const index = segmentIndexRef.current;
      // Aloca o indice sincronamente: nenhum outro segmento pode tomar o mesmo.
      segmentIndexRef.current += 1;

      // Reabre o microfone ANTES de qualquer escrita no banco.
      try {
        await recorder.prepareToRecordAsync(RECORDING_OPTIONS);
        recorder.record();
      } catch (error) {
        console.warn('[dyarium] rotate reopen error', String(error));
        setError('Falha ao rotacionar o segmento de gravação.');
        activeRef.current = null;
        setActive(null);
        pausedRef.current = false;
        setPaused(false);
        clearTimers();
        // A sessao terminou sem reabrir o microfone: devolve a trava.
        releaseMicrophone();
      }

      // Persistencia do segmento (arquivo + banco) em segundo plano, com retry.
      const task = (async () => {
        let storeAttempts = 0;
        let stored: string | null = null;
        while (storeAttempts < 8 && !stored) {
          try {
            stored = await storeSegment(session.id, index, capturedUri, false);
          } catch (error) {
            console.warn('[dyarium] rotate store error', String(error));
          }
          if (!stored) {
            storeAttempts += 1;
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
        }
        if (!stored) {
          console.warn('[dyarium] rotate: segmento nao localizado, tentando novamente');
          // Ultima tentativa com fallback (pode achar o arquivo mais recente).
          try {
            stored = await storeSegment(session.id, index, capturedUri, true);
          } catch (error) {
            console.warn('[dyarium] rotate store fallback error', String(error));
          }
        }
        if (!stored) return;

        // Atualiza o estado em memoria (sem setState por chunk: so ao concluir).
        if (activeRef.current && activeRef.current.id === session.id) {
          const updated: Recording = {
            ...activeRef.current,
            segmentCount: Math.max(activeRef.current.segmentCount, index + 1),
            updatedAt: new Date().toISOString(),
          };
          activeRef.current = updated;
          setActive(updated);
        }

        // Persiste no banco com retry; falha nao derruba a gravacao.
        let dbAttempts = 0;
        while (dbAttempts < 8) {
          try {
            const rec: Recording =
              activeRef.current && activeRef.current.id === session.id
                ? activeRef.current
                : { ...session, segmentCount: index + 1, updatedAt: new Date().toISOString() };
            await upsertRecording(rec);
            break;
          } catch (error) {
            dbAttempts += 1;
            console.warn('[dyarium] rotate upsert error', String(error));
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
        }
      })();
      pendingSegmentsRef.current.push(task);
      task.finally(() => {
        pendingSegmentsRef.current = pendingSegmentsRef.current.filter((t) => t !== task);
      });
      // Evita unhandled rejection.
      void task.catch(() => undefined);
    } catch (error) {
      console.warn('[dyarium] rotate error', String(error));
      setError('Falha ao rotacionar o segmento de gravação.');
    } finally {
      rotatingRef.current = false;
    }
  }, [recorder, clearTimers]);

  const startTimers = useCallback(() => {
    clearTimers();
    // O visor mostra segundos: 500 ms e suficiente e reduz os renders da tela
    // durante a gravacao.
    tickRef.current = setInterval(() => {
      setElapsedMs(elapsed());
    }, 500);
    // O microfone NAO rotaciona mais a cada minuto. Rotacionar exige parar e
    // reabrir o MediaRecorder, e o intervalo entre os dois nao e gravado: cada
    // minuto virava um buraco de ate 2 s no audio final, audivel como engasgo.
    // Uma sessao continua (um unico ADTS) nao tem emenda nenhuma.
  }, [clearTimers, elapsed]);

  const beginSession = useCallback(
    async (
      session: Recording,
      startIndex: number,
      backgroundRecording = true,
      initialElapsedMs = 0,
    ) => {
      // A gravacao tem prioridade: reserva o microfone antes de qualquer
      // preparo para que transcricao/analise nao comecem no meio da captura.
      holdMicrophone();
      backgroundRecordingRef.current = backgroundRecording;
      const modeAt = Date.now();
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
        // Sem POST_NOTIFICATIONS o Android recusa o foreground service da
        // gravacao. Quem chama decide: com permissao grava em segundo plano;
        // sem ela, grava em primeiro plano em vez de falhar.
        allowsBackgroundRecording: backgroundRecording,
      });
      mark('record.mode_ms', Date.now() - modeAt);
      // Prepara e comeca a gravar ANTES de marcar a sessao como ativa. Se o
      // microfone falhar (ocupado por outro app, permissao revogada), a sessao
      // nao pode ficar presa: o proximo toque em gravar tem de tentar de novo.
      const prepareAt = Date.now();
      try {
        await recorder.prepareToRecordAsync(RECORDING_OPTIONS);
        recorder.record();
      } catch (error) {
        await recorder.stop().catch(() => undefined);
        throw error;
      }
      mark('record.prepare_ms', Date.now() - prepareAt);
      // A sessao fica ativa na tela no mesmo quadro em que o microfone abre:
      // cronometro e waveform aparecem sem esperar o banco.
      activeRef.current = session;
      setActive(session);
      segmentIndexRef.current = startIndex;
      // Retomar uma sessao interrompida continua contando o audio que ja estava
      // no disco; zerar aqui fazia a nota final ter so a duracao do trecho novo.
      const previousMs = Math.max(0, Math.round(initialElapsedMs));
      startedAtRef.current = Date.now() - previousMs;
      pausedRef.current = false;
      pausedAtRef.current = 0;
      accumulatedPauseRef.current = 0;
      setPaused(false);
      setElapsedMs(previousMs);
      startTimers();
      // O registro entra logo atras, antes de qualquer outro trabalho. Se a
      // escrita falhar, a gravacao continua e o stop grava a sessao de novo.
      const dbAt = Date.now();
      try {
        await upsertRecording(session);
      } catch {
        // Sem a linha, a recuperacao de sessao nao ve esta gravacao; o audio
        // ja esta no disco e o stop persiste o estado final.
      }
      mark('record.db_ms', Date.now() - dbAt);
      // Ao vivo e opt-in: sem modelo/preferencia o servico sai sem efeito e a
      // gravacao continua exatamente como antes. Retomar uma sessao
      // interrompida fica de fora: o arquivo novo comeca em zero e o checkpoint
      // antigo ja cobre o audio anterior.
      if (initialElapsedMs <= 0) {
        void startLiveTranscription(session.id).catch(() => undefined);
      }
    },
    [recorder, startTimers],
  );

  const start = useCallback(async () => {
    if (startingRef.current || activeRef.current) return;
    // Segura o microfone antes de pedir permissao: um trabalho pesado que
    // chegasse agora esperaria a gravacao terminar.
    holdMicrophone();
    startingRef.current = true;
    setStarting(true);
    setError(null);
    let started = false;
    try {
      const permissionAt = Date.now();
      const permission = await requestRecordingPermissionsAsync();
      mark('record.permission_ms', Date.now() - permissionAt);
      if (!permission.granted) {
        setError('Permissão de microfone negada.');
        return;
      }
      // O dialogo de notificacao nunca segura o inicio: sem a permissao a
      // gravacao roda em primeiro plano e o pedido fica para depois.
      const notifyAt = Date.now();
      const canRecordInBackground = await notificationPermissionGranted();
      mark('record.notify_ms', Date.now() - notifyAt);
      const now = new Date();
      const id = newId('rec_');
      const session: Recording = {
        id,
        title: formatTitle(now),
        recordedAt: toRecordedAt(now),
        dir: sessionDirUri(id),
        segmentCount: 0,
        status: 'recording',
        offset: 0,
        attempts: 0,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };
      await beginSession(session, 0, canRecordInBackground);
      started = true;
    } catch (error) {
      console.warn('[dyarium] start error', String(error));
      setError('Não foi possível iniciar a gravação.');
    } finally {
      startingRef.current = false;
      setStarting(false);
      // Sem sessao ativa a trava nao pode ficar presa: a fila volta a andar.
      if (!started) releaseMicrophone();
    }
  }, [beginSession]);

  const stop = useCallback(async (options?: { enqueue?: boolean }): Promise<Recording | null> => {
    const session = activeRef.current;
    if (!session) {
      // Sem sessao nao ha microfone preso; garante a fila andando.
      releaseMicrophone();
      return null;
    }
    stoppingRef.current = true;
    // Espera uma rotacao em andamento terminar (reabertura do microfone).
    while (rotatingRef.current) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    clearTimers();
    setBusy(true);
    setError(null);
    try {
      // Pausado: o segmento ja foi fechado e guardado na pausa. Chamar stop de
      // novo no MediaRecorder nao faria nada (ou falharia) e perderia o ponto.
      const wasPaused = pausedRef.current;
      // Se a pausa ainda esta fechando o segmento, espera ela terminar antes de
      // finalizar: senao o stop correria antes do segmento estar guardado.
      if (wasPaused && pausingRef.current) {
        await pausingRef.current;
      }
      if (!wasPaused) {
        await recorder.stop();
      }
      // Fecha a janela ao vivo antes de finalizar o arquivo. O checkpoint ja
      // gravado continua valendo para a passada principal.
      await stopLiveTranscription(session.id);
      // Aguarda segmentos pendentes da fila antes de finalizar.
      await Promise.allSettled(pendingSegmentsRef.current.slice());
      if (!wasPaused) {
        const stored = await storeSegment(
          session.id,
          segmentIndexRef.current,
          recorder.uri ?? undefined,
        );
        if (stored) segmentIndexRef.current += 1;
      }

      const durationMs = elapsed();
      const outUri = outputFileUri(session.id);

      try {
        verifySessionAudio(session.id);
      } catch {
        const interrupted = {
          ...session,
          status: 'interrupted' as const,
          updatedAt: new Date().toISOString(),
        };
        await upsertRecording(interrupted);
        activeRef.current = null;
        setActive(null);
        setElapsedMs(0);
        pausedRef.current = false;
        setPaused(false);
        setError('O áudio gravado está incompleto e não pode ser finalizado.');
        return null;
      }

      const size = await concatenateSegments(sessionDirUri(session.id), outUri, concatIO);

      if (size <= 0) {
        activeRef.current = null;
        setActive(null);
        setElapsedMs(0);
        pausedRef.current = false;
        setPaused(false);
        setError('Nenhum áudio foi capturado. Verifique o microfone e tente de novo.');
        return null;
      }

      // O ao vivo grava texto e checkpoint no banco enquanto a sessao esta em
      // memoria; a linha final nao pode apagar esse trabalho.
      const stored = await getRecording(session.id).catch(() => null);
      const liveState = stored
        ? {
            transcript: stored.transcript,
            transcriptSegments: stored.transcriptSegments,
            transcriptCheckpointMs: stored.transcriptCheckpointMs,
            transcriptLanguage: stored.transcriptLanguage,
            transcriptOrigin: stored.transcriptOrigin,
            transcriptStatus: stored.transcriptStatus,
            hasTranscript: stored.hasTranscript,
          }
        : {};
      const finished = markRecorded(
        {
          ...session,
          ...liveState,
          segmentCount: segmentIndexRef.current,
          updatedAt: new Date().toISOString(),
        },
        outUri,
        size,
        durationMs,
      );
      await upsertRecording(finished);
      activeRef.current = null;
      setActive(null);
      setElapsedMs(0);
      pausedRef.current = false;
      setPaused(false);
      if (options?.enqueue !== false) await library.enqueue(finished);
      return finished;
    } catch (error) {
      console.warn('[dyarium] stop error', String(error));
      setError('Falha ao finalizar a gravação.');
      return null;
    } finally {
      stoppingRef.current = false;
      setBusy(false);
      // Toda saida da sessao devolve o microfone a fila de trabalhos pesados.
      releaseMicrophone();
    }
  }, [recorder, library, clearTimers, elapsed]);

  /**
   * Pausa de verdade: fecha o segmento no MediaRecorder. `recorder.pause()`
   * mantinha o microfone aberto no Android (o indicador de uso continuava) e a
   * captura atrapalhava qualquer outra coisa. Parar libera o microfone; o audio
   * do trecho fica guardado como segmento e a retomada abre um novo.
   */
  const pause = useCallback(async () => {
    if (!activeRef.current || pausedRef.current) return;
    // Marca a pausa imediatamente: o tempo para de contar antes do stop, que
    // pode demorar. O instante e o mesmo usado no calculo do tempo exibido.
    pausedAtRef.current = Date.now();
    pausedRef.current = true;
    setPaused(true);
    clearTimers();
    setElapsedMs(elapsed());
    const task = (async () => {
      try {
        await recorder.stop();
        // O arquivo fecha na pausa; o proximo comeca em zero, entao o ao vivo
        // para aqui e o checkpoint da passada principal cobre o trecho.
        await stopLiveTranscription(activeRef.current?.id ?? '');
        const session = activeRef.current;
        if (!session) return;
        // Captura o arquivo do segmento antes de reabrir o microfone na retomada.
        let capturedUri = recorder.uri ?? undefined;
        if (!capturedUri) {
          const newest = newestRecorderFile();
          capturedUri = newest?.uri;
        }
        // Aloca o indice sincronamente: nenhum outro segmento toma o mesmo.
        const index = segmentIndexRef.current;
        segmentIndexRef.current += 1;
        const store = (async () => {
          try {
            // Uma gravacao por vez: o fallback para o arquivo mais recente do
            // recorder e seguro e cobre o uri zerado do expo-audio.
            await storeSegment(session.id, index, capturedUri, true);
          } catch (error) {
            console.warn('[dyarium] pause store error', String(error));
          }
        })();
        pendingSegmentsRef.current.push(store);
        store.finally(() => {
          pendingSegmentsRef.current = pendingSegmentsRef.current.filter((t) => t !== store);
        });
        void store.catch(() => undefined);
        await store;
      } catch (error) {
        console.warn('[dyarium] pause error', String(error));
        setError('Não foi possível pausar a gravação.');
      }
    })();
    pausingRef.current = task;
    try {
      await task;
    } finally {
      if (pausingRef.current === task) pausingRef.current = null;
    }
  }, [recorder, elapsed, clearTimers]);

  const unpause = useCallback(async () => {
    if (!activeRef.current || !pausedRef.current) return;
    try {
      // Se a pausa ainda esta fechando o segmento, espera: reabrir o microfone
      // antes disso disputaria o mesmo arquivo.
      if (pausingRef.current) await pausingRef.current;
      // Reabre o microfone com o mesmo modo decidido no inicio e recomeca a
      // captura num arquivo novo (o segmento anterior ja foi guardado).
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
        allowsBackgroundRecording: backgroundRecordingRef.current,
      });
      await recorder.prepareToRecordAsync(RECORDING_OPTIONS);
      recorder.record();
      // So desconta a pausa quando a captura realmente voltou.
      accumulatedPauseRef.current += Date.now() - pausedAtRef.current;
      pausedAtRef.current = 0;
      pausedRef.current = false;
      setPaused(false);
      startTimers();
    } catch (error) {
      // Mantem pausado: sem microfone aberto a sessao nao pode parecer ativa.
      console.warn('[dyarium] unpause error', String(error));
      setError('Não foi possível retomar a gravação.');
    }
  }, [recorder, startTimers]);

  const resume = useCallback(
    async (id: string) => {
      if (startingRef.current || activeRef.current) return;
      startingRef.current = true;
      setStarting(true);
      setError(null);
      let started = false;
      try {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) {
          setError('Permissão de microfone negada.');
          return;
        }
        const canRecordInBackground = await notificationPermissionGranted();
        const list = await listRecordings();
        const found = list.find((r) => r.id === id);
        if (!found) return;
        // Sem rotacao periodica, um app que morreu no meio deixa o audio no
        // arquivo vivo do recorder (fora da sessao). Ele e um ADTS valido ate
        // o ultimo quadro gravado: vira o segmento anterior antes de reabrir
        // o microfone, senao a retomada comecaria sem o trecho antigo.
        let startIndex = found.segmentCount;
        // Com varias sessoes interrompidas, o arquivo vivo e da mais recente.
        // Adota-lo numa sessao antiga moveria o audio da outra.
        const leftover = ownsLiveRecorderFile(found.id, list)
          ? newestRecorderFile()
          : null;
        if (leftover) {
          const stored = await storeSegment(found.id, startIndex, leftover.uri, false).catch(
            () => null,
          );
          if (stored) startIndex += 1;
        }
        const session: Recording = {
          ...found,
          segmentCount: startIndex,
          status: 'recording',
          updatedAt: new Date().toISOString(),
        };
        let previousMs = found.durationMs ?? 0;
        if (previousMs <= 0) {
          try {
            previousMs = aacDurationMs(verifySessionAudio(found.id).bytes);
          } catch {
            // Sem segmento valido ainda: o arquivo vivo, se houver, sera
            // incorporado no stop e a duracao vem do relogio em andamento.
          }
        }
        await beginSession(session, startIndex, canRecordInBackground, previousMs);
        started = true;
      } catch (error) {
        console.warn('[dyarium] resume error', String(error));
        setError('Não foi possível retomar a gravação.');
      } finally {
        startingRef.current = false;
        setStarting(false);
        if (!started) releaseMicrophone();
      }
    },
    [beginSession],
  );

  const finalizeInterrupted = useCallback(
    async (id: string) => {
      try {
        const list = await listRecordings();
        const found = list.find((r) => r.id === id);
        if (!found) return;
        const outUri = outputFileUri(id);

        // Sem rotacao automatica, o trecho que estava sendo gravado pode ter
        // ficado no arquivo vivo do recorder. Finalizar sem adota-lo perderia
        // a maior parte da gravacao interrompida; com outra sessao mais nova,
        // o arquivo e dela e nao pode ser movido.
        const leftover = ownsLiveRecorderFile(found.id, list)
          ? newestRecorderFile()
          : null;
        if (leftover) {
          await storeSegment(id, found.segmentCount, leftover.uri, false).catch(() => null);
        }

        let verified: { files: number; bytes: number };
        try {
          verified = verifySessionAudio(id);
        } catch {
          await upsertRecording({
            ...found,
            status: 'interrupted' as const,
            updatedAt: new Date().toISOString(),
          });
          setError('O áudio interrompido está incompleto e não pode ser finalizado.');
          return;
        }

        const size = await concatenateSegments(sessionDirUri(id), outUri, concatIO);
        if (size <= 0) {
          setError('Nenhum áudio foi recuperado. Verifique o microfone e tente de novo.');
          return;
        }
        const durationMs =
          found.durationMs && found.durationMs > 0
            ? found.durationMs
            : aacDurationMs(verified.bytes);
        const finished = markRecorded(
          { ...found, updatedAt: new Date().toISOString() },
          outUri,
          size,
          durationMs,
        );
        await upsertRecording(finished);
        await library.enqueue(finished);
      } catch {
        setError('Falha ao finalizar a gravação interrompida.');
      } finally {
        // Finalizar uma nota interrompida tambem encerra a sessao: o microfone
        // nao pode continuar reservado sem ninguem gravando.
        releaseMicrophone();
      }
    },
    [library],
  );

  useEffect(() => clearTimers, [clearTimers]);

  const value = useMemo<RecordingValue>(
    () => ({
      active,
      error,
      busy,
      starting,
      paused,
      pause,
      unpause,
      start,
      stop,
      resume,
      finalizeInterrupted,
      readMetering,
      rotate,
    }),
    [
      active,
      error,
      busy,
      starting,
      paused,
      pause,
      unpause,
      start,
      stop,
      resume,
      finalizeInterrupted,
      readMetering,
      rotate,
    ],
  );

  const live = useMemo<RecordingLiveValue>(() => ({ elapsedMs }), [elapsedMs]);

  useEffect(() => {
    bumpRender('recording.value');
  }, [value]);

  useEffect(() => {
    bumpRender('recording.live');
  }, [live]);

  return (
    <RecordingContext.Provider value={value}>
      <RecordingLiveContext.Provider value={live}>{children}</RecordingLiveContext.Provider>
    </RecordingContext.Provider>
  );
}

export function useRecording(): RecordingValue {
  const value = useContext(RecordingContext);
  if (!value) throw new Error('useRecording deve ser usado dentro de RecordingProvider');
  return value;
}

/** Tempo e nivel ao vivo: apenas a tela de gravacao usa isso. */
export function useRecordingLive(): RecordingLiveValue {
  const value = useContext(RecordingLiveContext);
  if (!value) throw new Error('useRecordingLive deve ser usado dentro de RecordingProvider');
  return value;
}
