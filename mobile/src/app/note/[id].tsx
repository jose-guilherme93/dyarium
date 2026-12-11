import { Ionicons } from '@expo/vector-icons';
import * as Battery from 'expo-battery';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { back, push } from '@/services/appNavigation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  ScrollView,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Text, TextInput } from '@/components/AppText';
import { Press } from '@/components/Press';

import { ConflictDialog } from '@/components/ConflictDialog';
import { AudioTransport } from '@/components/AudioTransport';
import { AudioWaveform } from '@/components/AudioWaveform';
import { FastModal } from '@/components/FastModal';
import { ChapterPages, isChapterPaginable } from '@/components/ChapterPages';
import { NoteBody } from '@/components/NoteBody';
import type { NoteBodyHandle } from '@/components/noteBodyTypes';
import { NoteMetaRow } from '@/components/NoteMetaRow';
import { AnalysisView } from '@/components/AnalysisView';
import { NoteMenu, type NoteProperty } from '@/components/NoteMenu';
import { NoteProperties } from '@/components/NoteProperties';
import { buildNoteHistory, type NoteEdit } from '@/core/noteHistory';
import { loadNoteRevisions } from '@/services/entries';
import { NotebookPicker } from '@/components/NotebookPicker';
import { TagPicker } from '@/components/TagPicker';
import { ProcessingSheet } from '@/components/ProcessingSheet';
import { FLAG_PROCESSING_HINT } from '@/core/flags';
import { authorLabel, effectiveAuthor } from '@/core/author';
import { CAPTURE_NOTEBOOK } from '@/core/transcriptCapture';

import { Screen } from '@/components/Screen';
import { STATUS_LABELS } from '@/components/StatusChip';
import { SyncedTranscript } from '@/components/SyncedTranscript';
import { bookPage, chapterNumber, CHAPTER_LABELS, formatWords } from '@/core/books';
import { toNoteAnalysis, toServerAnalysis } from '@/core/analysis';
import type { AnalysisRun } from '@/core/analysisRuns';
import { CHUNK_PROMPT_VERSION } from '@/core/analysisChunk';
import { stageLabel, type AnalysisStage } from '@/core/analysisStages';
import { ApiError, type ServerAnalysis } from '@/core/api';
import {
  cancelActivity,
  failActivity,
  finishActivity,
  startActivity,
} from '@/services/activity';
import { analysisModelById, type AnalysisModelInfo } from '@/core/analysisModels';
import { analysisProviderById, resolveAnalysisBaseUrl } from '@/core/providers';
import { analysisContentHash } from '@/core/analysisPrompt';
import { localAnalysisEnabled } from '@/core/features';
import { newId } from '@/core/id';
import { DEFAULT_NOTEBOOK_ID } from '@/core/notebooks';
import { checkpointPercent } from '@/core/transcription';
import {
  formatBytes,
  formatDateTime,
  formatDuration,
  noteDateIso,
  noteDateLabel,
  titleFontSize,
} from '@/core/format';
import { DEFAULT_IMAGE_WIDTH } from '@/core/image';
import { fontFamilyNative } from '@/core/typography';
import { noteBodyWithAudio, audioRefFromPath } from '@/core/noteAudio';
import { noteAudioNodes, sameNoteContent } from '@/core/noteDocument';
import { noteStats, type NoteStats } from '@/core/noteStats';
import { markdownToPlain } from '@/core/richText';
import type { AuthorRole, Recording, TranscriptSegment } from '@/core/types';
import {
  changedSegments,
  perHundred,
  rawTranscript,
  reviewIsCurrent,
  speechCounts,
} from '@/core/transcriptReview';
import { clearNoteConflict, keepMine } from '@/core/noteSync';
import { attachmentRefTarget } from '@/core/attachments';
import { BUILD_STAMP, mark, useRenderCount } from '@/dev/perf';

import {
  attachmentUri,
  downloadMissingImageSources,
  localAudioSource,
  localImageUri,
  resolveAudioSource,
  resolveImageSourcesLocal,
  saveLocalImage,
} from '@/services/attachments';
import { ensureAttachmentFromDrive } from '@/services/driveVault';
import { driveSessionState } from '@/services/driveAuth';
import { setPendingInsert } from '@/services/noteInsert';
import {
  fetchNoteAnalysis,
  hasServerConfig,
  pushNoteAnalysis,
  requestServerAnalysis,
} from '@/services/analysis';
import { subscribeAnalysis } from '@/services/analysisFeed';
import {
  getAnalysisRun,
  subscribeAnalysisRun,
  updateAnalysisRun,
  type AnalysisRunState,
} from '@/services/analysisRun';
import {
  DEFAULT_AUTHOR_SETTINGS,
  loadAuthorSettings,
  type AuthorSettings,
} from '@/services/authorSettings';
import { reviewRecording } from '@/services/transcriptReview';
import { installedAnalysisModels, isAnalysisModelInstalled } from '@/services/analysisModels';
import {
  getCachedAnalysis,
  getRecording,
  moveCachedAnalysis,
  saveAnalysisRuns,
  saveCachedAnalyses,
  upsertRecording,
  type CachedAnalysis,
} from '@/services/db';
import { directoryBytes, sessionDirectory } from '@/services/files';
import { pickImage } from '@/services/image';
import { rememberImageRatio } from '@/services/imageRatios';
import {
  analysisThreads,
  analyzeNote,
  localAnalysisAvailable,
} from '@/services/localAnalysis';
import {
  isTranscribing,
  maybeTranscribeLocally,
  stopTranscription,
  transcribeOnline,
} from '@/services/localTranscription';
import { enterNote, leaveNote } from '@/services/noteVisibility';
import { getAppFlag } from '@/services/db';
import { transcribeRecordingOnServer } from '@/services/transcripts';
import { transcriptionPlace } from '@/services/whisper';
import { fetchTheirs, syncNoteForcing } from '@/services/noteSync';
import { markSpan } from '@/services/trace';
import { useLibrary } from '@/state/LibraryContext';
import { useRecording } from '@/state/RecordingContext';
import { useAudioStack } from '@/state/useAudioStack';
import { usePlayAt, usePauseOnUnmount, usePlayback } from '@/state/PlaybackContext';
import { useNoteWork } from '@/state/useNoteWork';
import { useSettings } from '@/state/SettingsContext';
import {
  useTranscriptionProgress,
  useTranscriptionRunning,
} from '@/state/useTranscriptionProgress';
import { baseColors, fontSize, radius, spacing } from '@/theme/tokens';
import { useTheme, useThemedStyles } from '@/theme/ThemeContext';
import { defineStyles } from '@/theme/themedStyles';

/**
 * Tela da nota: sempre editavel (titulo e texto), com gravacao de audio embutida
 * e autosave. A nota nasce limpa: as acoes de formatacao so aparecem quando o
 * teclado esta aberto (editando). O menu da nota (tres pontinhos) sobe como uma
 * folha de detalhes com compartilhar, analise e propriedades. Ao sair, a nota e
 * enviada ou entra na fila de sync.
 */

/** Tetos do preview usado enquanto o editor nativo nao monta. */
const MEDIA_DELAY_MS = 400;

// Identidades estaveis para "sem midia". Sao passadas ao NoteBody memoizado:
// devolver `{}`/`[]` novos a cada fase faria a nota inteira re-renderizar aos
// 400 ms sem nada ter mudado.
const EMPTY_TRANSCRIPTS: Record<string, string> = {};
const EMPTY_AUDIO_SEGMENTS: Record<string, TranscriptSegment[]> = {};
const EMPTY_AUDIO_REFS: string[] = [];

/**
 * Junta fontes de imagem mantendo a identidade quando nada mudou.
 *
 * O `NoteBody` remonta os trechos com imagem inline quando o mapa troca de
 * identidade; devolver o mesmo objeto evita o piscar do editor quando a
 * varredura seguinte encontra exatamente as mesmas fontes.
 */
function mergeImageSources(
  current: Record<string, string>,
  next: Record<string, string>,
): Record<string, string> {
  let changed = false;
  const merged = { ...current };
  for (const [ref, uri] of Object.entries(next)) {
    if (merged[ref] === uri) continue;
    merged[ref] = uri;
    changed = true;
  }
  return changed ? merged : current;
}

function ToolButton({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
  const styles = useThemedStyles(baseStyles);

  return (
    <Press style={styles.tool} onPress={onPress} accessibilityLabel={label} hitSlop={6}>
      {children}
    </Press>
  );
}

/** Espera do resultado remoto enquanto a nota esta aberta (o sync tambem traz). */
const SERVER_POLL_MS = 5_000;
const SERVER_WAIT_MS = 3 * 60_000;

export default function NoteScreen() {
  const styles = useThemedStyles(baseStyles);
  const { colors } = useTheme();

  const { id, action, analysis: analysisParam } = useLocalSearchParams<{
    id: string;
    action?: string;
    analysis?: string;
  }>();
  const navigation = useNavigation();
  const library = useLibrary();
  const { start: startRecording } = useRecording();
  const {
    typography,
    setTypography,
    analysisModel,
    setAnalysisModel,
    analysisLowPower,
    setAnalysisLowPower,
    ready: settingsReady,
    analysisPlace,
    analysisProvider,
    analysisBaseUrl,
    analysisOnlineModel,
    reviewTranscript: reviewTranscriptEnabled,
    literalTranscript,
  } = useSettings();
  // Enquanto esta tela esta viva, a sincronizacao de fundo espera: a nota e
  // local e nao pode disputar SQLite/rede com o que o usuario esta fazendo.
  // Ao sair, a fila volta na hora: sem este kick o envio so acontecia no
  // intervalo de 15 s (ou quando o app ia para segundo plano).
  const kickRef = useRef(library.kick);
  useEffect(() => {
    kickRef.current = library.kick;
  }, [library.kick]);

  useEffect(() => {
    enterNote();
    // A fila volta a andar no fim da saida, depois do texto ser gravado (ver o
    // efeito de saida): disparar aqui disputava o SQLite com o ultimo autosave.
    return () => leaveNote();
  }, []);
  const { width: windowWidth } = useWindowDimensions();
  const note = useMemo(
    () => library.recordings.find((r) => r.id === id),
    [library.recordings, id],
  );
  const noteTags = useMemo(() => note?.tags ?? [], [note?.tags]);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [authorSettings, setAuthorSettings] = useState<AuthorSettings>(DEFAULT_AUTHOR_SETTINGS);
  // A lista de tags conhecidas varre todas as notas. So vale a pena quando o
  // seletor esta aberto: abrir/rolar a nota nao pode pagar essa varredura.
  const knownTags = useMemo(() => {
    if (!tagPickerOpen) return [];
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const recording of library.recordings) {
      for (const tag of recording.tags ?? []) {
        const key = tag.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        tags.push(tag);
      }
    }
    return tags.sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
  }, [library.recordings, tagPickerOpen]);
  const noteId = note?.id;
  useEffect(() => {
    let cancelled = false;
    void loadAuthorSettings().then((value) => {
      if (!cancelled) setAuthorSettings(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const liveTranscriptionPercent = useTranscriptionProgress(noteId);
  const localTranscribing = useTranscriptionRunning(noteId);
  // O trabalho pode estar no servidor: nesse caso nao ha porcentagem, mas o
  // card precisa dizer que algo esta acontecendo.
  const noteWork = useNoteWork(noteId);
  const transcribing = localTranscribing || noteWork?.kind === 'transcription';
  const transcribingWait =
    (noteWork?.kind === 'transcription' && noteWork.remote && noteWork.waiting) ||
    // O servidor pode estar transcrevendo sem atividade viva (app reaberto,
    // "parar de acompanhar"): a propria nota ainda diz que e dele e esta pendente.
    (note?.transcriptOrigin === 'server' && note?.transcriptStatus === 'pending');
  // Passada encerrada sem texto final: o card mostra a falha e o botao de
  // tentar de novo, em vez de parecer que ainda esta transcrevendo.
  const transcribingFailed = note?.transcriptStatus === 'failed' && !note?.hasTranscript;
  const transcriptionPercent =
    liveTranscriptionPercent > 0
      ? liveTranscriptionPercent
      : noteWork?.percent ?? checkpointPercent(note ?? {});
  // Player unico do app: um audio toca por vez, seja ele um no do corpo ou um
  // audio da pilha do servidor. O card de audio nao cria player proprio.
  // O corpo ja nasce com o documento migrado e o editor rico monta no primeiro
  // frame: a nota nunca troca de aparencia por causa de carregamento. A midia
  // (anexos, pilha de audios, segmentos) entra depois, porque e o JSON mais
  // pesado da nota, mas o texto e o campo nativo ja estao no lugar.
  const [body, setBody] = useState(() => (note ? noteBodyWithAudio(note) : ''));
  const isChapter = Boolean(note?.chapterKind);
  const chapterPaginable = isChapter && isChapterPaginable(body);
  const [mediaReady, setMediaReady] = useState(false);

  // Pilha de audios do servidor. O app nao grava varios audios numa nota, mas
  // le a pilha: os audios do dashboard aparecem aqui, cada um com a sua
  // transcricao. Tocar em um deles troca a fonte do mesmo player.
  // O cache JSON so e lido depois do primeiro frame; o hook sincroniza quando
  // ele chega, em vez de parsear no caminho de abrir a nota.
  const stack = useAudioStack(
    note &&
      (note.contentType?.startsWith('audio/') ||
        (note.serverAudios?.length ?? 0) > 0 ||
        /(^|\n)!audio\[/.test(body))
      ? note.entryId
      : undefined,
    mediaReady ? note?.serverAudios : undefined,
  );
  const player = usePlayback();
  const playAt = usePlayAt();
  /** Referencia do audio que esta no player (no do corpo ou id da pilha). */
  const [activeAudioRef, setActiveAudioRef] = useState<string | null>(null);
  /** Trecho inicial, quando a reproducao comecou por uma linha da transcricao. */
  const [activeAudioStartMs, setActiveAudioStartMs] = useState<number | null>(null);
  /** Audio cujo anexo esta sendo buscado agora (o card mostra o giro). */
  const [audioLoadingRef, setAudioLoadingRef] = useState<string | null>(null);
  /** Ultimo audio que nao pode ser aberto (o card mostra o aviso; tocar tenta de novo). */
  const [audioFailedRef, setAudioFailedRef] = useState<string | null>(null);

  const activateAudio = useCallback(
    (ref: string, uri: string, startMs?: number) => {
      setActiveAudioRef(ref);
      setActiveAudioStartMs(startMs ?? null);
      // O provider aponta a fonte (so quando muda) e busca o trecho na mesma
      // fila da thread principal, ja tocando.
      playAt(uri, (startMs ?? 0) / 1000);
    },
    [playAt],
  );

  const playStackAudio = useCallback(
    async (audioId: string, startMs?: number) => {
      const key = `stack:${audioId}`;
      if (activeAudioRef === key && startMs === undefined) {
        player.pause();
        return;
      }
      try {
        const uri = await attachmentUri(audioId);
        if (!uri) throw new Error('audio indisponivel');
        if (activeAudioRef === key) {
          // Mesmo audio: so pula. Recarregar a fonte jogaria o player no zero.
          playAt(uri, (startMs ?? 0) / 1000);
          return;
        }
        activateAudio(key, uri, startMs);
      } catch {
        Alert.alert('Áudio indisponível', 'Não foi possível abrir este áudio neste aparelho.');
      }
    },
    [activateAudio, activeAudioRef, player, playAt],
  );
  usePauseOnUnmount();
  useRenderCount('NoteScreen');
  // Marco de tempo: da abertura da nota ate o conteudo nativo aparecer.
  const [openedAt] = useState(() => Date.now());
  const [title, setTitle] = useState(() => note?.title ?? '');
  // Corpo trocado por fora ("ficar com o de la"): o editor monta uma vez com o
  // markdown que recebe, entao remontar e o que aplica o texto novo.
  const [editorKey, setEditorKey] = useState(0);
  // Imagens locais entram ja no primeiro render: se chegassem depois, os
  // trechos com foto inline remontariam no meio da leitura. O download do que
  // falta continua em segundo plano.
  const [imageSources, setImageSources] = useState<Record<string, string>>(() =>
    note ? resolveImageSourcesLocal(note.id, body, note.attachments ?? {}) : {},
  );
  // Foto recem-escolhida que ainda esta sendo recomprimida/gravada: o bloco ja
  // aparece no lugar, borrado e com giro, em vez de a nota ficar parada.
  const [imageLoading, setImageLoading] = useState<Record<string, boolean>>({});
  const [notebookPickerOpen, setNotebookPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [historyEdits, setHistoryEdits] = useState<NoteEdit[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | undefined>(undefined);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [processingOpen, setProcessingOpen] = useState(false);
  const [chapterReading, setChapterReading] = useState(() => chapterPaginable);
  const [chapterPages, setChapterPages] = useState<number | null>(null);
  // O corpo pode chegar depois do primeiro render (nota vinda do sync): o
  // capitulo passa a paginar assim que o texto existe, mas uma escolha manual
  // do leitor (lapis) manda mais que a automacao.
  const chapterToggledRef = useRef(false);
  useEffect(() => {
    if (chapterPaginable && !chapterToggledRef.current) setChapterReading(true);
  }, [chapterPaginable]);
  // A folha de processamento se apresenta sozinha uma vez. Depois disso o
  // icone continua abrindo os interruptores, mas nada aparece sem ser chamado.
  const offeredRef = useRef(false);
  useEffect(() => {
    if (!settingsReady || offeredRef.current) return;
    offeredRef.current = true;
    let alive = true;
    void getAppFlag(FLAG_PROCESSING_HINT)
      .then((hidden) => {
        if (alive && !hidden) setProcessingOpen(true);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [settingsReady]);
  const [menuBytes, setMenuBytes] = useState(0);
  const [menuStats, setMenuStats] = useState<NoteStats | null>(null);
  // Analise ja feita no servidor: o cache aparece na hora e a rede so atualiza.
  const [cachedAnalysis, setCachedAnalysis] = useState<CachedAnalysis | null>(null);
  // Diferencia "ainda nao verifiquei" de "verifiquei e nao ha analise": a
  // secao nao pisca "sem analise" enquanto o refresh silencioso acontece.
  const [analysisChecked, setAnalysisChecked] = useState(false);
  const [analysisBusy, setAnalysisBusy] = useState(false);
  /**
   * Documento vivo da passada local. Cada bloco composto aparece aqui antes de
   * a analise terminar, para o usuario ver o trabalho acontecendo.
   */
  const [liveAnalysis, setLiveAnalysis] = useState<ServerAnalysis | null>(null);
  /** Etapa da passada local: na fila, carregando, lendo ou escrevendo a frase. */
  const [analysisStage, setAnalysisStage] = useState<AnalysisStage | null>(null);
  /** Inicio do pedido ao servidor; o relogio conta na tela de analise. */
  const [serverStartedAt, setServerStartedAt] = useState<number | null>(null);
  const [serverAnalysisBusy, setServerAnalysisBusy] = useState(false);
  const [serverPending, setServerPending] = useState(false);
  const [serverInfo, setServerInfo] = useState<string | null>(null);
  const [hasServer, setHasServer] = useState(false);
  /** Progresso da passada por bloco: "12 de 34". */
  const [analysisProgress, setAnalysisProgress] = useState<{
    read: number;
    total: number;
  } | null>(null);
  // Estatisticas ao vivo: tempo, tokens/s (CPU trabalhando) e bateria. O
  // relogio que atualiza o tempo vive na tela de analise; aqui so chega o que
  // muda por bloco, para a nota nao re-renderizar a cada segundo.
  const [analysisLive, setAnalysisLive] = useState<{
    elapsedMs: number;
    tokens: number;
    battery: number | null;
  } | null>(null);
  const [analysisStartedAt, setAnalysisStartedAt] = useState<number | null>(null);
  const [analysisLast, setAnalysisLast] = useState<{
    elapsedMs: number;
    tokensPerSecond: number;
    batteryDelta: number | null;
    threads: number;
  } | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const analysisBatteryStartRef = useRef<number | null>(null);
  /** A tela de analise esta aberta? Define se o andamento chega a interface. */
  const analysisOpenRef = useRef(false);
  /** Ultimo estado vivo da passada, para a tela nao abrir vazia. */
  const analysisLiveDocRef = useRef<ServerAnalysis | null>(null);
  const analysisProgressRef = useRef<{ read: number; total: number } | null>(null);
  const analysisTokensRef = useRef(0);
  useEffect(() => {
    analysisOpenRef.current = analysisOpen;
    if (!analysisOpen || !analysisBusy) return;
    // Reabrir no meio da passada mostra o ultimo bloco composto em vez de
    // "sem analise" ate o proximo bloco terminar.
    if (analysisLiveDocRef.current) setLiveAnalysis(analysisLiveDocRef.current);
    if (analysisProgressRef.current) setAnalysisProgress(analysisProgressRef.current);
    setAnalysisLive((current) => ({
      elapsedMs: current?.elapsedMs ?? 0,
      tokens: analysisTokensRef.current,
      battery: current?.battery ?? analysisBatteryStartRef.current ?? null,
    }));
  }, [analysisOpen, analysisBusy]);
  /** "Parar" da passada local em andamento (o servico devolve o handle). */
  const analysisStopRef = useRef<() => void>(() => undefined);
  // A analise local nasce antes do upload: ate o entryId existir, a chave e o
  // id da gravacao; depois ela e movida para a chave definitiva do servidor.
  const analysisKey = note?.entryId ?? note?.id ?? '';
  const noteLocalId = note?.id ?? '';
  // Ao reabrir a nota no meio da passada, o andamento vem do store do servico
  // (a tela que iniciou pode ter sido desmontada). Reabrir agora mostra etapa,
  // blocos e o documento parcial em vez de "sem analise" ate o fim.
  useEffect(() => {
    if (!analysisKey) return undefined;
    const apply = (run: AnalysisRunState | null) => {
      if (!run) return;
      setAnalysisBusy(run.busy);
      setAnalysisStage(run.stage);
      setAnalysisProgress(run.progress);
      setAnalysisLive(run.live);
      setAnalysisStartedAt(run.startedAt);
      setAnalysisError(run.error);
      setLiveAnalysis(run.liveDoc);
      setServerAnalysisBusy(run.serverBusy);
      setServerPending(run.serverPending);
      setServerStartedAt(run.serverStartedAt);
      setServerInfo(run.serverInfo);
      if (run.stop) analysisStopRef.current = run.stop;
      if (run.last) setAnalysisLast(run.last);
    };
    apply(getAnalysisRun(analysisKey));
    return subscribeAnalysisRun(analysisKey, apply);
  }, [analysisKey]);
  // `isAnalysisModelInstalled` lista/estatiza os modelos: so vale a pena quando
  // o menu (que mostra o aviso) vai abrir, nunca no caminho de abrir a nota.
  const localAnalysisReady = useMemo(
    () =>
      analysisOpen &&
      localAnalysisEnabled() &&
      localAnalysisAvailable() &&
      isAnalysisModelInstalled(analysisModel),
    [analysisModel, analysisOpen],
  );
  // O documento vivo (passada local) vence a copia guardada enquanto ela roda.
  const analysisDoc = useMemo(() => {
    if (liveAnalysis) return liveAnalysis;
    if (cachedAnalysis && cachedAnalysis.entryId === analysisKey) return cachedAnalysis.analysis;
    return null;
  }, [liveAnalysis, cachedAnalysis, analysisKey]);
  const analysisView = useMemo(() => toNoteAnalysis(analysisDoc), [analysisDoc]);
  // Reabrir a nota com a analise do servidor ainda rodando: a atividade do
  // centro de atividade e a fonte que sobrevive ao unmount. Derivado no render
  // (sem setState em efeito) para a ficha nao abrir como se nada estivesse
  // acontecendo ate o resultado chegar.
  const remoteAnalysisWork =
    noteWork?.kind === 'analysis' && noteWork.remote && !analysisView;
  // De onde veio a analise exibida: o app assina como "aparelho"; o servidor
  // distingue o proprio pipeline ("servidor") de um provedor ("API").
  const analysisOrigin = liveAnalysis
    ? 'aparelho'
    : cachedAnalysis && cachedAnalysis.entryId === analysisKey
      ? cachedAnalysis.origin === 'local' || cachedAnalysis.analysis.origin === 'app'
        ? 'aparelho'
        : cachedAnalysis.analysis.origin === 'api'
          ? 'API'
          : 'servidor'
      : undefined;
  // A analise guardada e de uma versao anterior do texto? So a local tem hash.
  const analysisSimplified = cachedAnalysis?.analysis.model === 'local-fallback';
  const analysisStale = useMemo(() => {
    if (!analysisOpen || !cachedAnalysis) return false;
    // Analise do aparelho, mesmo que tenha sido enviada ao servidor.
    const fromDevice =
      cachedAnalysis.origin === 'local' || cachedAnalysis.analysis.origin === 'app';
    if (!fromDevice) return false;
    // Prompt do bloco mudou: a analise antiga pode ter sido feita com regras
    // piores (nomes inventados, por exemplo). Melhor refazer.
    if (cachedAnalysis.analysis.prompt_version !== CHUNK_PROMPT_VERSION) return true;
    if (!cachedAnalysis.contentHash) return true;
    // O hash cobre texto + transcricao: uma revisao ou retranscricao nova
    // invalida a analise, mesmo com o corpo igual.
    const serverTranscript = (note?.serverAudios ?? [])
      .map((audio) => audio.transcript?.text?.trim() ?? '')
      .filter(Boolean)
      .join('\n\n');
    const currentTranscript = (note?.transcript ?? '').trim() || serverTranscript;
    const current = analysisContentHash({
      title: title.trim() || (note?.title ?? ''),
      text: body,
      transcript: currentTranscript,
    });
    return current !== cachedAnalysis.contentHash;
  }, [cachedAnalysis, title, body, note?.title, note?.transcript, note?.serverAudios, analysisOpen]);

  // Enquanto analisa com a tela fechada, nada e publicado na interface: o
  // usuario pode estar digitando na nota. O tempo ao vivo e a bateria sobem na
  // tela de analise, que tem o proprio relogio e le a bateria ao abrir.
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState('');
  const [viewerSrc, setViewerSrc] = useState<string | null>(null);
  /**
   * Altura do teclado.
   *
   * O app usa `adjustNothing` (o plugin nativo), entao e ele que reserva o
   * espaco do teclado para a barra de acoes nao ficar coberta. A nota NAO rola
   * sozinha: quem cuida do cursor e o Android, e rolar para o topo do trecho
   * (medido pelo bloco, nao pelo cursor) fazia a nota pular sem motivo.
   */
  const [keyboardPad, setKeyboardPad] = useState(0);
  /** Abertura do menu adiada ate o teclado terminar de sair. */
  const menuOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      setKeyboardPad(event.endCoordinates.height);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardPad(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  useEffect(
    () => () => {
      if (menuOpenTimerRef.current) clearTimeout(menuOpenTimerRef.current);
    },
    [],
  );

  const initializedRef = useRef(false);  const actionDoneRef = useRef(false);
  const dirtyRef = useRef(false);
  /**
   * Primeira emissao do editor: ela pode ser so o corpo normalizado da abertura.
   * Nessa hora comparamos o documento canonico, e nao so o fim das linhas.
   */
  const pristineBodyRef = useRef(true);
  const editingRef = useRef(false);
  const leavingRef = useRef(false);
  const bodyRef = useRef(body);
  const bodySaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * Autosave pendente.
   *
   * Separado do timer: o timer morre quando dispara, mas a gravacao ainda pode
   * estar na fila. Enquanto houver gravacao pendente, uma versao que chega do
   * servidor nao pode remontar o editor.
   */
  const savePendingRef = useRef(false);
  /** Gravacoes da fila ainda em andamento; o booleano so cai quando zera. */
  const pendingSavesRef = useRef(0);
  /**
   * Fila de gravacoes da nota.
   *
   * O autosave do texto, o do titulo e a saida chamam `updateNote`; em paralelo,
   * cada chamada le e escreve a mesma linha no SQLite e a segunda encontra o
   * banco ocupado ("database is locked"). Uma fila por tela mantem a ordem e
   * entrega o texto mais novo por ultimo.
   */
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const titleRef = useRef(title);
  useEffect(() => {
    titleRef.current = title;
  }, [title]);
  const editorRef = useRef<NoteBodyHandle>(null);
  const statusRef = useRef(note?.status);
  useEffect(() => {
    statusRef.current = note?.status;
  }, [note?.status]);
  const submitRef = useRef(library.submitNote);
  const updateRef = useRef(library.updateNote);
  const refreshRef = useRef(library.refresh);
  useEffect(() => {
    submitRef.current = library.submitNote;
    updateRef.current = library.updateNote;
    refreshRef.current = library.refresh;
  }, [library.submitNote, library.updateNote, library.refresh]);
  // Espera o editor entregar o HTML pendente antes de desmontar/navegar. O teto
  // evita travar a tela se o evento se perder.
  const flushEditor = useCallback(async () => {
    const flush = editorRef.current?.flush;
    if (!flush) return;
    await Promise.race([
      flush().catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 300)),
    ]);
  }, []);

  /**
   * Grava titulo/texto em fila.
   *
   * Serializa as gravacoes da nota (autosave do texto, do titulo e saida) para
   * nao haver duas leituras+escritas concorrentes da mesma linha no SQLite.
   * Erro de gravacao e best-effort: o texto continua em memoria e a saida
   * tenta de novo.
   */
  const saveNote = useCallback(
    (patch: { title?: string; text?: string }) => {
      if (!noteId) return Promise.resolve();
      const id = noteId;
      pendingSavesRef.current += 1;
      savePendingRef.current = true;
      const run = saveChainRef.current
        .then(() => updateRef.current(id, patch))
        .catch(() => undefined)
        .then(() => {
          pendingSavesRef.current = Math.max(0, pendingSavesRef.current - 1);
          // Uma gravacao antiga terminando nao pode liberar a reidratacao
          // enquanto outra ainda esta na fila.
          savePendingRef.current = pendingSavesRef.current > 0;
        });
      saveChainRef.current = run;
      return run;
    },
    [noteId],
  );



  // Volta por gesto/tecla do sistema nao passa pelo `goBack`: espera o editor
  // entregar as ultimas teclas antes de desmontar a nota. O `goBack` da tela ja
  // faz o flush e marca `leavingRef`, entao o listener apenas libera a acao.
  const flushingBackRef = useRef(false);
  const replayRemovalRef = useRef(false);
  /** Janela do toque duplo: a saida so e despachada depois dela. */
  const removalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (event) => {
      if (replayRemovalRef.current || leavingRef.current) return;
      event.preventDefault();
      if (flushingBackRef.current) return;
      flushingBackRef.current = true;
      // Fecha o teclado antes de a view nativa ser destruida (desmontar um
      // campo aberto travava a thread de UI na transicao).
      editorRef.current?.blur?.();
      Keyboard.dismiss();
      void flushEditor().finally(() => {
        // Um segundo "voltar" durante a janela morre no `flushingBackRef`
        // acima, em vez de sair da nota e fechar o app. Só entao a acao real
        // e despachada, uma unica vez.
        removalTimerRef.current = setTimeout(() => {
          removalTimerRef.current = null;
          replayRemovalRef.current = true;
          navigation.dispatch(event.data.action);
        }, 400);
      });
    });
    return () => {
      unsubscribe();
      if (removalTimerRef.current) clearTimeout(removalTimerRef.current);
      removalTimerRef.current = null;
    };
  }, [flushEditor, navigation]);
  // Handlers estaveis: o editor (memoizado) nao pode re-renderizar a cada tecla.
  const handleTitleChange = useCallback((value: string) => {
    const next = value.replace(/\n/g, ' ');
    // O campo reemite o titulo ao montar; sem isto abrir a nota a marcava como
    // suja e acordava o auto-sync do Drive.
    if (next === titleRef.current) return;
    dirtyRef.current = true;
    // O titulo quebra linha visualmente, mas continua sendo uma linha logica.
    setTitle(next);
  }, []);

  const handleBodyChange = useCallback(
    (markdown: string) => {
      // O editor reemite o conteudo ao montar, normalizado (sem espacos no fim).
      // Isso nao e edicao: sem o guarda, abrir a nota a marcava como suja e o sync
      // reenviava o texto local por cima do que foi editado no dashboard.
      if (markdown.trimEnd() === bodyRef.current.trimEnd()) {
        // So mudou o espaco do fim: o texto e o mesmo, mas o registro precisa
        // acompanhar, senao o editor e reescrito e o cursor do usuario se
        // perde.
        bodyRef.current = markdown;
        return;
      }
      // A primeira emissao pode trazer outras normalizacoes (audio antigo que
      // vira no, largura de imagem canonica). Compara o documento inteiro uma
      // unica vez; depois disso, qualquer diferenca e digitacao.
      if (pristineBodyRef.current) {
        pristineBodyRef.current = false;
        if (sameNoteContent(markdown, bodyRef.current)) {
          bodyRef.current = markdown;
          return;
        }
      }
      dirtyRef.current = true;
      bodyRef.current = markdown;
      // Nao atualiza `body` durante a digitacao: o estado da tela re-renderiza o
      // cabeçalho, contadores e a barra, competindo com o editor nativo. A tela
      // usa `bodyRef` para salvar e so materializa o estado ao sair do editor.
      if (bodySaveTimer.current) clearTimeout(bodySaveTimer.current);
      savePendingRef.current = true;
      bodySaveTimer.current = setTimeout(() => {
        bodySaveTimer.current = null;
        void saveNote({ title: titleRef.current, text: bodyRef.current });
      }, 1200);
    },
    [saveNote],
  );

  // Perder o foco entrega o texto pendente.
  // Conflito: o servidor recusou a gravacao porque o campo ja mudou no
  // dashboard. Nada foi sobrescrito; aqui o usuario decide.
  // O dialogo aparece enquanto houver conflito; "decidir depois" esconde sem
  // resolver, e volta a aparecer se o conflito continuar la.
  const conflictFields = note?.syncConflict ?? [];
  const [conflictSnoozed, setConflictSnoozed] = useState<string | null>(null);
  const conflictKey = `${note?.id ?? ''}:${conflictFields.join(',')}`;
  const conflictOpen = conflictFields.length > 0 && conflictSnoozed !== conflictKey;

  const handleKeepMine = useCallback(async () => {
    if (!noteId || !note) return;
    // O nucleo guarda as versoes que o servidor devolveu: com as antigas o
    // proximo sync tomaria 409 de novo e o dialogo voltaria.
    const saved = await keepMine(note, () => getRecording(noteId), syncNoteForcing).catch(() => undefined);
    if (!saved) return;
    await upsertRecording(saved);
    await library.refresh();
  }, [library, note, noteId]);

  const handleTakeTheirs = useCallback(async () => {
    if (!noteId || !note) return;
    const theirs = await fetchTheirs(note).catch(() => undefined);
    if (!theirs) return;
    const fresh = (await getRecording(noteId)) ?? note;
    await upsertRecording(
      clearNoteConflict({
        ...fresh,
        title: theirs.title ?? fresh.title,
        recordedAt: theirs.recordedAt ?? fresh.recordedAt,
        text: theirs.markdown,
        titleVersion: theirs.titleVersion,
        recordedAtVersion: theirs.recordedAtVersion,
        bodyVersion: theirs.bodyVersion,
        // O que veio de la ja esta no servidor: nada a reenviar.
        noteDirty: undefined,
      }),
    );
    setTitle(theirs.title ?? fresh.title);
    setBody(theirs.markdown);
    setEditorKey((value) => value + 1);
    await library.refresh();
  }, [library, note, noteId]);

  /**
   * Tira o foco do editor antes de sair.
   *
   * Desmontar um campo nativo com o teclado aberto travava a thread de UI na
   * transicao ("pisca tudo preto"/ANR). Fechar o teclado primeiro libera a
   * conexao de input antes de a view ser destruida.
   */
  const blurEditor = useCallback(() => {
    editorRef.current?.blur?.();
    Keyboard.dismiss();
  }, []);

  const goBack = useCallback(() => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    blurEditor();
    void flushEditor().finally(() => {
      back();
    });
  }, [blurEditor, flushEditor]);

  useEffect(() => {
    bodyRef.current = body;
  }, [body]);

  // Edicao vinda do servidor (dashboard) com a nota aberta: o pull atualiza o
  // banco e aqui o editor e reidratado. Nao toca em quem esta editando
  // (`noteDirty`) nem em conflito em aberto, e ignora quando o texto e o mesmo
  // (o sync do proprio app tambem muda a versao).
  const shownBodyVersion = useRef<string | undefined>(note?.bodyVersion);
  useEffect(() => {
    if (!note || note.noteDirty || (note.syncConflict?.length ?? 0) > 0) return;
    // Enquanto o usuario digita (ou o autosave local esta pendente), o texto
    // local vence. Aplicar uma versao do servidor aqui remontava o editor e
    // jogava o cursor para o comeco do texto.
    if (editingRef.current || savePendingRef.current || bodySaveTimer.current) return;
    if (note.bodyVersion === shownBodyVersion.current) return;
    shownBodyVersion.current = note.bodyVersion;
    if ((note.text ?? '') === bodyRef.current) return;
    setBody(note.text ?? '');
    setEditorKey((value) => value + 1);
  }, [note]);

  // Audio anexado depois da abertura (a gravacao terminou em segundo plano
  // enquanto esta tela ja existia): a nota chega pela biblioteca com o
  // marcador novo no texto, mas o editor tem estado proprio e `bodyVersion`
  // so muda pelo servidor. Aplica apenas quando o corpo aberto ganhou um
  // audio que ainda nao esta nele, sem tocar em quem esta digitando.
  useEffect(() => {
    if (!note) return;
    if (editingRef.current || savePendingRef.current || bodySaveTimer.current) return;
    const migrated = noteBodyWithAudio(note);
    if (migrated === bodyRef.current) return;
    const openRefs = new Set(noteAudioNodes(bodyRef.current).map((node) => node.ref));
    if (!noteAudioNodes(migrated).some((node) => !openRefs.has(node.ref))) return;
    bodyRef.current = migrated;
    setBody(migrated);
    setEditorKey((value) => value + 1);
  }, [note]);

  // Ao voltar de outra tela (gravacao, por exemplo), a nota pode ter ganhado um
  // no novo no corpo. Reler do banco e remontar o editor e o que mostra o audio
  // entre os textos, sem esperar a proxima abertura.
  //
  // So depois de a tela ter saido de foco: no primeiro foco (logo apos montar)
  // o banco ainda tem o texto anterior a migracao do audio para o corpo, e
  // reidratar ali remontava o documento inteiro logo na abertura.
  useEffect(() => {
    if (!noteId) return undefined;
    let wentAway = false;
    const unsubscribeBlur = navigation.addListener('blur', () => {
      wentAway = true;
    });
    const unsubscribeFocus = navigation.addListener('focus', () => {
      if (!wentAway) return;
      wentAway = false;
      void (async () => {
        // O autosave pendente gravaria o texto antigo (sem o audio) por cima:
        // cancela o timer e espera a fila ja iniciada terminar. So entao le o
        // banco, para o corpo novo nao ser reidratado no meio de uma gravacao.
        if (bodySaveTimer.current) {
          clearTimeout(bodySaveTimer.current);
          bodySaveTimer.current = null;
        }
        await saveChainRef.current.catch(() => undefined);
        savePendingRef.current = pendingSavesRef.current > 0;
        const fresh = await getRecording(noteId).catch(() => null);
        if (!fresh || pendingSavesRef.current > 0) return;
        const text = noteBodyWithAudio(fresh);
        if (text === bodyRef.current) {
          // O texto nao mudou: a gravacao foi cancelada e o corpo continua
          // como esta.
          return;
        }
        // A tela volta com o editor aberto (a gravacao abriu por cima dele).
        // O texto do banco e o da gravacao: ele tem prioridade sobre o que
        // esta no editor, senao o audio nao apareceria no corpo.
        editingRef.current = false;
        savePendingRef.current = false;
        bodyRef.current = text;
        setBody(text);
        setEditorKey((value) => value + 1);
      })().catch(() => undefined);
    });
    return () => {
      unsubscribeBlur();
      unsubscribeFocus();
    };
  }, [navigation, noteId]);

  // Fonte de cada audio do documento: arquivo local da nota, cache local, o
  // cofre do Drive (sob demanda) ou o servidor. Resolvido so quando o usuario
  // toca em tocar; o login nao baixa audio nenhum.
  const attachmentsRef = useRef<Record<string, string>>({});
  useEffect(() => {
    attachmentsRef.current = mediaReady ? (note?.attachments ?? {}) : {};
  }, [mediaReady, note]);
  const resolveRemoteAudio = useCallback(
    async (ref: string): Promise<string | null> => {
      // O cofre vem antes do servidor: quem entrou pelo Drive tem a nota la, e
      // o servidor pode nem estar configurado.
      if (noteId && driveSessionState() === 'connected') {
        try {
          const fromDrive = await ensureAttachmentFromDrive(noteId, attachmentRefTarget(ref));
          const uri = fromDrive.uri ?? localAudioSource(noteId, ref, attachmentsRef.current);
          if (uri) return uri;
        } catch {
          // Cofre vencido/indisponivel agora: a nota ainda pode ter o audio no
          // servidor, entao a busca continua em vez de desistir.
        }
      }
      return resolveAudioSource(noteId ?? '', ref, attachmentsRef.current);
    },
    [noteId],
  );

  // Transcricao de cada audio, por referencia. A pilha do servidor traz a de
  // cada anexo; a gravacao local usa a transcricao da propria nota.
  const audioTranscripts = useMemo(() => {
    if (!mediaReady) return EMPTY_TRANSCRIPTS;
    const map: Record<string, string> = {};
    // A pilha e revalidada em segundo plano; usar o estado dela (e nao so o
    // cache da nota) faz a transcricao aparecer no card assim que chega.
    for (const audio of stack.audios) {
      const text = audio.transcript?.text?.trim();
      if (text) map[`attachment:${audio.id}`] = text;
    }
    const localName = note?.filePath?.split('/').pop()?.split('?')[0];
    if (localName && note?.transcript?.trim()) {
      map[`local:${localName}`] = note.transcript.trim();
    }
    if (note?.serverAttachmentId && note.transcript?.trim()) {
      map[`attachment:${note.serverAttachmentId}`] = note.transcript.trim();
    }
    return Object.keys(map).length > 0 ? map : EMPTY_TRANSCRIPTS;
  }, [mediaReady, note, stack.audios]);

  // Referencias do audio da propria nota: e o unico com transcricao completa
  // (tela com edicao por trecho) e o unico que recebe o progresso local. A
  // mesma gravacao pode aparecer como `local:<arquivo>` (antes do upload) ou
  // como `attachment:<id>` (depois), entao o card casa pelos dois.
  const ownAudioRefs = useMemo(() => {
    if (!mediaReady) return EMPTY_AUDIO_REFS;
    const refs = new Set<string>();
    const localRef = audioRefFromPath(note?.filePath);
    if (localRef) {
      refs.add(localRef);
      const name = localRef.slice('local:'.length);
      const attachmentId = note?.attachments?.[name];
      if (attachmentId) refs.add(`attachment:${attachmentId}`);
    }
    if (note?.serverAttachmentId) refs.add(`attachment:${note.serverAttachmentId}`);
    return refs.size > 0 ? [...refs] : EMPTY_AUDIO_REFS;
  }, [mediaReady, note]);

  // Segmentos por referencia: a previa de cinco linhas e a edicao por trecho
  // dependem deles; sem segmentos o card mostra o texto simples.
  const audioSegments = useMemo(() => {
    if (!mediaReady) return EMPTY_AUDIO_SEGMENTS;
    const map: Record<string, TranscriptSegment[]> = {};
    for (const audio of stack.audios) {
      const list = audio.transcript?.segments;
      if (list && list.length > 0) map[`attachment:${audio.id}`] = list;
    }
    const own = note?.transcriptSegments;
    if (own && own.length > 0) {
      for (const ref of ownAudioRefs) map[ref] = own;
    }
    return Object.keys(map).length > 0 ? map : EMPTY_AUDIO_SEGMENTS;
  }, [mediaReady, note, ownAudioRefs, stack.audios]);

  const playBodyAudio = useCallback(
    async (ref: string, startMs?: number) => {
      const play = (uri: string) => {
        if (activeAudioRef === ref) {
          // Mesmo audio: so pula para o trecho. Trocar a fonte de novo faria o
          // player voltar ao comeco (o "sempre reinicia" da transcricao).
          playAt(uri, (startMs ?? 0) / 1000);
          return;
        }
        activateAudio(ref, uri, startMs);
      };

      // O que ja esta no aparelho toca na hora, sem piscar carregando.
      const local = localAudioSource(noteId ?? '', ref, attachmentsRef.current);
      if (local) {
        setAudioFailedRef(null);
        play(local);
        return;
      }

      setAudioFailedRef(null);
      setAudioLoadingRef(ref);
      try {
        const uri = await resolveRemoteAudio(ref);
        if (!uri) throw new Error('audio indisponivel');
        play(uri);
      } catch {
        // A nota guarda a falha e tenta de novo no proximo toque/abertura; o
        // anexo nao e marcado como baixado, entao a nova tentativa vale.
        setAudioFailedRef(ref);
        Alert.alert('Áudio indisponível', 'Não foi possível abrir este áudio neste aparelho.');
      } finally {
        setAudioLoadingRef((current) => (current === ref ? null : current));
      }
    },
    [activateAudio, activeAudioRef, playAt, resolveRemoteAudio],
  );

  // Callback estavel: o NoteBody e memoizado e um lambda inline anularia a
  // memoizacao a cada render da tela (inclusive ao digitar no titulo).
  const handlePlayAudio = useCallback(
    (ref: string, startMs?: number) => void playBodyAudio(ref, startMs),
    [playBodyAudio],
  );

  // As imagens que faltam baixam em segundo plano. Agrupa os avisos num unico
  // render: varias fotos chegando juntas nao devem re-renderizar a nota varias
  // vezes seguidas.
  const pendingImageSourcesRef = useRef<Record<string, string>>({});
  const imageSourcesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueImageSource = useCallback((ref: string, uri: string) => {
    pendingImageSourcesRef.current[ref] = uri;
    if (imageSourcesTimerRef.current) return;
    imageSourcesTimerRef.current = setTimeout(() => {
      imageSourcesTimerRef.current = null;
      const next = pendingImageSourcesRef.current;
      pendingImageSourcesRef.current = {};
      setImageSources((current) => ({ ...current, ...next }));
    }, 50);
  }, []);
  useEffect(
    () => () => {
      if (imageSourcesTimerRef.current) clearTimeout(imageSourcesTimerRef.current);
    },
    [],
  );

  // Hidrata o texto depois do primeiro frame: sem parse de documento, sem
  // disco e sem rede no caminho da navegacao.
  useEffect(() => {
    if (!note || initializedRef.current) return undefined;
    initializedRef.current = true;
    setTitle(note.title);
    // Nota antiga (ou gravacao criada fora da tela): o audio vivia em
    // `filePath`/na pilha do servidor. Ele vira no do corpo na primeira
    // abertura, que e o que faz o player aparecer entre os textos. O corpo ja
    // nasce no estado com esse documento (lazy useState); aqui so sincronizamos
    // o ref quando o valor ainda nao foi o inicial (nota que apareceu depois da
    // biblioteca).
    const migrated = noteBodyWithAudio(note);
    const currentBody = bodyRef.current;
    bodyRef.current = migrated;
    if (migrated !== currentBody) setBody(migrated);
    setImageSources((current) =>
      mergeImageSources(
        current,
        resolveImageSourcesLocal(note.id, migrated, note.attachments ?? {}),
      ),
    );
    mark('note.ready_ms', Date.now() - openedAt);
    markSpan('note.ready', 'ui', openedAt, Date.now(), {
      chars: (note.text ?? '').length,
    });
    if (__DEV__) {
      console.log('[perf] note.corpo', {
        bundle: BUILD_STAMP,
        chars: (note.text ?? '').length,
        linhas: (note.text ?? '').split('\n').length,
      });
    }
  }, [note, openedAt]);

  // Midia (segmentos, anexos, pilha de audios) entra depois do editor. Sao os
  // JSONs mais pesados da nota e nao podem disputar o primeiro frame. O corpo e
  // o editor ja estao completos; esta fase nao troca o texto nem remonta nada.
  useEffect(() => {
    if (mediaReady) return undefined;
    const wait = Math.max(0, MEDIA_DELAY_MS - (Date.now() - openedAt));
    const timer = setTimeout(() => setMediaReady(true), wait);
    return () => clearTimeout(timer);
  }, [mediaReady, openedAt]);

  // As imagens que faltam baixam em segundo plano, uma vez por abertura. Antes
  // a varredura rodava de novo a cada mudanca da nota (autosave, versao do
  // servidor), repetindo disco e rede enquanto a nota estava aberta.
  const downloadsStartedRef = useRef(false);
  useEffect(() => {
    if (!note || !mediaReady || downloadsStartedRef.current) return undefined;
    downloadsStartedRef.current = true;
    const attachments = note.attachments ?? {};
    if (__DEV__) {
      console.log('[perf] note.fotos', { fotos: Object.keys(attachments).length });
    }
    void downloadMissingImageSources(
      note.id,
      bodyRef.current,
      attachments,
      queueImageSource,
      // Imagem de nota restaurada do cofre nao esta no servidor: busca no
      // Drive, so aquele anexo, com o mesmo estado de erro do audio.
      (id) =>
        driveSessionState() === 'connected'
          ? ensureAttachmentFromDrive(note.id, id)
              .then((loaded) => loaded.uri)
              .catch(() => null)
          : Promise.resolve(null),
    ).catch(() => undefined);
    mark('note.images_ms', Date.now() - openedAt);
    markSpan('note.images', 'file', openedAt, Date.now());
    return undefined;
  }, [mediaReady, note, openedAt, queueImageSource]);

  // Autosave local (debounced). A montagem nao grava: abrir uma nota nao pode
  // virar escrita no banco (e a nota nem mudou).
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!noteId) return undefined;
    if (!mountedRef.current) {
      mountedRef.current = true;
      return undefined;
    }
    // Abrir uma nota nao e edicao. O editor pode reemitir o corpo normalizado
    // (inclusive o audio antigo que vira no do documento); gravar isso marcaria
    // a nota como recente e o servidor subiria updated_at sem ninguem editar.
    if (!dirtyRef.current) return undefined;
    const timer = setTimeout(() => {
      void saveNote({ title: titleRef.current, text: bodyRef.current });
    }, 600);
    return () => clearTimeout(timer);
  }, [body, noteId, saveNote, title]);

  // Ao sair: grava e envia. Roda so depois da transicao de volta, para o trabalho
  // (DB, enqueue, rede) nao competir com a animacao nem com o desmonte das
  // views nativas da nota.
  useEffect(() => {
    if (!noteId) return undefined;
    const id = noteId;
    return () => {
      if (bodySaveTimer.current) {
        clearTimeout(bodySaveTimer.current);
        bodySaveTimer.current = null;
      }
      const title = titleRef.current;
      const text = bodyRef.current;
      const dirty = dirtyRef.current;
      const status = statusRef.current;
      const timer = setTimeout(() => {
        // Sem edicao nao ha o que gravar: sair de uma nota recem-aberta nao pode
        // mudar o updated_at (nem no aparelho nem no servidor).
        if (!dirty && status !== 'draft') {
          kickRef.current();
          return;
        }
        // Entra na mesma fila dos autosaves: a gravacao de saida e a ultima e
        // nao pode correr em paralelo com uma que ainda esta indo para o banco.
        void saveChainRef.current
          .then(() => updateRef.current(id, { title, text }))
          .then(() => {
            if (dirty || status === 'draft') return submitRef.current(id);
            return undefined;
          })
          .then(() => refreshRef.current())
          .then(() => kickRef.current())
          .catch(() => undefined);
      }, 0);
      // O timer nao e cancelado no unmount (a tela ja saiu): o trabalho
      // continua e a fila de sync assume.
      void timer;
    };
  }, [noteId]);

  // Analise: le o cache do aparelho assim que a nota abre (offline-first) e so
  // busca a versao do servidor quando o menu abre, sem gerar nada.
  const localNoteId = note?.id;
  const noteEntryId = note?.entryId;
  useEffect(() => {
    if (!localNoteId) return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      void (async () => {
        let item: CachedAnalysis | null = null;
        if (noteEntryId) {
          const definitive = await getCachedAnalysis(noteEntryId);
          const pending = await getCachedAnalysis(localNoteId);
          if (pending?.origin === 'local') {
            if (definitive?.origin === 'local') {
              item = definitive;
            } else {
              // Analise local feita antes do upload: ela vence e passa a morar na
              // chave definitiva.
              await moveCachedAnalysis(localNoteId, noteEntryId);
              item = { ...pending, entryId: noteEntryId };
            }
          } else {
            item = definitive ?? pending;
          }
        } else {
          item = await getCachedAnalysis(localNoteId);
        }
        if (alive) setCachedAnalysis(item);
      })()
        .catch(() => {
          // Cache local e best-effort: sem ele a ficha fica sem analise.
        })
        .finally(() => {
          if (alive) setAnalysisChecked(true);
        });
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [localNoteId, noteEntryId]);

  // A tela nao pede analise ao servidor para exibir: a ficha le sempre o banco
  // local. O sync (pull) guarda as atualizacoes e avisa por aqui.
  const aliveRef = useRef(true);
  useEffect(
    () => () => {
      aliveRef.current = false;
    },
    [],
  );

  useEffect(() => {
    let alive = true;
    void hasServerConfig()
      .then((value) => {
        if (alive) setHasServer(value);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(
    () =>
      subscribeAnalysis((entryId) => {
        if (analysisKey === '') return;
        if (entryId !== analysisKey && entryId !== noteLocalId) return;
        void getCachedAnalysis(analysisKey)
          .then((item) => {
            if (!item) return;
            setCachedAnalysis(item);
            setServerPending(false);
            setServerStartedAt(null);
            // A analise do servidor chegou: a atividade de acompanhamento
            // deixa de estar "rodando" no card e no centro de atividade.
            if (noteLocalId) cancelActivity(`analysis:${noteLocalId}`, 'Análise pronta');
            updateAnalysisRun(analysisKey, {
              serverBusy: false,
              serverPending: false,
              serverStartedAt: null,
              serverInfo: null,
            });
          })
          .catch(() => undefined);
      }),
    [analysisKey, noteLocalId],
  );

  /**
   * Revisa a transcricao com a IA local antes da analise, quando ligado. O
   * texto cru do whisper fica em cada trecho; `revised` e o que a analise le.
   * Best-effort: sem modelo ou sem transcricao, a nota analisa o texto cru.
   */
  const ensureTranscriptReview = useCallback(
    async (current: Recording, model: AnalysisModelInfo): Promise<Recording> => {
      const segments = current.transcriptSegments ?? [];
      if (segments.length === 0) return current;
      if (!reviewTranscriptEnabled || !localAnalysisAvailable()) return current;
      if (!isAnalysisModelInstalled(model.id)) return current;
      if (
        reviewIsCurrent(current.transcriptReview, literalTranscript, segments)
      ) {
        return current;
      }
      // A revisao grava e sincroniza janela a janela: o texto troca na tela
      // antes do fim da passada, e o que ja foi feito nao se perde.
      return reviewRecording(current, model, {
        literal: literalTranscript,
        lowPower: analysisLowPower,
        title: titleRef.current.trim() || current.title,
      });
    },
    [reviewTranscriptEnabled, literalTranscript, analysisLowPower],
  );

  // Analise no aparelho so quando o usuario escolheu o aparelho. Nos outros
  // lugares a nota espera quem foi escolhido; nada troca de motor em silencio.
  const localAnalysisAllowed = localAnalysisEnabled() && analysisPlace === 'device';
  // O botao remoto aparece quando o servidor e o lugar escolhido, a nota ja
  // existe la e ha servidor configurado.
  const serverAnalysisAllowed =
    analysisPlace === 'server' && Boolean(note?.entryId) && hasServer;
  // Enquanto o cache local nao foi lido, a ficha mostra carregamento em vez de
  // "sem analise" piscando.
  const analysisLoading = !analysisChecked && !analysisView && !analysisBusy;
  // Parcial: o contrato preve completar; o mesmo botao continua a passada.
  const analysisPartial = analysisView?.coverage?.partial === true;

  // Analise sob demanda no aparelho: nada de rede e nada de texto saindo daqui.
  // Le bloco por bloco e compoe o documento; com uma analise parcial o mesmo
  // botao retoma do primeiro bloco que faltou.
  const handleAnalyzeLocal = useCallback(async () => {
    const target = note;
    if (!target || analysisBusy) return;
    const online = analysisPlace === 'online';
    if (analysisPlace !== 'device' && !online) {
      setProcessingOpen(true);
      return;
    }
    if (online && (analysisOnlineModel.trim() === '' || resolveAnalysisBaseUrl(analysisProvider, analysisBaseUrl) === '')) {
      setAnalysisError('Escolha o provedor e o modelo em Opções > Processamento.');
      return;
    }
    // Diagnostico sem conteudo: so os booleanos que decidem o botao.
    if (__DEV__) {
      console.log('[analysis] press', {
        online,
        available: localAnalysisAvailable(),
        model: analysisModel,
        installed: isAnalysisModelInstalled(analysisModel),
        resume: analysisPartial,
      });
    }
    if (!online && !localAnalysisAvailable()) {
      setAnalysisError(
        'Este build não tem o motor de análise local. Instale o development build mais recente.',
      );
      return;
    }
    // Usa o modelo escolhido; se ele nao estiver baixado, cai para qualquer
    // modelo instalado em vez de deixar o botao sem resposta. Online nao usa
    // modelo no aparelho.
    let model: AnalysisModelInfo | null = null;
    if (!online) {
      const selected = analysisModelById(analysisModel);
      const installed = installedAnalysisModels().map((item) => item.id);
      model =
        selected && installed.includes(selected.id)
          ? selected
          : installed.length > 0
            ? analysisModelById(installed[0]) ?? null
            : null;
      if (!model) {
        setAnalysisError('Baixe um modelo de análise em Ajustes > Transcrição e modelos.');
        return;
      }
      if (model.id !== analysisModel) {
        void setAnalysisModel(model.id).catch(() => undefined);
      }
    }
    const engineModelId = online
      ? `${analysisProvider}:${analysisOnlineModel}`
      : (model as AnalysisModelInfo).id;
    // Usa o que esta na tela agora, nao a copia que a biblioteca carregou:
    // o texto digitado ainda pode nao ter sido salvo, e a analise precisa dele.
    const liveTitle = titleRef.current.trim() || target.title;
    const liveBody = bodyRef.current;
    const key = target.entryId ?? target.id;
    setAnalysisError(null);
    setAnalysisLast(null);
    setLiveAnalysis(null);
    setAnalysisStage(null);
    setServerPending(false);
    setServerStartedAt(null);
    setAnalysisProgress({ read: 0, total: 0 });
    analysisBatteryStartRef.current = null;
    analysisLiveDocRef.current = null;
    analysisProgressRef.current = null;
    analysisTokensRef.current = 0;
    setAnalysisLive({ elapsedMs: 0, tokens: 0, battery: null });
    const attemptStarted = new Date();
    setAnalysisStartedAt(attemptStarted.getTime());
    updateAnalysisRun(key, {
      busy: true,
      stage: null,
      progress: { read: 0, total: 0 },
      live: { elapsedMs: 0, tokens: 0, battery: null },
      liveDoc: null,
      startedAt: attemptStarted.getTime(),
      error: null,
      last: null,
      stop: null,
    });
    void Battery.getBatteryLevelAsync()
      .then((level) => {
        if (level < 0) return;
        analysisBatteryStartRef.current = level;
        if (analysisOpenRef.current) {
          setAnalysisLive((current) => (current ? { ...current, battery: level } : current));
        }
      })
      .catch(() => undefined);
    setAnalysisBusy(true);
    let run: Omit<AnalysisRun, 'id' | 'entryId'> | null = null;
    try {
      // Le a transcricao mais nova do banco; a copia em memoria pode estar
      // atrasada. Se a nota veio do servidor com varios audios, junta o texto
      // de todos eles.
      let fresh = await getRecording(target.id).catch(() => null);
      // A revisao roda antes: e o texto revisado que a analise le. Sem revisao
      // ligada, ou sem modelo local, a nota analisa o texto cru. Online nao
      // revisa no aparelho.
      try {
        if (fresh && model) fresh = await ensureTranscriptReview(fresh, model);
      } catch (error) {
        console.warn(
          '[review] falhou',
          error instanceof Error ? error.message : 'erro desconhecido',
        );
      }
      if (!fresh) throw new Error('nota indisponivel');

      const serverTranscripts = (fresh.serverAudios ?? [])
        .map((audio) => audio.transcript?.text?.trim() ?? '')
        .filter(Boolean)
        .join('\n\n');
      const liveTranscript = (fresh.transcript?.trim() || serverTranscripts).trim();
      const plainBody = markdownToPlain(liveBody).trim();
      if (!plainBody && !liveTranscript.trim()) {
        setAnalysisError('Esta nota ainda não tem texto ou transcrição para analisar.');
        return;
      }

      // Metricas da revisao e da fala sao calculadas uma vez e entram tanto no
      // documento vivo quanto no final.
      const segments = fresh.transcriptSegments ?? [];
      const review = fresh.transcriptReview;
      const counts = speechCounts(rawTranscript(segments, fresh.transcript));
      const extras = {
        comprehension: review && review.comprehension >= 0 ? review.comprehension : undefined,
        comprehensionSource: review && review.comprehension >= 0 ? 'review' : undefined,
        revisedSegments: review && review.comprehension >= 0 ? changedSegments(segments) : undefined,
        stutterRate: perHundred(counts.stutter, counts.words),
        hesitationRate: perHundred(counts.hesitation, counts.words),
      };

      const pass = await analyzeNote(
        {
          id: target.id,
          text: liveBody,
          transcript: liveTranscript,
          transcriptSegments: segments,
          author: fresh.author,
        },
        model,
        {
          entryKey: key,
          title: liveTitle,
          lowPower: analysisLowPower,
          online,
          engineKey: online ? engineModelId : undefined,
          restart: !analysisPartial,
          failureAction: {
            label: 'Abrir nota',
            run: () => push({ pathname: '/note/[id]', params: { id: target.id } }),
          },
          // O andamento so chega a interface com a tela de analise aberta. Com
          // ela fechada o usuario esta livre para digitar; a passada continua
          // no servico e o resultado entra no cache no fim.
          onProgress: (progress) => {
            analysisProgressRef.current = { read: progress.read, total: progress.total };
            analysisTokensRef.current = progress.tokens;
            // O store recebe sempre: se a tela for desmontada, a proxima
            // abertura hidrata o mesmo andamento.
            updateAnalysisRun(key, {
              progress,
              live: {
                elapsedMs: 0,
                tokens: progress.tokens,
                battery: analysisBatteryStartRef.current,
              },
            });
            if (!analysisOpenRef.current) return;
            setAnalysisProgress(progress);
            setAnalysisLive((current) => ({
              elapsedMs: current?.elapsedMs ?? 0,
              tokens: progress.tokens,
              battery: current?.battery ?? analysisBatteryStartRef.current ?? null,
            }));
          },
          onStage: (stage) => {
            setAnalysisStage(stage);
            updateAnalysisRun(key, { stage });
          },
          onStopHandle: (stop) => {
            analysisStopRef.current = stop;
            updateAnalysisRun(key, { stop });
          },
          // Cada bloco composto aparece na ficha antes do fim da passada.
          onPartial: (doc) => {
            const live = toServerAnalysis(doc, engineModelId, extras);
            analysisLiveDocRef.current = live;
            updateAnalysisRun(key, { liveDoc: live });
            if (analysisOpenRef.current) setLiveAnalysis(live);
          },
        },
      );

      if (__DEV__) {
        console.log('[analysis] pass', {
          blocks: pass.plan.blocks.length,
          read: pass.doc.blocksRead,
          complete: pass.complete,
          rejected: pass.rejected,
          ms: pass.wallMs,
        });
      }

      const analysis = toServerAnalysis(pass.doc, engineModelId, extras);

      if (pass.doc.blocksRead === 0) {
        // Nenhum bloco utilizavel: nao ha analise. A leitura simplificada nao
        // substitui: nao sobe ao servidor nem entra no historico como analise.
        setAnalysisError('Não foi possível analisar esta nota. Tente de novo ou troque o modelo.');
        updateAnalysisRun(key, {
          error: 'Não foi possível analisar esta nota. Tente de novo ou troque o modelo.',
        });
        run = {
          runtime: online ? 'online' : 'local',
          provider: online ? analysisProvider : 'llama.cpp',
          model: engineModelId,
          attempt: 1,
          outcome: 'invalid_json',
          startedAt: attemptStarted.toISOString(),
          finishedAt: new Date().toISOString(),
          durationMs: pass.wallMs,
          inputTextChars: plainBody.length,
          inputTranscriptChars: liveTranscript.length,
          inputImages: 0,
          promptTokens: pass.promptTokens,
          completionTokens: pass.completionTokens,
          tokensPerSecond: pass.predictedPerSecond,
          threads: analysisThreads(analysisLowPower),
        };
        return;
      }

      const item: CachedAnalysis = {
        entryId: key,
        title: liveTitle,
        recordedAt: target.recordedAt,
        origin: 'local',
        contentHash: pass.contentHash,
        analysis,
      };
      // Mostra o resultado na hora: a gravacao no SQLite nao pode segurar a
      // interface (uma transacao concorrente ja travou essa espera antes).
      setCachedAnalysis(item);
      setAnalysisChecked(true);
      setLiveAnalysis(null);
      const endLevel = await Battery.getBatteryLevelAsync().catch(() => -1);
      const startLevel = analysisBatteryStartRef.current;
      const batteryDelta =
        startLevel !== null && endLevel >= 0 ? (endLevel - startLevel) * 100 : null;
      const last = {
        elapsedMs: pass.wallMs,
        tokensPerSecond: pass.predictedPerSecond,
        batteryDelta,
        threads: analysisThreads(analysisLowPower),
      };
      setAnalysisLast(last);
      updateAnalysisRun(key, { last });
      await saveCachedAnalyses([item]).catch(() => {
        setAnalysisError('Análise feita, mas não foi possível guardar no aparelho.');
      });
      // A nota ja existe no servidor e a analise esta completa: leva o JSON
      // derivado junto. Parcial fica so no aparelho ate o Continuar terminar.
      if (target.entryId && pass.complete) {
        void pushNoteAnalysis(target.entryId, analysis).catch(() => undefined);
      }

      run = {
        runtime: online ? 'online' : 'local',
        provider: online ? analysisProvider : 'llama.cpp',
        model: engineModelId,
        attempt: 1,
        outcome: pass.complete ? 'ok' : 'partial',
        startedAt: attemptStarted.toISOString(),
        finishedAt: new Date().toISOString(),
        durationMs: pass.wallMs,
        inputTextChars: plainBody.length,
        inputTranscriptChars: liveTranscript.length,
        inputImages: (liveBody.match(/!\[[^\]]*\]\([^)]*\)/g) ?? []).length,
        promptTokens: pass.promptTokens,
        completionTokens: pass.completionTokens,
        tokensPerSecond: pass.predictedPerSecond,
        threads: online ? 0 : analysisThreads(analysisLowPower),
        batteryDeltaPct: batteryDelta ?? undefined,
      };
    } catch (error) {
      // Sem conteudo no log: so a mensagem tecnica do motor.
      console.warn(
        '[analysis] falhou',
        error instanceof Error ? error.message : 'erro desconhecido',
      );
      setAnalysisError('Não foi possível analisar esta nota no aparelho.');
      updateAnalysisRun(key, { error: 'Não foi possível analisar esta nota no aparelho.' });
    } finally {
      if (run) {
        void saveAnalysisRuns([{ ...run, id: newId('run_'), entryId: key }]).catch(() => {
          console.warn('[analysis] diagnostico nao gravado');
        });
      }
      setAnalysisBusy(false);
      setAnalysisProgress(null);
      setAnalysisLive(null);
      setLiveAnalysis(null);
      setAnalysisStage(null);
      setAnalysisStartedAt(null);
      analysisLiveDocRef.current = null;
      analysisProgressRef.current = null;
      analysisTokensRef.current = 0;
      updateAnalysisRun(key, {
        busy: false,
        stage: null,
        progress: null,
        live: null,
        liveDoc: null,
        startedAt: null,
        stop: null,
      });
    }
  }, [
    note,
    analysisBusy,
    analysisModel,
    analysisLowPower,
    analysisPartial,
    setAnalysisModel,
    ensureTranscriptReview,
    localAnalysisAllowed,
    setProcessingOpen,
    analysisPlace,
    analysisProvider,
    analysisBaseUrl,
    analysisOnlineModel,
  ]);

  // Analise remota a pedido: o servidor enfileira e responde 202. O resultado
  // chega pelo mesmo caminho do sync (guardado no banco); enquanto a nota esta
  // aberta, consultamos so esta entrada ate ela aparecer.
  const handleAnalyzeServer = useCallback(async () => {
    const target = note;
    if (!target?.entryId || serverAnalysisBusy) return;
    if (!analysisPlace || analysisPlace === 'off') {
      setProcessingOpen(true);
      return;
    }
    if (!hasServer) {
      setAnalysisError('Configure o servidor para analisar esta nota lá.');
      return;
    }
    const entryId = target.entryId;
    const entryTitle = titleRef.current.trim() || target.title;
    const serverStartedAt = Date.now();
    setAnalysisError(null);
    setServerInfo(null);
    setServerStartedAt(serverStartedAt);
    setServerPending(true);
    setServerAnalysisBusy(true);
    updateAnalysisRun(entryId, {
      serverBusy: true,
      serverPending: true,
      serverStartedAt,
      serverInfo: null,
      error: null,
    });
    const analysisActivity = `analysis:${target.id}`;
    // O servidor nao relata progresso: a atividade existe para o usuario ver
    // que a analise esta rodando la, no card e no centro de atividade.
    startActivity({
      id: analysisActivity,
      kind: 'analysis',
      title: entryTitle,
      detail: 'No servidor',
      stop: {
        label: 'Parar de acompanhar',
        run: () => cancelActivity(analysisActivity, 'Segue no servidor'),
      },
    });
    try {
      // O servidor valida o provedor antes de enfileirar; nada do conteudo da
      // nota sai daqui, so o id que ele ja tem.
      await requestServerAnalysis(entryId);
      setServerInfo('Análise enviada ao servidor. Aguardando o resultado.');
      const started = Date.now();
      while (aliveRef.current && Date.now() - started < SERVER_WAIT_MS) {
        await new Promise((resolve) => setTimeout(resolve, SERVER_POLL_MS));
        if (!aliveRef.current) return;
        const analysis = await fetchNoteAnalysis({
          entryId,
          title: entryTitle,
          recordedAt: target.recordedAt,
        });
        if (analysis) {
          setCachedAnalysis({
            entryId,
            title: entryTitle,
            recordedAt: target.recordedAt,
            analysis,
            origin: 'server',
          });
          setAnalysisChecked(true);
          setServerPending(false);
          setServerInfo(null);
          updateAnalysisRun(entryId, { serverPending: false, serverInfo: null });
          finishActivity(analysisActivity, 'Análise pronta');
          return;
        }
      }
      if (aliveRef.current) {
        const info = 'O servidor ainda está analisando. O resultado aparece quando chegar.';
        setServerInfo(info);
        updateAnalysisRun(entryId, { serverInfo: info });
      }
    } catch (error) {
      if (!aliveRef.current) return;
      if (error instanceof ApiError) {
        const message = error.message?.trim();
        if (error.status === 409) setAnalysisError('Análise desligada no servidor.');
        else if (error.status === 502) {
          setAnalysisError(message || 'O provedor de IA do servidor não respondeu.');
        } else if (error.status === 404) {
          setAnalysisError('Esta nota ainda não chegou ao servidor.');
        } else {
          setAnalysisError('Não foi possível pedir a análise ao servidor.');
        }
      } else {
        setAnalysisError('Sem conexão com o servidor.');
      }
      failActivity(analysisActivity, 'A análise não chegou');
      setServerPending(false);
      updateAnalysisRun(entryId, {
        serverPending: false,
        error: 'Não foi possível pedir a análise ao servidor.',
      });
    } finally {
      if (aliveRef.current) {
        setServerAnalysisBusy(false);
        setServerPending(false);
        setServerStartedAt(null);
      }
      updateAnalysisRun(entryId, {
        serverBusy: false,
        serverStartedAt: null,
      });
    }
  }, [note, serverAnalysisBusy, analysisPlace, hasServer, setProcessingOpen]);

  const handleStopAnalysis = useCallback(() => {
    analysisStopRef.current();
  }, []);

  // Ficha da nota: soma os arquivos locais ao abrir a folha de detalhes.
  const openMenu = useCallback(() => {
    // O menu mostra contadores/propriedades: materializa o corpo mais novo que
    // ficou em `bodyRef` durante a digitacao. Sem mudanca, o estado atual fica:
    // trocar a identidade remontaria todas as views do corpo a toa.
    setBody((current) => (current === bodyRef.current ? current : bodyRef.current));
    setMenuStats(null);
    // A folha ocupa o rodape: fecha o teclado para ela nao nascer atras dele.
    // Se o teclado esta aberto, espera a animacao de saida terminar; abrir a
    // folha junto fazia o padding do modal encolher durante a entrada (a folha
    // parecia cortar a altura).
    const keyboardOpen = Keyboard.isVisible();
    Keyboard.dismiss();
    if (keyboardOpen) {
      if (menuOpenTimerRef.current) clearTimeout(menuOpenTimerRef.current);
      menuOpenTimerRef.current = setTimeout(() => {
        menuOpenTimerRef.current = null;
        setMenuOpen(true);
      }, 180);
    } else {
      setMenuOpen(true);
    }
    // Somar arquivos lista a pasta da nota: faz depois da animacao da folha,
    // nao no caminho do toque.
    if (noteId) {
      setTimeout(() => {
        setMenuBytes(directoryBytes(sessionDirectory(noteId)));
      }, 50);
    }
  }, [noteId]);

  // Vindo do centro de atividade: abre a tela de analise ja com o resultado.
  const analysisParamDoneRef = useRef(false);
  useEffect(() => {
    if (analysisParam !== '1' || !note?.id || analysisParamDoneRef.current || note?.chapterKind)
      return undefined;
    analysisParamDoneRef.current = true;
    const timer = setTimeout(() => setAnalysisOpen(true), 350);
    return () => clearTimeout(timer);
  }, [analysisParam, note?.id, note?.chapterKind]);

  // Contagens da ficha: calculadas quando a folha abre, com o texto que esta
  // na tela. Sem isso os campos "Palavras" e "Caracteres" ficavam em "..." para
  // sempre. O trabalho sai do caminho da animacao.
  useEffect(() => {
    if (!propertiesOpen || !noteId) return undefined;
    let alive = true;
    setHistoryLoading(true);
    setHistoryError(undefined);
    void loadNoteRevisions(noteId)
      .then((revisions) => {
        if (!alive) return;
        setHistoryEdits(buildNoteHistory(revisions, bodyRef.current || '', new Date().toISOString()));
      })
      .catch(() => {
        if (alive) setHistoryError('sem histórico agora');
      })
      .finally(() => {
        if (alive) setHistoryLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [propertiesOpen, noteId]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      if (alive) setMenuStats(noteStats(bodyRef.current));
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [menuOpen, noteId]);

  /**
   * Transcricao local sob demanda.
   *
   * Nao comeca sozinha ao abrir a nota: uma nota de 15 min prenderia a CPU (e
   * o microfone) mesmo quando o usuario so queria ler. O botao do card inicia
   * e o mesmo botao para.
   */
  const handleTranscribe = useCallback(async () => {
    if (!noteId) return;
    const place = await transcriptionPlace();
    if (place.place === 'disabled') {
      // Desligada: a tela de processamento mostra onde mudar.
      setProcessingOpen(true);
      return;
    }
    if (place.place === 'server' && place.needsServer) {
      // Servidor escolhido mas nao conectado: a nota nao tem como chegar la.
      // Abre a escolha (Aparelho/Online) em vez de prometer um envio que nao
      // existe; nenhuma etapa pode depender de um ambiente que saiu.
      push('/processing');
      return;
    }
    if (place.blocked && place.unsupported) {
      // Este build nao tem o motor do aparelho: a escolha precisa ser online.
      push('/processing');
      return;
    }
    if (place.place === 'device' && place.needsModel) {
      // Escolhido para o aparelho, mas falta o modelo: um toque leva direto ao
      // download, sem repetir a folha que o usuario ja respondeu.
      push('/transcription');
      return;
    }
    if (place.place === 'online' && place.needsKey) {
      setProcessingOpen(true);
      return;
    }
    if (place.place === 'server') {
      const result = await transcribeRecordingOnServer(note);
      if (result.status === 'ready') {
        await library.refresh();
        return;
      }
      if (result.status === 'queued') {
        Alert.alert('Transcrição no servidor', 'A fila do servidor foi criada. O texto chega pelo sync.');
        return;
      }
      if (result.status === 'no_entry') {
        // Sem entrada no servidor esta etapa nao comeca agora. Em vez de
        // prometer um envio que pode nem existir (servidor parado, modo
        // Drive), mostra onde escolher: aparelho e online resolvem sozinhos.
        setProcessingOpen(true);
        return;
      }
      if (result.status === 'no_server') {
        Alert.alert('Transcrição no servidor', 'Sem conexão com o servidor.');
        return;
      }
      if (result.code === 409) {
        Alert.alert('Transcrição no servidor', 'A transcrição está desligada no servidor.');
      } else if (result.code === 502) {
        Alert.alert(
          'Transcrição no servidor',
          'O provedor de transcrição do servidor não respondeu. Verifique a chave na web.',
        );
      } else if (result.code === 404) {
        Alert.alert('Transcrição no servidor', 'O servidor não encontrou o áudio desta nota.');
      } else {
        Alert.alert('Transcrição no servidor', 'O servidor não aceitou o pedido. Tente de novo.');
      }
      return;
    }
    // Aparelho ou online: este cliente transcreve agora.
    const outcome =
      place.place === 'online'
        ? await transcribeOnline(noteId)
        : await maybeTranscribeLocally(noteId);
    if (outcome && outcome.reason === 'invalid_key') {
      Alert.alert('Provedor online', 'A chave do provedor não foi aceita. Confira em Opções > Processamento.');
    }
    // Transcricao nova com a revisao ligada: ja sai revisada, sem o usuario
    // precisar abrir a analise.
    if (reviewTranscriptEnabled) {
      try {
        const current = await getRecording(noteId);
        const model = analysisModelById(analysisModel);
        if (current && model && isAnalysisModelInstalled(model.id)) {
          await ensureTranscriptReview(current, model);
        }
      } catch {
        // best-effort: a analise revisa depois
      }
    }
  }, [
    noteId,
    note,
    library,
    reviewTranscriptEnabled,
    analysisModel,
    ensureTranscriptReview,
    setProcessingOpen,
  ]);

  const handleStopTranscribe = useCallback(() => {
    if (!noteId) return;
    void stopTranscription(noteId);
  }, [noteId]);

  const handleRecord = useCallback(() => {
    if (!noteId) return;
    // Libera a CPU e o microfone antes de gravar: uma transcricao rodando
    // atrasava o inicio da gravacao.
    if (isTranscribing(noteId)) void stopTranscription(noteId);
    // O microfone abre no mesmo toque e a tela de gravacao entra na frente. O
    // texto e a posicao do cursor sao resolvidos por tras, sem segurar o audio.
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    const started = startRecording();
    push({
      pathname: '/record',
      params: { noteId, from: 'note' },
    });
    // Ler o HTML do editor e esperar o microfone abrir sao trabalhos pesados:
    // fazer os dois juntos atrasava o prepare. O flush so comeca quando a
    // sessao ja esta ativa. A posicao so e lida quando a gravacao termina;
    // ate la o texto ja entrou no banco. Sem cursor, o audio vai para o fim.
    void started
      .then(() => flushEditor())
      .then(() =>
        dirtyRef.current
          ? saveNote({
              title: titleRef.current,
              text: bodyRef.current,
            })
          : Promise.resolve(),
      )
      .then(() => Promise.resolve(editorRef.current?.getInsertPosition() ?? null))
      .then((at) => {
        if (at) setPendingInsert(noteId, at);
      })
      .catch(() => undefined);
  }, [flushEditor, noteId, saveNote, startRecording]);

  // Abre a transcricao completa. O player e o mesmo, entao o audio continua
  // exatamente do ponto em que esta (sem parar nem recomecar).
  const openTranscript = useCallback(() => {
    if (!noteId) return;
    push({ pathname: '/transcript/[id]', params: { id: noteId } });
  }, [noteId]);

  // Toque longo num trecho da previa: abre a transcricao completa ja editando
  // aquela frase.
  const editTranscript = useCallback(
    (startMs: number) => {
      if (!noteId) return;
      push({
        pathname: '/transcript/[id]',
        params: { id: noteId, edit: String(Math.max(0, Math.round(startMs))) },
      });
    },
    [noteId],
  );

  const handleAddImage = useCallback(async () => {
    if (!noteId) return;
    /** No inserido com a foto do seletor, ainda sem arquivo local. */
    let pending: { ref: string } | null = null;

    const discardPending = () => {
      if (!pending) return;
      const ref = pending.ref;
      pending = null;
      editorRef.current?.removeImage(ref);
      setImageLoading((current) => {
        const next = { ...current };
        delete next[ref];
        return next;
      });
      setImageSources((current) => {
        const next = { ...current };
        delete next[ref];
        return next;
      });
    };

    try {
      // O seletor entrega a foto original antes de recomprimir/gravar: o no
      // entra na hora com a imagem borrada e o giro, e o resto acontece atras.
      const picked = await pickImage((preview) => {
        const ref = `local:${preview.localName}`;
        pending = { ref };
        if (preview.height > 0) {
          rememberImageRatio(preview.uri, preview.width / preview.height);
        }
        setImageSources((current) => ({ ...current, [ref]: preview.uri }));
        setImageLoading((current) => ({ ...current, [ref]: true }));
        editorRef.current?.insertImage(
          preview.uri,
          ref,
          preview.name,
          DEFAULT_IMAGE_WIDTH,
          preview.width,
          preview.height,
        );
      });
      if (!picked) {
        discardPending();
        return;
      }
      // Salva e insere local. O upload fica para o sync ao sair da nota:
      // esperar a rede aqui deixava o seletor fechado e a nota travada.
      const name = await saveLocalImage(
        noteId,
        picked.bytes,
        picked.mimeType,
        picked.localName,
      );
      const persistSrc = `local:${name}`;
      const displaySrc = localImageUri(noteId, name);
      if (!displaySrc) throw new Error('arquivo local da imagem indisponivel');
      if (picked.height > 0) {
        rememberImageRatio(displaySrc, picked.width / picked.height);
      }
      // A previa precisa saber que esta referencia aponta para o arquivo local;
      // o markdown em si carrega so `local:`/`attachment:`.
      setImageSources((current) => ({ ...current, [persistSrc]: displaySrc }));
      setImageLoading((current) => ({ ...current, [persistSrc]: false }));
      pending = null;
      dirtyRef.current = true;
    } catch (error) {
      discardPending();
      // Antes o erro era engolido e tocar em "Adicionar foto" nao fazia nada.
      // O detalhe fica fora da tela do usuario (sem caminho nem conteudo).
      if (__DEV__) console.warn('[dyarium] falha ao anexar foto', String(error));
      Alert.alert('Não foi possível anexar a foto', 'Tente de novo em instantes.');
    }
  }, [noteId]);

  // Toque na imagem: abre maior, para conferir. Fecha ao tocar em qualquer lugar.
  const handleImageOpen = useCallback((src: string) => {
    if (src) setViewerSrc(src);
  }, []);
  const closeViewer = useCallback(() => setViewerSrc(null), []);

  // Abre o campo de link ja com o link do clipboard, quando houver.
  const openLinkModal = useCallback(async () => {
    try {
      const text = (await Clipboard.getStringAsync()).trim();
      if (/^(https?:\/\/|www\.)\S+$/i.test(text)) setLinkValue(text);
    } catch {
      // clipboard indisponivel
    }
    setLinkOpen(true);
  }, []);

  const submitLink = useCallback(() => {
    const value = linkValue.trim();
    setLinkOpen(false);
    setLinkValue('');
    if (!value || !noteId) return;
    const url = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    editorRef.current?.insertLink(url);
    dirtyRef.current = true;
  }, [linkValue, noteId]);

  // Acao pedida pela tela inicial (texto/imagem/link): roda uma vez, quando a
  // nota ja esta na tela.
  useEffect(() => {
    if (actionDoneRef.current || !noteId) return undefined;
    actionDoneRef.current = true;
    const timer = setTimeout(() => {
      if (action === 'text') editorRef.current?.focus();
      else if (action === 'image') void handleAddImage();
      else if (action === 'link') void openLinkModal();
    }, 0);
    return () => clearTimeout(timer);
  }, [action, noteId, handleAddImage, openLinkModal]);

  // Contagens varrem o texto inteiro e so servem ao menu de propriedades. Sao
  // calculadas quando o menu abre (depois do primeiro frame), nunca no caminho
  // de abrir a nota.
  useEffect(() => {
    if (!menuOpen) return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      if (!alive) return;
      setMenuStats(noteStats(bodyRef.current));
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [menuOpen]);

  // Derivados do documento: digitar no titulo re-renderiza a tela, e o corpo
  // inteiro nao precisa ser varrido de novo a cada letra.
  const bodyHasAudio = useMemo(() => /(^|\n)!audio\[/.test(body), [body]);

  const bookNotebook = useMemo(
    () => library.notebooks.find((n) => n.id === note?.notebookId && n.kind === 'book'),
    [library.notebooks, note?.notebookId],
  );
  const bookRecordings = useMemo(
    () => library.recordings.filter((r) => r.notebookId === note?.notebookId),
    [library.recordings, note?.notebookId],
  );
  const chapterNumberValue = useMemo(
    () => (note ? chapterNumber(bookRecordings, note.id) : 0),
    [bookRecordings, note],
  );
  const chapterWords = useMemo(() => noteStats(body).words, [body]);
  const chapterPage = useMemo(
    () => (bookNotebook ? bookPage(bookNotebook) : bookPage({})),
    [bookNotebook],
  );
  const chapterPageWidth = Math.max(1, windowWidth - spacing.xl * 2);
  const chapterMetaText = useMemo(() => {
    if (!isChapter || !note) return null;
    const kindLabel =
      CHAPTER_LABELS.kind[(note.chapterKind as keyof typeof CHAPTER_LABELS.kind) ?? 'chapter'];
    const statusLabel =
      CHAPTER_LABELS.status[(note.chapterStatus as keyof typeof CHAPTER_LABELS.status) ?? 'draft'];
    const goal = note.chapterGoalWords ?? 0;
    const pageSuffix =
      chapterPaginable && chapterPages !== null && chapterPages > 0
        ? ` · ${chapterPages} ${chapterPages === 1 ? 'página' : 'páginas'}`
        : '';
    if (goal > 0) {
      return `${kindLabel} ${chapterNumberValue} · ${statusLabel} · ${formatWords(chapterWords)} / ${formatWords(goal)} palavras${pageSuffix}`;
    }
    return `${kindLabel} ${chapterNumberValue} · ${statusLabel} · ${formatWords(chapterWords)} palavras${pageSuffix}`;
  }, [isChapter, note, chapterNumberValue, chapterWords, chapterPages, chapterPaginable]);

  if (!note) {
    // A lista pode ainda estar carregando (abertura por link/atalho). Mostrar
    // "nota nao encontrada" antes disso piscava na tela e parecia perda de dado.
    if (!library.ready) {
      // O cabecalho responde na hora; o carregamento fica so na area do corpo.
      return (
        <Screen>
          <View style={styles.header}>
            <Press onPress={goBack} style={styles.iconButton} accessibilityLabel="Voltar">
              <Ionicons name="chevron-back" size={24} color={colors.text} />
            </Press>
            <View style={styles.headerActions} />
          </View>
          <View style={[styles.content, { paddingTop: spacing.lg }]}>
            <ActivityIndicator color={colors.textTertiary} testID="note-loading" />
          </View>
        </Screen>
      );
    }
    return (
      <Screen>
        <View style={styles.header}>
          <Press onPress={goBack} style={styles.iconButton} accessibilityLabel="Voltar">
            <Ionicons name="chevron-back" size={24} color={colors.text} />
          </Press>
          <View style={styles.headerActions} />
        </View>
        <View style={styles.center}>
          <Text style={styles.empty}>Nota não encontrada.</Text>
        </View>
      </Screen>
    );
  }

  // Derivados do documento: digitar no titulo re-renderiza a tela, e o corpo
  // inteiro nao precisa ser parseado de novo a cada letra.
  const hasAudio = Boolean(note.filePath) || bodyHasAudio || stack.audios.length > 0;
  // Quando o audio da nota ja e um no do corpo, ele aparece no meio do texto;
  // a pilha fica para as notas criadas no servidor (varios audios do
  // dashboard), que nao tem no de audio local.
  const stackAudios = bodyHasAudio ? [] : stack.audios;
  // Transcricao entregue ao servidor: o card nao anuncia execucao. Enquanto
  // nada chega, ele mostra o botao de transcrever, que puxa do servidor e cai
  // para o aparelho se a fila do servidor estiver parada.
  const editorPlaceholder = hasAudio ? 'Escreva sobre este áudio...' : 'Comece a escrever...';
  // Em tela estreita o titulo comeca menor; em ambas quebra linha em vez de sumir.
  const titleSize = titleFontSize(title, windowWidth < 380 ? 30 : 34, 24);
  const noteDateText = formatDateTime(noteDateIso(note));
  const noteDateShown = noteDateLabel(title, note);
  const currentNotebook =
    library.notebooks.find(
      (notebook) => notebook.id === (note.notebookId ?? DEFAULT_NOTEBOOK_ID),
    ) ?? library.notebooks.find((notebook) => notebook.isDefault);
  const notebookName = currentNotebook?.name ?? 'Notas ao acaso';
  const bookName = bookNotebook?.name ?? notebookName;
  // Caderno de capturas: a nota ganha o check de "feito" ao lado da data. Marcar
  // arquiva; desmarcar devolve para a lista do caderno.
  const isCaptureNotebook =
    (currentNotebook?.name ?? '').trim().toLowerCase() === CAPTURE_NOTEBOOK.toLowerCase();
  const noteAuthor = effectiveAuthor(note?.author, authorSettings.allNotesMine);
  const noteAuthorExplicit = Boolean(note?.author);
  const noteAuthorHint = noteAuthorExplicit
    ? 'escolha da nota'
    : authorSettings.allNotesMine
      ? 'padrão: dono'
      : 'padrão: sem autor';
  const noteAuthorLabel = authorLabel(
    note?.author,
    authorSettings.ownerName,
    authorSettings.allNotesMine,
  );
  const properties: NoteProperty[] = [
    { label: 'Caderno', value: notebookName },
    { label: 'Gravada em', value: noteDateText },
    { label: 'Autor', value: noteAuthorLabel },
    note.source === 'share'
      ? { label: 'Importada em', value: formatDateTime(note.createdAt) }
      : { label: 'Criada em', value: formatDateTime(note.createdAt) },
    ...(note.tags && note.tags.length > 0
      ? [{ label: 'Tags', value: note.tags.join(', ') }]
      : []),
    { label: 'Origem', value: hasAudio ? (note.source === 'share' ? 'Audio importado' : 'Audio') : 'Texto' },
    { label: 'Palavras', value: menuStats ? String(menuStats.words) : '...' },
    { label: 'Caracteres', value: menuStats ? String(menuStats.chars) : '...' },
    {
      label: 'Tamanho',
      value: menuStats ? formatBytes(menuBytes + menuStats.bodyBytes) : '...',
    },
    { label: 'Status', value: STATUS_LABELS[note.status] },
  ];

  const handleShare = async () => {
    const liveBody = bodyRef.current;
    const parts: string[] = [title.trim() || note.title];
    const plain = markdownToPlain(liveBody).trim();
    if (plain) parts.push('', plain);
    if (hasAudio && note.transcript && note.transcript.trim() && note.transcript !== liveBody) {
      parts.push('', note.transcript.trim());
    }
    try {
      await Share.share({ message: parts.join('\n') });
    } catch {
      // compartilhamento cancelado ou indisponivel
    }
  };

  const chapterHeader = note ? (
    <View style={styles.titleBlock}>
      <TextInput
        value={title}
        onChangeText={handleTitleChange}
        placeholder="título da nota"
        placeholderTextColor={colors.textTertiary}
        selectionColor={colors.accent}
        multiline
        scrollEnabled={false}
        submitBehavior="blurAndSubmit"
        returnKeyType="next"
        editable={!chapterReading}
        onSubmitEditing={() => editorRef.current?.focus()}
        style={[
          styles.titleInput,
          { fontFamily: fontFamilyNative(typography.family, typography.weight) },
          {
            fontSize: titleSize,
            lineHeight: Math.round(titleSize * 1.25),
            // Inter ja tem um arquivo por peso; ver o comentario do corpo.
            fontWeight: typography.family === 'system' ? 'normal' : '700',
          },
        ]}
      />
      {isChapter && chapterMetaText ? (
        <Text style={styles.chapterMeta}>{chapterMetaText}</Text>
      ) : null}
      <View style={styles.dateRow}>
        {noteDateShown ? <Text style={styles.noteDate}>{noteDateShown}</Text> : <View />}
        {isCaptureNotebook && !isChapter ? (
          <Press
            style={styles.doneButton}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => undefined);
              void (note.archived
                ? library.unarchiveNote(note.id)
                : library.archiveNote(note.id));
            }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: Boolean(note.archived) }}
            accessibilityLabel={note.archived ? 'Reabrir captura' : 'Concluir captura'}
            hitSlop={6}
          >
            <Ionicons
              name={note.archived ? 'checkmark-circle' : 'ellipse-outline'}
              size={22}
              color={note.archived ? colors.success : colors.textTertiary}
            />
          </Press>
        ) : null}
      </View>
      <NoteMetaRow
        note={note}
        onAddTag={() => setTagPickerOpen(true)}
        onRemoveTag={(tag) =>
          void library.setNoteTags(
            note.id,
            (note.tags ?? []).filter((item) => item.toLowerCase() !== tag.toLowerCase()),
          )
        }
      />
    </View>
  ) : null;

  return (
    <Screen>
      <View style={styles.header}>
        <Press
          onPress={goBack}
          style={styles.iconButton}
          accessibilityLabel={isChapter ? `Voltar para ${bookName}` : 'Voltar'}
        >
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Press>
        {isChapter ? (
          <View style={styles.headerNotebook}>
            <Ionicons name="book-outline" size={14} color={colors.textTertiary} />
            <Text style={styles.headerNotebookName} numberOfLines={1}>
              {bookName}
            </Text>
          </View>
        ) : (
          <Press
            style={styles.headerNotebook}
            onPress={() => setNotebookPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Caderno ${notebookName}. Trocar de caderno`}
          >
            <View
              style={[
                styles.headerNotebookDot,
                { backgroundColor: currentNotebook?.color || colors.textTertiary },
              ]}
            />
            <Text style={styles.headerNotebookName} numberOfLines={1}>
              {notebookName}
            </Text>
            <Ionicons name="chevron-down" size={13} color={colors.textTertiary} />
          </Press>
        )}
        <View style={styles.headerActions}>
          {!isChapter && (
            <Press
              style={styles.circleButton}
              onPress={() => setAnalysisOpen(true)}
              accessibilityLabel="Análise da nota"
            >
              <Ionicons name="sparkles-outline" size={17} color={colors.text} />
            </Press>
          )}
          {isChapter && chapterPaginable && (
            <Press
              style={styles.circleButton}
              onPress={() => {
                chapterToggledRef.current = true;
                setChapterReading((value) => !value);
              }}
              accessibilityLabel={chapterReading ? 'Editar capítulo' : 'Ler capítulo'}
            >
              <Ionicons
                name={chapterReading ? 'create-outline' : 'book-outline'}
                size={18}
                color={colors.text}
              />
            </Press>
          )}
          <Press
            style={styles.circleButton}
            onPress={openMenu}
            accessibilityLabel="Configurações da nota"
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={colors.text} />
          </Press>
        </View>
      </View>

      {isChapter && chapterReading && chapterPaginable ? (
        <ChapterPages
          markdown={body}
          page={chapterPage}
          width={chapterPageWidth}
          onPageCount={setChapterPages}
          ListHeaderComponent={chapterHeader}
        />
      ) : (
        <ScrollView
          testID="note-scroll"
          style={styles.scroll}
          contentContainerStyle={styles.content}
          // "always": o toque no campo nativo do editor tem de chegar nele,
          // senao o teclado nao sobe e nao da para digitar.
          keyboardShouldPersistTaps="always"
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          {chapterHeader}

        {/* Analise em segundo plano: o usuario continua lendo e ouvindo; o
            andamento fica visivel aqui e abre a ficha completa ao toque. */}
        {analysisBusy || serverPending || remoteAnalysisWork ? (
          <Press
            style={styles.analysisBanner}
            onPress={() => setAnalysisOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Abrir análise em andamento"
          >
            <ActivityIndicator size="small" color={colors.accent} />
            <View style={styles.analysisBannerBody}>
              <Text style={styles.analysisBannerText} numberOfLines={1}>
                {analysisBusy
                  ? stageLabel({
                      stage: analysisStage,
                      read: analysisProgress?.read ?? 0,
                      total: analysisProgress?.total ?? 0,
                    })
                  : 'Analisando no servidor...'}
              </Text>
              {analysisProgress && analysisProgress.total > 0 ? (
                <View style={styles.analysisBannerTrack}>
                  <View
                    style={[
                      styles.analysisBannerFill,
                      {
                        width: `${Math.max(
                          3,
                          Math.round((analysisProgress.read / analysisProgress.total) * 100),
                        )}%`,
                      },
                    ]}
                  />
                </View>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
          </Press>
        ) : null}

        {/* Nota que nasceu de um trecho de transcricao: volta ao ponto exato. */}
        {note.captureSourceId && typeof note.captureStartMs === 'number' ? (
          <Press
            style={styles.captureLink}
            onPress={() =>
              push({
                pathname: '/transcript/[id]',
                params: { id: note.captureSourceId as string, at: String(note.captureStartMs) },
              })
            }
            accessibilityRole="link"
            accessibilityLabel={`Ouvir o trecho em ${formatDuration(note.captureStartMs)}`}
          >
            <Ionicons name="play-circle-outline" size={16} color={colors.accentStrong} />
            <Text style={styles.captureLinkText}>
              Ouvir o trecho · {formatDuration(note.captureStartMs)}
            </Text>
          </Press>
        ) : null}

        <View>
          {/* Pilha de audios do servidor e corpo da nota. O transporte de cada
              audio vive no card (corpo) ou na linha da pilha; so o audio ativo
              mostra botao de play e barra, nunca dois controles do mesmo audio. */}
          {stackAudios.length > 0 ? (
            <View style={styles.stack}>
              <Text style={styles.sectionLabel}>
                {stackAudios.length === 1 ? 'Áudio' : `${stackAudios.length} áudios`}
              </Text>
              {stackAudios.map((audio, index) => {
                const key = `stack:${audio.id}`;
                const active = activeAudioRef === key;
                const stackSegments = audio.transcript?.segments;
                return (
                  <View
                    key={audio.id}
                    style={[styles.stackRow, active ? styles.stackRowOn : null]}
                  >
                    <Press
                      style={styles.stackHead}
                      onPress={() => void playStackAudio(audio.id)}
                      disabled={active}
                      accessibilityRole="button"
                      accessibilityLabel={`Ouvir áudio ${index + 1} de ${stackAudios.length}`}
                    >
                      {active ? null : (
                        <Ionicons name="play" size={16} color={colors.textSecondary} />
                      )}
                      <View style={styles.stackInfo}>
                        <Text style={styles.stackTitle}>
                          {formatDateTime(audio.created_at)}
                          {audio.duration_seconds > 0
                            ? ` · ${formatDuration(Math.round(audio.duration_seconds))}`
                            : ''}
                        </Text>
                        {!active && !(stackSegments && stackSegments.length > 0) ? (
                          audio.transcript?.text ? (
                            <Text style={styles.stackText} numberOfLines={2}>
                              {audio.transcript.text}
                            </Text>
                          ) : (
                            <Text style={styles.stackText}>Sem transcrição</Text>
                          )
                        ) : null}
                      </View>
                    </Press>
                    {active ? (
                      <AudioTransport
                        player={player}
                        seed={key}
                        durationMs={Math.round(audio.duration_seconds * 1000)}
                        startMs={activeAudioStartMs}
                        segments={stackSegments}
                        transcript={audio.transcript?.text}
                      />
                    ) : (
                      <>
                        <AudioWaveform
                          seed={key}
                          current={0}
                          duration={audio.duration_seconds}
                          segments={stackSegments}
                          label="Ouvir a partir de"
                          onSeek={(seconds) =>
                            void playStackAudio(audio.id, Math.round(seconds * 1000))
                          }
                        />
                        {stackSegments && stackSegments.length > 0 ? (
                          <SyncedTranscript
                            segments={stackSegments}
                            onSeek={(startMs) => void playStackAudio(audio.id, startMs)}
                          />
                        ) : null}
                      </>
                    )}
                  </View>
                );
              })}
            </View>
          ) : null}

          {note.status === 'failed' ? (
            <Press
              style={styles.retry}
              onPress={() => void library.retry(note.id)}
              accessibilityLabel="Reenviar"
            >
              <Ionicons name="refresh" size={18} color={colors.warning} />
              <Text style={styles.retryText}>Reenviar</Text>
            </Press>
          ) : null}

          <NoteBody
            key={editorKey}
            ref={editorRef}
            value={body}
            onChangeMarkdown={handleBodyChange}
            onImageOpen={handleImageOpen}
            placeholder={editorPlaceholder}
            imageSources={imageSources}
            imageLoading={imageLoading}
            audioTranscripts={audioTranscripts}
            audioSegments={audioSegments}
            activeAudioRef={activeAudioRef}
            audioPlayer={player}
            audioStartMs={activeAudioStartMs}
            audioLoadingRef={audioLoadingRef}
            audioFailedRef={audioFailedRef}
            ownAudioRefs={ownAudioRefs}
            ownTranscript={note.transcript}
            ownSegments={note.transcriptSegments}
            transcribingWait={transcribingWait}
            transcribingFailed={transcribingFailed}
            transcribingPercent={transcribing && !transcribingWait ? transcriptionPercent : undefined}
            onTranscribe={() => void handleTranscribe()}
            onStopTranscribe={handleStopTranscribe}
            onPlayAudio={handlePlayAudio}
            onOpenTranscript={openTranscript}
            onEditTranscript={editTranscript}
            typography={typography}
          />
        </View>
      </ScrollView>
      )}

      {!chapterReading && (
        <View style={[styles.toolbarHost, { paddingBottom: keyboardPad }]}>
        <View style={styles.toolbar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={styles.toolRow}
          >
            {/* Gravar entra primeiro: e a acao mais usada dentro da nota. O
                microfone do cabecalho saiu para nao duplicar o comando. */}
            {!isChapter && (
              <ToolButton label="Gravar áudio" onPress={handleRecord}>
                <Ionicons name="mic-outline" size={18} color={colors.text} />
              </ToolButton>
            )}
            <ToolButton label="Adicionar foto" onPress={() => void handleAddImage()}>
              <Ionicons name="image-outline" size={18} color={colors.text} />
            </ToolButton>
            <ToolButton label="Link" onPress={() => void openLinkModal()}>
              <Ionicons name="link-outline" size={18} color={colors.text} />
            </ToolButton>
            <View style={styles.toolDivider} />
            <ToolButton label="Negrito" onPress={() => editorRef.current?.format('bold')}>
              <Text style={styles.toolBold}>B</Text>
            </ToolButton>
            <ToolButton label="Itálico" onPress={() => editorRef.current?.format('italic')}>
              <Text style={styles.toolItalic}>I</Text>
            </ToolButton>
            <ToolButton label="Tachado" onPress={() => editorRef.current?.format('strike')}>
              <Text style={styles.toolStrike}>S</Text>
            </ToolButton>
            <ToolButton label="Código" onPress={() => editorRef.current?.format('code')}>
              <Ionicons name="code-slash-outline" size={18} color={colors.text} />
            </ToolButton>
            <View style={styles.toolDivider} />
            <ToolButton label="Título" onPress={() => editorRef.current?.format('heading')}>
              <Text style={styles.toolBold}>H</Text>
            </ToolButton>
            <ToolButton label="Lista" onPress={() => editorRef.current?.format('list')}>
              <Ionicons name="list-outline" size={18} color={colors.text} />
            </ToolButton>
            <ToolButton
              label="Lista numerada"
              onPress={() => editorRef.current?.format('ordered')}
            >
              <Text style={styles.toolNumber}>1.</Text>
            </ToolButton>
            <ToolButton label="Citação" onPress={() => editorRef.current?.format('quote')}>
              <Ionicons name="chatbox-ellipses-outline" size={18} color={colors.text} />
            </ToolButton>
          </ScrollView>
          {/* A barra rola na horizontal; as bordas esmaecem para o conteudo
              continuar depois delas, sem corte seco. */}
          <LinearGradient
            pointerEvents="none"
            colors={[colors.surface, 'transparent']}
            style={[styles.toolFade, styles.toolFadeLeft]}
          />
          <LinearGradient
            pointerEvents="none"
            colors={['transparent', colors.surface]}
            style={[styles.toolFade, styles.toolFadeRight]}
          />
        </View>
      </View>
      )}

      {conflictOpen ? (
        <ConflictDialog
          note={note}
          visible
          onKeepMine={handleKeepMine}
          onTakeTheirs={handleTakeTheirs}
          onDismiss={() => setConflictSnoozed(conflictKey)}
        />
      ) : null}

      {notebookPickerOpen ? (
        <NotebookPicker
          visible
          notebooks={library.notebooks}
          currentId={note.notebookId ?? DEFAULT_NOTEBOOK_ID}
          onClose={() => setNotebookPickerOpen(false)}
          onSelect={(notebookId) => {
            setNotebookPickerOpen(false);
            void library.moveNoteToNotebook(note.id, notebookId);
          }}
        />
      ) : null}

      {tagPickerOpen ? (
        <TagPicker
          visible
          selected={noteTags}
          knownTags={knownTags}
          onClose={() => setTagPickerOpen(false)}
          onSave={(tags) => {
            setTagPickerOpen(false);
            void library.setNoteTags(note.id, tags);
          }}
        />
      ) : null}

      {menuOpen ? (
        <NoteMenu
          visible
          title={title}
          properties={properties}
          author={noteAuthor}
          authorExplicit={noteAuthorExplicit}
          authorHint={noteAuthorHint}
          onChangeAuthor={(next: AuthorRole) => void library.setNoteAuthor(note.id, next)}
          mcp={currentNotebook?.kind === 'mcp'}
          summaryDetail={note.summaryDetail ?? 'concise'}
          onChangeSummaryDetail={(detail) => void library.setNoteSummaryDetail(note.id, detail)}
          typography={typography}
          onChangeTypography={(next) => void setTypography(next)}
          onClose={() => setMenuOpen(false)}
          onShare={() => {
            setMenuOpen(false);
            void handleShare();
          }}
          onOpenProperties={() => {
            setMenuOpen(false);
            setPropertiesOpen(true);
          }}
        />
      ) : null}

      {propertiesOpen ? (
        <NoteProperties
          visible
          title={title.trim() || note.title}
          dateText={noteDateText}
          words={menuStats ? menuStats.words : null}
          minutes={menuStats ? Math.max(1, Math.round(menuStats.words / 200)) : null}
          analysis={analysisView}
          notebookName={notebookName}
          authorLabel={noteAuthorLabel}
          tags={noteTags}
          details={properties.filter((item) =>
            ['Criada em', 'Importada em', 'Origem', 'Caracteres', 'Tamanho', 'Status'].includes(
              item.label,
            ),
          )}
          history={historyEdits}
          historyLoading={historyLoading}
          historyError={historyError}
          onClose={() => setPropertiesOpen(false)}
          onOpenNotebook={() => setNotebookPickerOpen(true)}
          onOpenTags={() => setTagPickerOpen(true)}
        />
      ) : null}

      <AnalysisView
        visible={analysisOpen}
        title={title}
        analysis={analysisLoading ? undefined : analysisView}
        analysisLoading={analysisLoading}
        analysisOrigin={analysisOrigin}
        analysisEnabled={analysisPlace === 'device' || analysisPlace === 'online'}
        analysisServerEnabled={serverAnalysisAllowed}
        analysisReady={localAnalysisReady}
        analysisBusy={analysisBusy}
        analysisServerBusy={serverAnalysisBusy || remoteAnalysisWork}
        analysisServerPending={serverPending || remoteAnalysisWork}
        analysisServerInfo={serverInfo}
        serverStartedAt={serverStartedAt}
        analysisProgress={analysisProgress}
        analysisStage={analysisStage}
        analysisStale={analysisStale}
        analysisSimplified={analysisSimplified}
        analysisLowPower={analysisLowPower}
        onChangeAnalysisLowPower={(next) => void setAnalysisLowPower(next)}
        analysisModelLabel={
          analysisPlace === 'online'
            ? `${analysisProviderById(analysisProvider)?.short ?? analysisProvider} · ${
                analysisOnlineModel || 'sem modelo'
              }`
            : analysisModelById(analysisModel)?.label ?? analysisModel
        }
        analysisLive={analysisLive}
        analysisStartedAt={analysisStartedAt}
        analysisLast={analysisLast}
        analysisError={analysisError}
        onAnalyzeLocal={() => void handleAnalyzeLocal()}
        onAnalyzeServer={() => void handleAnalyzeServer()}
        onStopAnalysis={handleStopAnalysis}
        onChangeAnalysisModel={() => {
          setAnalysisOpen(false);
          push('/transcription');
        }}
        onOpenProcessing={() => {
          setAnalysisOpen(false);
          setProcessingOpen(true);
        }}
        onOpenEntity={(kind, name) => {
          setAnalysisOpen(false);
          push({ pathname: '/map', params: { focusKind: kind, focusName: name } });
        }}
        onEditEntity={(kind, name) => {
          setAnalysisOpen(false);
          push({
            pathname: '/map',
            params: { focusKind: kind, focusName: name, edit: 'kind' },
          });
        }}
        onClose={() => setAnalysisOpen(false)}
      />

      {linkOpen ? (
        <FastModal visible onRequestClose={() => setLinkOpen(false)}>
          <Press style={styles.linkBackdrop} onPress={() => setLinkOpen(false)} feedback={false}>
            <Press style={styles.linkCard} onPress={() => undefined} feedback={false}>
              <Text style={styles.linkTitle}>Adicionar link</Text>
              <TextInput
                value={linkValue}
                onChangeText={setLinkValue}
                placeholder="https://..."
                placeholderTextColor={colors.textTertiary}
                selectionColor={colors.accent}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                autoFocus
                onSubmitEditing={submitLink}
                style={styles.linkInput}
              />
              <View style={styles.linkActions}>
                <Press onPress={() => setLinkOpen(false)} accessibilityLabel="Cancelar">
                  <Text style={styles.linkCancel}>Cancelar</Text>
                </Press>
                <Press onPress={submitLink} accessibilityLabel="Inserir link">
                  <Text style={styles.linkConfirm}>Inserir</Text>
                </Press>
              </View>
            </Press>
          </Press>
        </FastModal>
      ) : null}

      <ProcessingSheet visible={processingOpen} onClose={() => setProcessingOpen(false)} />

      {viewerSrc != null ? (
        <FastModal visible onRequestClose={closeViewer}>
          <Press
            style={styles.viewerBackdrop}
            onPress={closeViewer}
            feedback={false}
            accessibilityLabel="Fechar"
          >
            <Image
              source={{ uri: viewerSrc }}
              style={styles.viewerImage}
              resizeMode="contain"
            />
            <Press
              style={styles.viewerClose}
              onPress={closeViewer}
              accessibilityLabel="Fechar"
              hitSlop={10}
            >
              <Ionicons name="close" size={24} color={colors.text} />
            </Press>
          </Press>
        </FastModal>
      ) : null}
    </Screen>
  );
}

const baseStyles = defineStyles({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  headerNotebook: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: spacing.xs,
  },
  headerNotebookDot: { width: 7, height: 7, borderRadius: 4 },
  headerNotebookName: {
    flexShrink: 1,
    color: baseColors.textSecondary,
    fontSize: fontSize.sm,
    fontWeight: '600',
  },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  circleButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: baseColors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { color: baseColors.textSecondary, fontSize: fontSize.md },
  // A nota inteira rola nesta ScrollView; o cabecalho fica fixo.
  scroll: { flex: 1, backgroundColor: baseColors.bg },
  content: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxxl,
    gap: spacing.sm,
  },
  toolbarHost: { backgroundColor: baseColors.surface },
  titleBlock: { gap: spacing.xs },
  titleInput: {
    color: baseColors.text,
    fontWeight: '700',
    paddingVertical: spacing.sm,
    textAlignVertical: 'top',
    backgroundColor: 'transparent',
  },
  analysisBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: baseColors.border,
    borderRadius: radius.md,
    backgroundColor: baseColors.surfaceElevated,
  },
  analysisBannerBody: { flex: 1, gap: 5 },
  analysisBannerText: { color: baseColors.text, fontSize: fontSize.sm, fontWeight: '600' },
  analysisBannerTrack: {
    height: 3,
    borderRadius: 2,
    backgroundColor: baseColors.surface,
    overflow: 'hidden',
  },
  analysisBannerFill: { height: 3, borderRadius: 2, backgroundColor: baseColors.accent },
  captureLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: spacing.sm,
    paddingVertical: spacing.xs,
  },
  captureLinkText: {
    color: baseColors.accentStrong,
    fontSize: fontSize.sm,
    fontWeight: '600',
  },
  noteDate: {
    color: baseColors.textSecondary,
    fontSize: fontSize.sm,
    paddingBottom: spacing.xs,
  },
  chapterMeta: {
    color: baseColors.textTertiary,
    fontSize: fontSize.sm,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 28,
  },
  doneButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -spacing.xs,
  },
  meta: { color: baseColors.textSecondary, fontSize: fontSize.sm },
  sectionLabel: {
    color: baseColors.textTertiary,
    fontSize: fontSize.xs,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  retry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    alignSelf: 'flex-start',
    backgroundColor: baseColors.warningSoft,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  retryText: { color: baseColors.warning, fontSize: fontSize.sm, fontWeight: '600' },
  linkBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  linkCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: baseColors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  linkTitle: { color: baseColors.text, fontSize: fontSize.lg, fontWeight: '700' },
  linkInput: {
    backgroundColor: baseColors.bgElevated,
    borderRadius: radius.sm,
    color: baseColors.text,
    fontSize: fontSize.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  linkActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.xl },
  linkCancel: { color: baseColors.textSecondary, fontSize: fontSize.md },
  linkConfirm: { color: baseColors.accent, fontSize: fontSize.md, fontWeight: '700' },
  viewerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.94)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerImage: { width: '100%', height: '100%' },
  viewerClose: {
    position: 'absolute',
    top: 56,
    right: spacing.lg,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  toolbar: {
    height: 44,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: baseColors.border,
    backgroundColor: baseColors.surface,
  },
  toolRow: { alignItems: 'center', paddingHorizontal: spacing.xs, gap: 2 },
  toolFade: { position: 'absolute', top: 0, bottom: 0, width: 22 },
  toolFadeLeft: { left: 0 },
  toolFadeRight: { right: 0 },
  tool: { width: 34, height: 44, alignItems: 'center', justifyContent: 'center' },
  toolDivider: {
    width: StyleSheet.hairlineWidth,
    height: 20,
    backgroundColor: baseColors.border,
    marginHorizontal: spacing.xs,
  },
  stack: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: spacing.xs },
  stackRow: {
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: baseColors.surface,
  },
  stackRowOn: { backgroundColor: baseColors.surfaceElevated },
  stackHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stackInfo: { flex: 1, gap: 2 },
  stackTitle: { color: baseColors.text, fontSize: fontSize.sm },
  stackText: { color: baseColors.textTertiary, fontSize: fontSize.sm },
  toolBold: { color: baseColors.text, fontSize: fontSize.lg, fontWeight: '800' },
  toolItalic: { color: baseColors.text, fontSize: fontSize.lg, fontWeight: '600', fontStyle: 'italic' },
  toolStrike: {
    color: baseColors.text,
    fontSize: fontSize.lg,
    fontWeight: '600',
    textDecorationLine: 'line-through',
  },
  toolNumber: { color: baseColors.text, fontSize: fontSize.md, fontWeight: '700' },
});
