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

import { DyariumApi, type FetchLike } from '@/core/api';
import { DEFAULT_ANALYSIS_MODEL } from '@/core/analysisModels';
import { DEFAULT_NOTE_ORDER, normalizeNoteOrder, type NoteOrder } from '@/core/noteOrder';
import { type BackupFrequency, normalizeBackupFrequency } from '@/core/backupSchedule';
import { type TranscriptionLanguage } from '@/core/transcription';
import { normalizeServerUrl } from '@/core/network';
import { normalizePlace, placeWithoutServer, type ProcessingPlace } from '@/core/processing';
import {
  DEFAULT_DEEPGRAM_MODEL,
  normalizeAnalysisProvider,
  normalizeDeepgramModel,
  type TranscriptionOnlineProvider,
} from '@/core/providers';
import {
  DEFAULT_TYPOGRAPHY,
  normalizeTypography,
  type NoteTypography,
} from '@/core/typography';
import type { ServerConfig } from '@/core/types';
import { bumpRender } from '@/dev/perf';
import {
  clearServerConfig,
  loadPrefs,
  loadProviderKey,
  loadServers,
  removeServer as removeStoredServer,
  savePrefs,
  upsertServer,
  type Prefs,
  type StoredServer,
  type SwipeAction,
} from '@/services/secure';
import { syncBackupTask } from '@/services/background';
import { installedAnalysisModels } from '@/services/analysisModels';
import { installedModels } from '@/services/transcriptionModels';
import {
  DEFAULT_THEME,
  normalizeTheme,
  setActiveTheme,
  type ThemeName,
} from '@/theme/tokens';

const doFetch = globalThis.fetch as unknown as FetchLike;

export interface ConnectionResult {
  ok: boolean;
  version?: string;
  instanceId?: string;
  contract?: string;
  error?: string;
}

interface SettingsValue {
  config: ServerConfig | null;
  /** Ambientes conectados; o primeiro e o primario. */
  servers: StoredServer[];
  ready: boolean;
  /** Tema visual do app. */
  theme: ThemeName;
  setTheme(theme: ThemeName): Promise<void>;
  /** O que o gesto de arrastar na lista faz. */
  swipeAction: SwipeAction;
  setSwipeAction(action: SwipeAction): Promise<void>;
  /** Ultimo ano usado na importacao. */
  importYear?: number;
  setImportYear(year: number): Promise<void>;
  /** Tipografia do editor de notas. */
  typography: NoteTypography;
  setTypography(next: NoteTypography): Promise<void>;
  /** Onde a transcricao roda (desligada, aparelho, servidor ou online). */
  transcriptionPlace: ProcessingPlace;
  setTranscriptionPlace(place: ProcessingPlace): Promise<void>;
  /** Onde a analise roda. */
  analysisPlace: ProcessingPlace;
  setAnalysisPlace(place: ProcessingPlace): Promise<void>;
  /** Provedor online de transcricao (chamada direta do aparelho). */
  transcriptionProvider: TranscriptionOnlineProvider;
  /** Modelo da Deepgram quando a transcricao e online. */
  transcriptionOnlineModel: string;
  setTranscriptionOnlineModel(model: string): Promise<void>;
  /** Preset do provedor de analise online. */
  analysisProvider: string;
  setAnalysisProvider(id: string): Promise<void>;
  /** URL do provedor personalizado de analise. */
  analysisBaseUrl: string;
  setAnalysisBaseUrl(url: string): Promise<void>;
  /** Modelo do provedor de analise online. */
  analysisOnlineModel: string;
  setAnalysisOnlineModel(model: string): Promise<void>;
  /** Revisar a transcricao com a IA local antes de analisar. */
  reviewTranscript: boolean;
  setReviewTranscript(value: boolean): Promise<void>;
  /** Manter hesitacoes e gagueira no texto revisado. */
  literalTranscript: boolean;
  setLiteralTranscript(value: boolean): Promise<void>;
  /** Modelo de transcricao escolhido (vazio = nenhum). */
  transcriptionModel: string;
  setTranscriptionModel(id: string | undefined): Promise<void>;
  /** Idioma da transcricao. */
  transcriptionLanguage: TranscriptionLanguage;
  setTranscriptionLanguage(value: TranscriptionLanguage): Promise<void>;
  /** Transcrever durante a gravacao (padrao: so depois de parar). */
  liveTranscription: boolean;
  setLiveTranscription(value: boolean): Promise<void>;
  /** Modelo de analise local escolhido. */
  analysisModel: string;
  setAnalysisModel(id: string): Promise<void>;
  /** Menos threads na analise local: mais lento, menos CPU e bateria. */
  analysisLowPower: boolean;
  setAnalysisLowPower(value: boolean): Promise<void>;
  /** Pasta escolhida para o backup local (uri). */
  backupFolder?: string;
  setBackupFolder(uri: string): Promise<void>;
  /** Meta de palavras por semana (Painel). */
  weeklyWordGoal: number;
  setWeeklyWordGoal(value: number): Promise<void>;
  /** Lembretes de escrita (meta/sequencia). */
  writingReminders: boolean;
  setWritingReminders(value: boolean): Promise<void>;
  /** Hora do lembrete (0..23). */
  reminderHour: number;
  setReminderHour(value: number): Promise<void>;
  /** Ultimo marco de palavras comemorado (evita repetir). */
  celebratedWords: number;
  setCelebratedWords(value: number): Promise<void>;
  /** Ultima sequencia (dias) comemorada. */
  celebratedStreak: number;
  setCelebratedStreak(value: number): Promise<void>;
  /** Ultimo caderno aberto (local, nao sincronizado). */
  lastNotebookId?: string;
  setLastNotebookId(id: string): Promise<void>;
  /** Ordenar cadernos alfabeticamente em vez da ordem de criacao. */
  notebooksAlphabetical: boolean;
  setNotebooksAlphabetical(value: boolean): Promise<void>;
  /** Ordem das notas pela data da nota (recordedAt, com createdAt de reserva). */
  noteOrder: NoteOrder;
  setNoteOrder(order: NoteOrder): Promise<void>;
  /** Rotina de backup local (off/diario/semanal/mensal). */
  backupFrequency: BackupFrequency;
  setBackupFrequency(value: BackupFrequency): Promise<void>;
  /** ISO da última execução automática bem-sucedida. */
  backupLastRunAt?: string;
  setBackupLastRunAt(value: string | undefined): Promise<void>;
  /** Testa alcance (healthz) e token (version) sem salvar. */
  test(baseUrl: string, token: string): Promise<ConnectionResult>;
  /** Testa e, se ok, persiste no SecureStore. */
  save(baseUrl: string, token: string): Promise<ConnectionResult>;
  /** Remove um ambiente da lista; nao apaga notas locais. */
  removeServer(id: string): Promise<void>;
  disconnect(): Promise<void>;
}

const SettingsContext = createContext<SettingsValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  bumpRender('SettingsProvider');
  const [config, setConfig] = useState<ServerConfig | null>(null);
  const [servers, setServers] = useState<StoredServer[]>([]);
  // "ready" significa configuracao E preferencias carregadas. A home e a nota
  // nao esperam: abrem com os padroes e atualizam quando o cofre responde.
  const [configReady, setConfigReady] = useState(false);
  const [prefsReady, setPrefsReady] = useState(false);
  const ready = configReady && prefsReady;
  const [theme, setThemeState] = useState<ThemeName>(DEFAULT_THEME);
  const [swipeAction, setSwipeActionState] = useState<SwipeAction>('delete');
  const [importYear, setImportYearState] = useState<number | undefined>(undefined);
  const [typography, setTypographyState] = useState<NoteTypography>(DEFAULT_TYPOGRAPHY);
  const [transcriptionPlace, setTranscriptionPlaceState] = useState<ProcessingPlace>('off');
  const [analysisPlace, setAnalysisPlaceState] = useState<ProcessingPlace>('off');
  const [transcriptionProvider] = useState<TranscriptionOnlineProvider>('deepgram');
  const [transcriptionOnlineModel, setTranscriptionOnlineModelState] =
    useState(DEFAULT_DEEPGRAM_MODEL);
  const [analysisProvider, setAnalysisProviderState] = useState('openrouter');
  const [analysisBaseUrl, setAnalysisBaseUrlState] = useState('');
  const [analysisOnlineModel, setAnalysisOnlineModelState] = useState('');
  const [reviewTranscript, setReviewTranscriptState] = useState(false);
  const [literalTranscript, setLiteralTranscriptState] = useState(false);
  const [transcriptionModel, setTranscriptionModelState] = useState('');
  const [transcriptionLanguage, setTranscriptionLanguageState] =
    useState<TranscriptionLanguage>('pt');
  const [liveTranscription, setLiveTranscriptionState] = useState(false);
  const [analysisModel, setAnalysisModelState] = useState(DEFAULT_ANALYSIS_MODEL);
  const [analysisLowPower, setAnalysisLowPowerState] = useState(false);
  const [backupFolder, setBackupFolderState] = useState<string | undefined>(undefined);
  const [weeklyWordGoal, setWeeklyWordGoalState] = useState(1000);
  const [writingReminders, setWritingRemindersState] = useState(true);
  const [reminderHour, setReminderHourState] = useState(20);
  const [celebratedWords, setCelebratedWordsState] = useState(0);
  const [celebratedStreak, setCelebratedStreakState] = useState(0);
  const [lastNotebookId, setLastNotebookIdState] = useState<string | undefined>(undefined);
  const [notebooksAlphabetical, setNotebooksAlphabeticalState] = useState(false);
  const [noteOrder, setNoteOrderState] = useState<NoteOrder>(DEFAULT_NOTE_ORDER);
  const [backupFrequency, setBackupFrequencyState] = useState<BackupFrequency>('off');
  const [backupLastRunAt, setBackupLastRunAtState] = useState<string | undefined>(undefined);
  // Espelho das preferencias atuais, para gravar sempre o conjunto completo.
  const prefsRef = useRef<Prefs>({ swipeAction: 'delete', typography: DEFAULT_TYPOGRAPHY });

  useEffect(() => {
    let alive = true;
    loadServers()
      .then((loaded) => {
        if (!alive) return;
        setServers(loaded);
        setConfig(loaded[0] ? { baseUrl: loaded[0].baseUrl, token: loaded[0].token } : null);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setConfigReady(true);
      });
    loadPrefs()
      .then((prefs) => {
        if (!alive) return;
        prefsRef.current = prefs;
        const loadedTheme = normalizeTheme(prefs.theme);
        // A paleta ativa precisa estar definida antes do estado que dispara o
        // render dos consumidores de `useTheme`.
        setActiveTheme(loadedTheme);
        setThemeState(loadedTheme);
        setSwipeActionState(prefs.swipeAction);
        setImportYearState(prefs.importYear);
        setTypographyState(normalizeTypography(prefs.typography));
        setTranscriptionPlaceState(normalizePlace(prefs.transcriptionPlace));
        setAnalysisPlaceState(normalizePlace(prefs.analysisPlace));
        setTranscriptionOnlineModelState(normalizeDeepgramModel(prefs.transcriptionOnlineModel));
        setAnalysisProviderState(normalizeAnalysisProvider(prefs.analysisProvider));
        setAnalysisBaseUrlState(prefs.analysisBaseUrl ?? '');
        setAnalysisOnlineModelState(prefs.analysisOnlineModel ?? '');
        setReviewTranscriptState(prefs.reviewTranscript === true);
        setLiteralTranscriptState(prefs.literalTranscript === true);
        setTranscriptionModelState(prefs.transcriptionModel ?? '');
        setTranscriptionLanguageState(prefs.transcriptionLanguage === 'auto' ? 'auto' : 'pt');
        setLiveTranscriptionState(prefs.liveTranscription === true);
        setAnalysisModelState(prefs.analysisModel ?? DEFAULT_ANALYSIS_MODEL);
        setAnalysisLowPowerState(prefs.analysisLowPower === true);
        setBackupFolderState(prefs.backupFolder);
        setWeeklyWordGoalState(prefs.weeklyWordGoal ?? 1000);
        setWritingRemindersState(prefs.writingReminders !== false);
        setReminderHourState(prefs.reminderHour ?? 20);
        setCelebratedWordsState(prefs.celebratedWords ?? 0);
        setCelebratedStreakState(prefs.celebratedStreak ?? 0);
        setLastNotebookIdState(prefs.lastNotebookId);
        setNotebooksAlphabeticalState(prefs.notebooksAlphabetical === true);
        setNoteOrderState(normalizeNoteOrder(prefs.noteOrder));
        setBackupFrequencyState(normalizeBackupFrequency(prefs.backupFrequency));
        setBackupLastRunAtState(prefs.backupLastRunAt);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setPrefsReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const persistPrefs = useCallback(async (patch: Partial<Prefs>) => {
    const next = { ...prefsRef.current, ...patch };
    prefsRef.current = next;
    await savePrefs(next);
  }, []);

  const setSwipeAction = useCallback(
    async (action: SwipeAction) => {
      setSwipeActionState(action);
      await persistPrefs({ swipeAction: action });
    },
    [persistPrefs],
  );

  const setTheme = useCallback(
    async (next: ThemeName) => {
      const themeName = normalizeTheme(next);
      // Atualiza a paleta antes do estado: os leitores (`colors`, estilos)
      // enxergam a nova cor ja no render disparado por `setThemeState`.
      setActiveTheme(themeName);
      setThemeState(themeName);
      await persistPrefs({ theme: themeName });
    },
    [persistPrefs],
  );

  const setImportYear = useCallback(
    async (year: number) => {
      setImportYearState(year);
      await persistPrefs({ importYear: year });
    },
    [persistPrefs],
  );

  const setTypography = useCallback(
    async (next: NoteTypography) => {
      setTypographyState(next);
      await persistPrefs({ typography: next });
    },
    [persistPrefs],
  );

  const setTranscriptionPlace = useCallback(
    async (place: ProcessingPlace) => {
      const next = normalizePlace(place);
      setTranscriptionPlaceState(next);
      await persistPrefs({ transcriptionPlace: next });
    },
    [persistPrefs],
  );

  const setAnalysisPlace = useCallback(
    async (place: ProcessingPlace) => {
      const next = normalizePlace(place);
      setAnalysisPlaceState(next);
      await persistPrefs({ analysisPlace: next });
    },
    [persistPrefs],
  );

  const setTranscriptionOnlineModel = useCallback(
    async (model: string) => {
      const next = normalizeDeepgramModel(model);
      setTranscriptionOnlineModelState(next);
      await persistPrefs({ transcriptionOnlineModel: next });
    },
    [persistPrefs],
  );

  const setAnalysisProvider = useCallback(
    async (id: string) => {
      const next = normalizeAnalysisProvider(id);
      setAnalysisProviderState(next);
      await persistPrefs({ analysisProvider: next });
    },
    [persistPrefs],
  );

  const setAnalysisBaseUrl = useCallback(
    async (url: string) => {
      const next = url.trim();
      setAnalysisBaseUrlState(next);
      await persistPrefs({ analysisBaseUrl: next });
    },
    [persistPrefs],
  );

  const setAnalysisOnlineModel = useCallback(
    async (model: string) => {
      const next = model.trim();
      setAnalysisOnlineModelState(next);
      await persistPrefs({ analysisOnlineModel: next });
    },
    [persistPrefs],
  );

  const setReviewTranscript = useCallback(
    async (value: boolean) => {
      setReviewTranscriptState(value);
      await persistPrefs({ reviewTranscript: value });
    },
    [persistPrefs],
  );

  const setLiteralTranscript = useCallback(
    async (value: boolean) => {
      setLiteralTranscriptState(value);
      await persistPrefs({ literalTranscript: value });
    },
    [persistPrefs],
  );

  const setLiveTranscription = useCallback(
    async (value: boolean) => {
      setLiveTranscriptionState(value);
      await persistPrefs({ liveTranscription: value });
    },
    [persistPrefs],
  );

  const setTranscriptionModel = useCallback(
    async (id: string | undefined) => {
      const next = id ?? '';
      setTranscriptionModelState(next);
      await persistPrefs({ transcriptionModel: next });
    },
    [persistPrefs],
  );

  const setTranscriptionLanguage = useCallback(
    async (value: TranscriptionLanguage) => {
      setTranscriptionLanguageState(value);
      await persistPrefs({ transcriptionLanguage: value });
    },
    [persistPrefs],
  );

  const setAnalysisModel = useCallback(
    async (id: string) => {
      setAnalysisModelState(id);
      await persistPrefs({ analysisModel: id });
    },
    [persistPrefs],
  );

  const setAnalysisLowPower = useCallback(
    async (value: boolean) => {
      setAnalysisLowPowerState(value);
      await persistPrefs({ analysisLowPower: value });
    },
    [persistPrefs],
  );

  const setBackupFolder = useCallback(
    async (uri: string) => {
      setBackupFolderState(uri);
      await persistPrefs({ backupFolder: uri });
    },
    [persistPrefs],
  );

  const setWeeklyWordGoal = useCallback(
    async (value: number) => {
      const next = Math.max(0, Math.round(value));
      setWeeklyWordGoalState(next);
      await persistPrefs({ weeklyWordGoal: next });
    },
    [persistPrefs],
  );

  const setWritingReminders = useCallback(
    async (value: boolean) => {
      setWritingRemindersState(value);
      await persistPrefs({ writingReminders: value });
    },
    [persistPrefs],
  );

  const setReminderHour = useCallback(
    async (value: number) => {
      const next = Math.min(23, Math.max(0, Math.round(value)));
      setReminderHourState(next);
      await persistPrefs({ reminderHour: next });
    },
    [persistPrefs],
  );

  const setCelebratedWords = useCallback(
    async (value: number) => {
      setCelebratedWordsState(value);
      await persistPrefs({ celebratedWords: value });
    },
    [persistPrefs],
  );

  const setCelebratedStreak = useCallback(
    async (value: number) => {
      setCelebratedStreakState(value);
      await persistPrefs({ celebratedStreak: value });
    },
    [persistPrefs],
  );

  const setLastNotebookId = useCallback(
    async (id: string) => {
      setLastNotebookIdState(id);
      await persistPrefs({ lastNotebookId: id });
    },
    [persistPrefs],
  );

  const setNotebooksAlphabetical = useCallback(
    async (value: boolean) => {
      setNotebooksAlphabeticalState(value);
      await persistPrefs({ notebooksAlphabetical: value });
    },
    [persistPrefs],
  );

  const setNoteOrder = useCallback(
    async (order: NoteOrder) => {
      setNoteOrderState(order);
      await persistPrefs({ noteOrder: order });
    },
    [persistPrefs],
  );

  const setBackupFrequency = useCallback(
    async (value: BackupFrequency) => {
      setBackupFrequencyState(value);
      await persistPrefs({ backupFrequency: value });
      void syncBackupTask(value);
    },
    [persistPrefs],
  );

  const setBackupLastRunAt = useCallback(
    async (value: string | undefined) => {
      setBackupLastRunAtState(value);
      await persistPrefs({ backupLastRunAt: value });
    },
    [persistPrefs],
  );

  const test = useCallback(async (baseUrl: string, token: string): Promise<ConnectionResult> => {
    let url: string;
    try {
      url = normalizeServerUrl(baseUrl);
    } catch {
      // Host publico em HTTP e recusado antes de qualquer requisicao.
      return {
        ok: false,
        error: 'Endereço inválido. Para servidor na internet, use https://.',
      };
    }
    if (!token.trim()) {
      return { ok: false, error: 'Informe a URL e o token do servidor.' };
    }
    const api = new DyariumApi({ baseUrl: url, token: token.trim() }, doFetch);
    try {
      await api.healthz();
    } catch {
      return { ok: false, error: 'Não foi possível alcançar o servidor. Verifique a URL e a rede.' };
    }
    try {
      const version = await api.version();
      if (!version.instance_id) {
        return {
          ok: false,
          error: 'O servidor respondeu mas não tem identidade de ambiente. Atualize o servidor.',
        };
      }
      if (version.sync_contract && version.sync_contract !== '1') {
        return {
          ok: false,
          error: `Contrato de sincronização ${version.sync_contract} não suportado. Atualize o app ou o servidor.`,
        };
      }
      return {
        ok: true,
        version: version.version,
        instanceId: version.instance_id,
        contract: version.sync_contract ?? '1',
      };
    } catch {
      return { ok: false, error: 'O servidor respondeu, mas recusou o token.' };
    }
  }, []);

  const save = useCallback(
    async (baseUrl: string, token: string): Promise<ConnectionResult> => {
      const result = await test(baseUrl, token);
      if (result.ok) {
        const next = await upsertServer({
          id: result.instanceId ?? '',
          baseUrl: normalizeServerUrl(baseUrl),
          token: token.trim(),
          label: '',
          contract: result.contract ?? '1',
        });
        setServers(next);
        setConfig({ baseUrl: next[0].baseUrl, token: next[0].token });
      }
      return result;
    },
    [test],
  );

  /**
   * Ultimo servidor saiu: uma etapa apontando para ele fica sem lugar. O
   * cliente assume (aparelho, ou online com a chave local) em vez de prender
   * a nota numa etapa impossivel. E uma acao explicita de desconectar, nao
   * uma troca em silencio: o usuario acabou de dizer que aquele ambiente nao
   * existe mais.
   */
  const reconcilePlacesAfterServerLoss = useCallback(async () => {
    const prefs = prefsRef.current;
    const [transcriptionKey, analysisKey] = await Promise.all([
      loadProviderKey('transcription').catch(() => null),
      loadProviderKey('analysis').catch(() => null),
    ]);
    const transcriptionNext = placeWithoutServer({
      place: prefs.transcriptionPlace ?? 'off',
      deviceReady: installedModels().length > 0,
      onlineReady: Boolean(transcriptionKey),
    });
    if (transcriptionNext !== prefs.transcriptionPlace) {
      await setTranscriptionPlace(transcriptionNext);
    }
    const analysisNext = placeWithoutServer({
      place: prefs.analysisPlace ?? 'off',
      deviceReady: installedAnalysisModels().length > 0,
      onlineReady: Boolean(analysisKey),
    });
    if (analysisNext !== prefs.analysisPlace) {
      await setAnalysisPlace(analysisNext);
    }
  }, [setAnalysisPlace, setTranscriptionPlace]);

  const removeServer = useCallback(
    async (id: string) => {
      const next = await removeStoredServer(id);
      setServers(next);
      setConfig(next[0] ? { baseUrl: next[0].baseUrl, token: next[0].token } : null);
      // O lugar escolhido so muda quando o ultimo servidor sai; com outro
      // ambiente ainda conectado, a escolha continua sendo do usuario.
      if (next.length === 0) await reconcilePlacesAfterServerLoss();
    },
    [reconcilePlacesAfterServerLoss],
  );

  const disconnect = useCallback(async () => {
    const current = servers[0];
    if (current) {
      await removeServer(current.id || current.baseUrl);
      return;
    }
    await clearServerConfig();
    setConfig(null);
    await reconcilePlacesAfterServerLoss();
  }, [reconcilePlacesAfterServerLoss, removeServer, servers]);

  const value = useMemo<SettingsValue>(
    () => ({
      config,
      servers,
      ready,
      theme,
      setTheme,
      swipeAction,
      setSwipeAction,
      importYear,
      setImportYear,
      typography,
      setTypography,
      transcriptionPlace,
      setTranscriptionPlace,
      analysisPlace,
      setAnalysisPlace,
      transcriptionProvider,
      transcriptionOnlineModel,
      setTranscriptionOnlineModel,
      analysisProvider,
      setAnalysisProvider,
      analysisBaseUrl,
      setAnalysisBaseUrl,
      analysisOnlineModel,
      setAnalysisOnlineModel,
      reviewTranscript,
      setReviewTranscript,
      literalTranscript,
      setLiteralTranscript,
      transcriptionModel,
      setTranscriptionModel,
      transcriptionLanguage,
      setTranscriptionLanguage,
      liveTranscription,
      setLiveTranscription,
      analysisModel,
      setAnalysisModel,
      analysisLowPower,
      setAnalysisLowPower,
      backupFolder,
      setBackupFolder,
      weeklyWordGoal,
      setWeeklyWordGoal,
      writingReminders,
      setWritingReminders,
      reminderHour,
      setReminderHour,
      celebratedWords,
      setCelebratedWords,
      celebratedStreak,
      setCelebratedStreak,
      lastNotebookId,
      setLastNotebookId,
      notebooksAlphabetical,
      setNotebooksAlphabetical,
      noteOrder,
      setNoteOrder,
      backupFrequency,
      setBackupFrequency,
      backupLastRunAt,
      setBackupLastRunAt,
      test,
      save,
      removeServer,
      disconnect,
    }),
    [
      config,
      servers,
      ready,
      theme,
      setTheme,
      swipeAction,
      setSwipeAction,
      importYear,
      setImportYear,
      typography,
      setTypography,
      transcriptionPlace,
      setTranscriptionPlace,
      analysisPlace,
      setAnalysisPlace,
      transcriptionProvider,
      transcriptionOnlineModel,
      setTranscriptionOnlineModel,
      analysisProvider,
      setAnalysisProvider,
      analysisBaseUrl,
      setAnalysisBaseUrl,
      analysisOnlineModel,
      setAnalysisOnlineModel,
      reviewTranscript,
      setReviewTranscript,
      literalTranscript,
      setLiteralTranscript,
      transcriptionModel,
      setTranscriptionModel,
      transcriptionLanguage,
      setTranscriptionLanguage,
      liveTranscription,
      setLiveTranscription,
      analysisModel,
      setAnalysisModel,
      analysisLowPower,
      setAnalysisLowPower,
      backupFolder,
      setBackupFolder,
      weeklyWordGoal,
      setWeeklyWordGoal,
      writingReminders,
      setWritingReminders,
      reminderHour,
      setReminderHour,
      celebratedWords,
      setCelebratedWords,
      celebratedStreak,
      setCelebratedStreak,
      lastNotebookId,
      setLastNotebookId,
      notebooksAlphabetical,
      setNotebooksAlphabetical,
      noteOrder,
      setNoteOrder,
      backupFrequency,
      setBackupFrequency,
      backupLastRunAt,
      setBackupLastRunAt,
      test,
      save,
      removeServer,
      disconnect,
    ],
  );

  useEffect(() => {
    bumpRender('settings.value');
  }, [value]);

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}
export function useSettings(): SettingsValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings deve ser usado dentro de SettingsProvider');
  return value;
}
