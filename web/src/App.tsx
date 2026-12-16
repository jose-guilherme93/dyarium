import { Suspense, lazy, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import {
  api,
  ApiError,
  clearToken,
  getSetupState,
  getToken,
  isLocalMode,
  probeServer,
  setToken,
  tokenIsPersisted,
  verifyToken,
} from "./api";
import { useEvents } from "./useEvents";
import { confirmAction } from "./lib/confirm";
import { renewWithRetry } from "./lib/renewal";
import { vaultStatus } from "./lib/vaultStatus";
import { EpubError, epubTitleFromFilename, parseEpub } from "./lib/epub";
import { importEpubAsBook } from "./lib/epubImport";
import { useDeferredUnmount } from "./ui/motion";
import { Sheet, useNarrowScreen } from "./ui/Sheet";
import { navigate } from "./ui/navigate";
import { closeTopOverlay, installBackHandler } from "./ui/back";
import { isNativeApp } from "./lib/platform";
import { requestBackgroundSync, startBackgroundSync } from "./local/syncService";
import { BootSplash } from "./components/BootSplash";
import { applyTheme, readStoredTheme, resolveTheme, storeTheme, SYSTEM_THEME_QUERY, type ThemeChoice } from "./ui/theme";

/**
 * O laboratorio (inferencia no navegador) carrega o onnxruntime, cujo wasm
 * passa de 25 MiB — acima do limite por arquivo do Cloudflare. No build
 * hospedado ele fica de fora: nao ha servidor para o /lab falar. O build
 * self-hosted define VITE_ORT=1 e leva tudo, sob demanda.
 */
const LAB_ENABLED = import.meta.env.VITE_ORT === "1";

const LabView = LAB_ENABLED
  ? lazy(() => import("./views/LabView").then((mod) => ({ default: mod.LabView })))
  : null;

const WorkerKeepAlive = LAB_ENABLED
  ? lazy(() =>
      import("./components/WorkerKeepAlive").then((mod) => ({ default: mod.WorkerKeepAlive })),
    )
  : null;
import { FirstRun, describeDriveError } from "./components/FirstRun";
import { VaultBoot } from "./components/VaultBoot";
import { PulseBoot } from "./components/PulseBoot";
import { VaultView } from "./views/VaultView";
import { subscribeVaultActivity, vaultActivity } from "./local/vaultActivity";

import { NoteTabs } from "./components/NoteTabs";
import { readTabs, writeTabs, openInNewTab, activateTab, closeTab, closeTabs, reconcileTabs, setTabTitle, EMPTY_TABS, type TabsState } from "./lib/tabs";
import { noteTitle } from "./lib/noteTitle";
import { ImportJobStrip } from "./components/ImportJobStrip";
import { importJobState, subscribeImportJob, type ImportJobState } from "./local/importJob";
import { markVaultDirty, runVaultSync, setVaultTarget, setVaultTargetKind } from "./local/folderSync";
import { rememberFolder } from "./local/folder";
import { driveClient, driveConfigured, driveProfile, driveSessionState, driveVaultRoot, onDriveSessionChange, renewDriveSession, takeDriveLoginReturn } from "./local/driveSession";
import { authSessionId, hasAuthReturn } from "./local/authSession";
import { cachedProfile as cachedAccountProfile, onAccountChange } from "./local/account";
import { driveMarked, rememberDriveVault } from "./local/driveMark";
import { connectAccount } from "./local/accountConnect";
import type { VaultStage } from "./local/vaultCloud";
import { vaultIsOpen } from "./local/vaultOpened";
import type { StepProgress } from "./local/backup";
import { TokenGate } from "./components/TokenGate";
import { SetupGate } from "./components/SetupGate";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { trackView } from "./lib/telemetry";
import { NoteEditor } from "./components/NoteEditor";
import { Icon, type IconName } from "./ui";
import { DeleteNotebookDialog } from "./components/DeleteNotebookDialog";
import { NotebookDialog } from "./components/NotebookDialog";
import { BookDialog, type BookForm } from "./components/BookDialog";
import { NotionImportDialog } from "./components/NotionImportDialog";
import { OfflineBanner } from "./components/OfflineBanner";
import { TagManager } from "./components/TagManager";
import { ImportServerDialog } from "./components/ImportServerDialog";
import { NotificationsMenu } from "./components/NotificationsMenu";
import { ContextMenu } from "./components/ContextMenu";
import { useToast } from "./components/Toasts";
import { useEscape } from "./lib/useEscape";
import { ALL_NOTEBOOKS, DEFAULT_NOTEBOOK_ID } from "./lib/notebooks";
import { orderedChapters } from "./lib/books";
import { useProjectsIndex, type ProjectsNode } from "./lib/useProjectsIndex";
import type { NotionImportResult } from "./lib/notionImport";
import { MapView } from "./views/MapView";
import { ProjectsView } from "./views/ProjectsView";
import { CalendarView } from "./views/CalendarView";
import { SettingsView } from "./views/SettingsView";
import { WritingView } from "./views/WritingView";
import { BookView } from "./views/BookView";
import type { ChapterKind, EntityKind, Entry, Notebook, Segment, ServerEvent } from "./types";
import { WorkspaceTree } from "./components/WorkspaceTree";
import { RecordScreen } from "./components/RecordScreen";
import { WorkspacePage, type WorkspaceScope } from "./views/WorkspacePage";
import { useWorkspaceIndex } from "./lib/useWorkspaceIndex";
import "./App.css";
import "./ui/mobile.css";

type ViewId = "notes" | "audios" | "map" | "calendar" | "writing" | "settings" | "vault" | "lab";

/** Uma tela do historico interno do app (voltar do Android/telefone). */
interface NavSnapshot {
  view: ViewId;
  openEntryId: string | null;
  activeNotebookId: string;
  tagPage: string | null;
  returnView: ViewId | null;
  tabs: TabsState;
  pjNode: ProjectsNode;
}

function sameNav(a: NavSnapshot, b: NavSnapshot): boolean {
  return (
    a.view === b.view &&
    a.openEntryId === b.openEntryId &&
    a.activeNotebookId === b.activeNotebookId &&
    a.tagPage === b.tagPage &&
    a.returnView === b.returnView &&
    a.pjNode === b.pjNode &&
    a.tabs.activeId === b.tabs.activeId &&
    a.tabs.tabs.length === b.tabs.tabs.length &&
    a.tabs.tabs.every((tab, index) => tab.id === b.tabs.tabs[index]?.id)
  );
}

const ACTIVE_NOTEBOOK_KEY = "dyarium.notebook";

/** O "pronto" fica na tela antes de o app entrar, como no prototipo. */
const VAULT_READY_HOLD_MS = 1200;

function aguardar(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/** Caderno salvo neste navegador; a selecao e local, não sincronizada. */
function readActiveNotebook(): string {
  try {
    return localStorage.getItem(ACTIVE_NOTEBOOK_KEY) || ALL_NOTEBOOKS;
  } catch {
    return ALL_NOTEBOOKS;
  }
}

function writeActiveNotebook(id: string): void {
  try {
    localStorage.setItem(ACTIVE_NOTEBOOK_KEY, id);
  } catch {
    // sem localStorage: a selecao vale so para esta sessao
  }
}

export function App() {
  /**
   * Desenvolvimento preso ao cofre do navegador (`VITE_LOCAL_ONLY=1`):
   * ignora o token guardado e nem pergunta /setup/state, para o site estatico
   * ser testavel em localhost com a API de pe. So vale a partir do ambiente
   * (web/.env.local, que nao entra no repositorio); nenhum build publico
   * define a variavel.
   */
  const localOnly = import.meta.env.VITE_LOCAL_ONLY === "1";
  /** APK Capacitor: cofre local e Drive, sem servidor Go nem token. */
  const nativeApp = isNativeApp();
  const skipServer = localOnly || nativeApp;
  const abasIniciais = nativeApp ? EMPTY_TABS : readTabs();
  const [token, setTokenState] = useState(() => (skipServer ? "" : getToken()));
  const [authError, setAuthError] = useState("");
  const [checkingToken, setCheckingToken] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  /** A instancia respondeu em /setup/state? Sem servidor, o app usa o cofre local. */
  const [serverChecked, setServerChecked] = useState(false);
  /** Splash do APK: sai depois que o cofre local respondeu. */
  const [bootDone, setBootDone] = useState(!nativeApp);
  // Primeira visita ao site: a tela de apresentacao decide onde o cofre mora.
  const [onboarded, setOnboarded] = useState(() => {
    try {
      return localStorage.getItem("dyarium.onboarded") === "1";
    } catch {
      return false;
    }
  });
  const [account, setAccount] = useState(() => driveProfile() ?? cachedAccountProfile());
  /**
   * Sessao do Google como o React ve. A pagina do cofre e o sinal do trilho
   * dependem dela: sem esta copia, o icone de nuvem so saberia da sessao no
   * proximo render por outro motivo.
   */
  const [driveLive, setDriveLive] = useState(() => driveSessionState());
  /** Trabalho de segundo plano do cofre, o mesmo sinal da pagina. */
  const vaultWork = useSyncExternalStore(
    subscribeVaultActivity,
    vaultActivity,
    vaultActivity,
  );
  /**
   * Conta lembrada neste navegador: a marca do Drive mais o perfil em cache.
   * O reload nunca volta a primeira tela nesse caso; abre o cache e tenta o
   * Google em silencio.
   */
  const accountRemembered = driveMarked() && account !== null;
  /**
   * Conta travada: a marca do Drive diz que este navegador tem cofre na conta,
   * mas a sessao do Google (que vive so na memoria) nao esta viva. Sem token,
   * o cache da conta nao pode virar o app: a tela trava ate entrar ou sair.
   */
  const readDriveScopeDenied = () => {
    try {
      return localStorage.getItem("dyarium.driveScopeDenied") === "1";
    } catch {
      return false;
    }
  };
  const writeDriveScopeDenied = (value: boolean) => {
    try {
      if (value) localStorage.setItem("dyarium.driveScopeDenied", "1");
      else localStorage.removeItem("dyarium.driveScopeDenied");
    } catch {
      // ignore
    }
  };
  const [driveScopeDenied, setDriveScopeDenied] = useState(() => readDriveScopeDenied());
  const setDriveScopeDeniedPersisted = (value: boolean) => {
    setDriveScopeDenied(value);
    writeDriveScopeDenied(value);
  };
  const readOfflineMode = () => {
    try {
      return localStorage.getItem("dyarium.mode") === "offline";
    } catch {
      return false;
    }
  };
  /**
   * Ja entrou (Google com sessao viva ou modo offline escolhido). Fora disso a
   * tela de entrada pede Google ou offline; nao existe terceira origem.
   */
  const [entered, setEntered] = useState(
    () =>
      skipServer ||
      driveSessionState() === "connected" ||
      readOfflineMode() ||
      // Conta lembrada com perfil em cache: o app abre no cofre local sem
      // pedir login. A sessao do Google so e renovada quando o usuario manda.
      (driveMarked() && cachedAccountProfile() !== null),
  );
  const [accountLocked, setAccountLocked] = useState(
    () =>
      // No APK o cofre local abre sempre; a conta Google e renovada atras sem
      // travar a tela. No site, a trava evita mostrar cache como app.
      !nativeApp &&
      driveMarked() &&
      driveSessionState() !== "connected" &&
      // Perfil em cache = conta lembrada; nao trava, nao abre janela sozinho.
      cachedAccountProfile() === null &&
      localStorage.getItem("dyarium.driveScopeDenied") !== "1" &&
      !readOfflineMode(),
  );
  /**
   * Com token de servidor as notas vem da API, nao do cache da conta: a trava
   * e do modo local-first. O token tem o proprio portao (TokenGate).
   */
  const locked = !token && accountLocked;
  /** Tentativa de abertura em curso: a sessao nao destrava antes do cofre. */
  const unlockInFlight = useRef(false);
  /** Aponta para `entrarPelaContaTravada`, usada quando o redirect volta. */
  const entrarPelaContaRef = useRef<(() => Promise<void>) | null>(null);
  /** A troca do codigo do Google esta em curso; nao sincronizar antes dela. */
  const [authReturnPending, setAuthReturnPending] = useState(() => hasAuthReturn());
  /** Erro do login que volta pelo redirect, mostrado na primeira tela. */
  const [driveLoginError, setDriveLoginError] = useState("");
  /** Renovacao silenciosa pelo Worker em curso (sem tela do Google). */
  const [renewingSession, setRenewingSession] = useState(
    () =>
      !localOnly &&
      driveMarked() &&
      driveSessionState() !== "connected" &&
      !readOfflineMode() &&
      !readDriveScopeDenied() &&
      authSessionId() !== "",
  );
  const renewingRef = useRef(false);
  /** Um laco de renovacao por vez; o Worker pode estar acordando. */
  const renewalLoopRef = useRef(false);
  /** A abertura automatica do cofre (restaurar antes de sincronizar) roda uma vez. */
  const autoOpenRef = useRef(false);
  // "Ja tenho uma instalacao propria" troca a apresentacao pelo portao do token.
  const [forceTokenGate] = useState(false);
  // Cofre do Drive abrindo: em vez do botao parado, a tela conta a etapa.
  // `done` e o fim do trabalho; quem desmonta e a entrada no app.
  const [vaultBoot, setVaultBoot] = useState<{
    stage: VaultStage;
    progress?: StepProgress;
    done: boolean;
  } | null>(null);
  const [serverAvailable, setServerAvailable] = useState(false);
  const [view, setView] = useState<ViewId>(() =>
    typeof window !== "undefined" && window.location.pathname === "/lab" ? "lab" : "notes",
  );
  // No navegador estreito a navegacao e uma gaveta: comeca fechada.
  const [navOpen, setNavOpen] = useState(() =>
    typeof window === "undefined" ? true : window.innerWidth > 900,
  );
  // Abaixo de 900 o trilho nao existe: a barra do celular e as folhas assumem.
  // A mesma consulta do `Sheet` governa a casca, para uma janela que muda de
  // tamanho (inclusive painel/rotação sem evento de resize) nao ficar no
  // layout de desktop espremido.
  const narrow = useNarrowScreen();
  const compact = narrow;
  // No APK o boot cai sempre na tela inicial com as notas; no site a aba
  // restaurada continua reabrindo a ultima nota.
  const [openEntryId, setOpenEntryId] = useState<string | null>(
    () => (nativeApp ? null : abasIniciais.activeId),
  );
  // Abas das notas comuns. O estado vive num ref junto com o React para as
  // acoes encadeadas (abrir, fechar, apagar) verem sempre o valor mais novo.
  const [tabsState, setTabsState] = useState<TabsState>(() => abasIniciais);
  const tabsRef = useRef<TabsState>(tabsState);
  /** Ids que vieram do localStorage: so eles podem ser descartados na lista. */
  const tabsIniciais = useRef<string[]>(tabsState.tabs.map((tab) => tab.id));
  const atualizarAbas = useCallback((atualizar: (atual: TabsState) => TabsState) => {
    const proximo = atualizar(tabsRef.current);
    tabsRef.current = proximo;
    setTabsState(proximo);
    return proximo;
  }, []);
  // A lista so reconcilia as abas restauradas uma vez: abrir uma nota nova
  // antes de a lista chegar nao pode ser confundido com id invalido.
  const abasReconciliadas = useRef(false);
  /** Conta aberta no pe do trilho: guarda o botao para ancorar e devolver foco. */
  // Voltar de uma tela aberta por dentro de outra (processamento a partir da
  // nota, por exemplo) precisa devolver para onde o usuario estava, e nao para
  // a primeira tela do menu.
  const [returnView, setReturnView] = useState<ViewId | null>(null);
  const [entityFocus, setEntityFocus] = useState<{
    kind: EntityKind;
    name: string;
    /** "kind": abre o editor da entidade ja no seletor de tipo (lapis da ficha). */
    edit?: "kind";
  } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const workspaceIndex = useWorkspaceIndex(refreshKey);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [bookChapters, setBookChapters] = useState<Entry[]>([]);
  const [bookChaptersLoading, setBookChaptersLoading] = useState(false);
  const [activeNotebookId, setActiveNotebookId] = useState(() => readActiveNotebook());
  const [notebookDialog, setNotebookDialog] = useState<{
    mode: "create" | "rename";
    notebook?: Notebook;
  } | null>(null);
  const [bookDialog, setBookDialog] = useState<{ notebook?: Notebook } | null>(null);
  /** Caderno esperando a confirmacao de apagar (lixeira de 7 dias). */
  const [deleteTarget, setDeleteTarget] = useState<Notebook | null>(null);
  const [deletingNotebook, setDeletingNotebook] = useState(false);
  const [ownerName, setOwnerName] = useState("");
  const [tagsOpen, setTagsOpen] = useState(false);
  /** Importacao do acervo de uma instancia self-hosted para este cofre. */
  const [importServerOpen, setImportServerOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [epubBusy, setEpubBusy] = useState(false);
  const epubInputRef = useRef<HTMLInputElement | null>(null);
  // O menu "Importar" da barra do app: servidor ou Notion, no mesmo lugar.
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const importMenuRef = useRef<HTMLDivElement | null>(null);
  /**
   * Casca do telefone: a barra tem duas linhas (escopo e acoes), as folhas
   * substituem a gaveta e a busca expande sobre a primeira linha. O estado
   * mora aqui porque a barra e de todas as telas de notas.
   */
  const [mobileSheet, setMobileSheet] = useState<
    "notebooks" | "filters" | "tags" | "more" | "you" | "import" | "tagsAll" | null
  >(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileQuery, setMobileQuery] = useState("");
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);
  /** Acoes de um caderno na folha de cadernos (renomear/apagar). */
  const [mobileNotebookMenu, setMobileNotebookMenu] = useState<{
    x: number;
    y: number;
    notebook: Notebook;
  } | null>(null);
  /** Preferencias que a lista informa para a barra (contagem, filtro, visao). */
  const [mobileList, setMobileList] = useState<{
    count: number;
    order: "recent" | "oldest" | "az" | "duracao";
    archived: boolean;
    tags: number;
    view: "lista" | "tabela" | "quadro" | "calendario";
  }>({ count: 0, order: "recent", archived: false, tags: 0, view: "lista" });
  // Tema escolhido no telefone; null segue o sistema, como no desktop.
  const [themeChoice, setThemeChoice] = useState<ThemeChoice | null>(readStoredTheme);
  // Fosco (acrilico) nos submenus: ligado por padrao, com opcao de desligar.
  const [acrylic, setAcrylic] = useState(() => {
    try {
      return localStorage.getItem("dyarium.acrylic") !== "off";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    if (!nativeApp || bootDone || !serverChecked) return undefined;
    const timer = window.setTimeout(() => setBootDone(true), 450);
    return () => window.clearTimeout(timer);
  }, [nativeApp, bootDone, serverChecked]);

  // A busca do workspace: um contador foca o campo da arvore sem depender de o
  // menu estar aberto, pelo mesmo atalho de antes (Ctrl/Cmd+K).
  const [focusSearchKey, setFocusSearchKey] = useState(0);
  /** Pagina de tag aberta; null deixa o caderno/recentes no lugar. */
  const [tagPage, setTagPage] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const { mounted: helpMounted, closing: helpClosing } = useDeferredUnmount(helpOpen);
  const [captureOpen, setCaptureOpen] = useState(false);
  /**
   * Transcricao chegando em pedacos: o servidor publica `transcript.partial` a
   * cada trecho, e o card da nota mostra as linhas enquanto sao produzidas.
   */
  const [liveTranscript, setLiveTranscript] = useState<{
    entryId: string;
    segments: Segment[];
  } | null>(null);
  const [settingsTab, setSettingsTab] = useState<
    "transcricao" | "analise" | "projetos" | "autor" | "cofre" | "dados"
  >("analise");
  /**
   * A ficha e aberta pelo proprio editor (Propriedades na nota, Painel no
   * capitulo). Estes sinais ficam em zero para o efeito existente nao abrir a
   * gaveta sozinho quando a nota monta.
   */
  const notePanelKey = 0;
  const chapterPanelKey = 0;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (compact) {
          // No telefone a busca expande sobre a primeira linha da barra.
          setMobileSearchOpen(true);
          window.setTimeout(() => mobileSearchRef.current?.focus(), 0);
          return;
        }
        setNavOpen(true);
        setFocusSearchKey((key) => key + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [compact]);

  // Tema: a escolha (Claro, Escuro, Preto) vale em qualquer largura. Sem
  // escolha, o tema segue o sistema e e re-resolvido quando ele muda.
  useEffect(() => {
    storeTheme(themeChoice);
    const root = document.documentElement;
    const sync = () => applyTheme(root, resolveTheme(themeChoice));
    sync();
    const media = typeof window.matchMedia === "function" ? window.matchMedia(SYSTEM_THEME_QUERY) : null;
    media?.addEventListener?.("change", sync);
    return () => media?.removeEventListener?.("change", sync);
  }, [themeChoice]);

  // Vidro fosco: `data-acrylic` liga/desliga no CSS, sem estilo solto.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.acrylic = acrylic ? "on" : "off";
    try {
      localStorage.setItem("dyarium.acrylic", acrylic ? "on" : "off");
    } catch {
      // sem storage: vale para esta sessao
    }
  }, [acrylic]);

  // A busca do telefone recebe o foco assim que a linha troca de papel.
  useEffect(() => {
    if (mobileSearchOpen) mobileSearchRef.current?.focus();
  }, [mobileSearchOpen]);

  // Sair da home fecha a busca e as folhas: nota aberta, visao ou caderno novo
  // comecam limpos.
  useEffect(() => {
    setMobileSheet(null);
    setMobileSearchOpen(false);
    setMobileQuery("");
  }, [openEntryId, view, activeNotebookId, tagPage]);

  // Voltar para o desktop com uma folha aberta deixaria um dialogo sem casca.
  useEffect(() => {
    if (compact) return;
    setMobileSheet(null);
    setMobileSearchOpen(false);
  }, [compact]);

  // Fecha o menu de importacao ao clicar fora ou com Esc, como os outros menus.
  // Na folha, o veu cuida do toque fora.
  useEffect(() => {
    if (!importMenuOpen || narrow) return;
    const onPointer = (event: MouseEvent) => {
      if (importMenuRef.current && !importMenuRef.current.contains(event.target as Node)) {
        setImportMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [importMenuOpen, narrow]);
  useEscape(importMenuOpen, () => setImportMenuOpen(false));
  // Na gaveta estreita, Esc fecha a navegacao como o fundo escurecido.
  useEscape(compact && navOpen, () => setNavOpen(false));
  // A nota aberta tem o seu proprio contador: um evento de outra entrada não
  // pode obrigar a nota visivel a recarregar tudo.
  const [noteRefreshKey, setNoteRefreshKey] = useState(0);
  const openEntryRef = useRef<string | null>(null);
  useEffect(() => {
    openEntryRef.current = openEntryId;
  }, [openEntryId]);
  /**
   * Ultima nota aberta, mesmo depois de voltar para a pagina. A primeira aba
   * criada na pagina guarda a nota que estava no editor; sem isto, voltar e
   * abrir outra em nova aba perderia a anterior.
   */
  const lastOpenEntryRef = useRef<string | null>(openEntryId);
  const [failures, setFailures] = useState<Record<string, string>>({});
  // No caderno MCP o no escolhido na arvore dirige a superficie inteira. A
  // selecao e estado do App, nao URL: arvore e superficie leem o mesmo valor.
  const [pjNode, setPjNode] = useState<ProjectsNode>({ kind: "all" });
  useEffect(() => {
    setPjNode({ kind: "all" });
  }, [activeNotebookId]);

  // Historico interno: cada tela/nota aberta empilha a anterior; o voltar do
  // Android e a seta do telefone desempilham ate a tela inicial. Sem isto o
  // botao do sistema encerrava o app com uma nota aberta.
  const navStateRef = useRef<NavSnapshot>({
    view,
    openEntryId,
    activeNotebookId,
    tagPage,
    returnView,
    tabs: tabsState,
    pjNode,
  });
  navStateRef.current = {
    view,
    openEntryId,
    activeNotebookId,
    tagPage,
    returnView,
    tabs: tabsState,
    pjNode,
  };
  const navStackRef = useRef<NavSnapshot[]>([]);

  const recordNav = useCallback(() => {
    const current = navStateRef.current;
    const stack = navStackRef.current;
    const last = stack[stack.length - 1];
    if (last && sameNav(last, current)) return;
    stack.push(current);
    if (stack.length > 50) stack.shift();
  }, []);

  const applyNavSnapshot = useCallback(
    (snapshot: NavSnapshot) => {
      setTagPage(snapshot.tagPage);
      setReturnView(snapshot.returnView);
      setActiveNotebookId(snapshot.activeNotebookId);
      writeActiveNotebook(snapshot.activeNotebookId);
      setPjNode(snapshot.pjNode);
      atualizarAbas(() => snapshot.tabs);
      setOpenEntryId(snapshot.openEntryId);
      setView(snapshot.view);
    },
    [atualizarAbas],
  );

  /** Pop do historico com animacao de voltar; false quando nao havia nada. */
  const popNav = useCallback((): boolean => {
    const previous = navStackRef.current.pop();
    if (!previous) return false;
    navigate("back", () => applyNavSnapshot(previous));
    return true;
  }, [applyNavSnapshot]);
  // /lab e uma pagina de verdade: recarregar a aba continua no processamento,
  // e o endereco fica estavel para deixar a aba aberta no PC.
  useEffect(() => {
    const path = view === "lab" ? "/lab" : "/";
    if (window.location.pathname !== path) {
      window.history.replaceState(null, "", path);
    }
  }, [view]);

  // Cada tela virada vira log e metrica do diagnostico (nome tecnico, sem
  // conteudo). A primeira tambem conta: o modulo guarda a pendente.
  useEffect(() => {
    trackView(view);
  }, [view]);

  const [entryProgress, setEntryProgress] = useState<Record<string, { stage: string; done: number; total: number }>>({});
  const { notify } = useToast();
  const refreshTimer = useRef<number | null>(null);

  // Coalesce bursts of events into a single refresh so the UI stays responsive.
  const bumpRefresh = useCallback(() => {
    if (refreshTimer.current !== null) {
      return;
    }
    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = null;
      setRefreshKey((key) => key + 1);
    }, 350);
  }, []);

  /**
   * Recarrega lista e nota aberta. Toda escrita passa por aqui: o cofre em
   * pasta espera alguns minutos de silencio para gravar so o que mudou.
   *
   * Fica entre os hooks (antes dos retornos condicionais) porque a assinatura
   * da importacao em segundo plano tambem precisa dele quando a tarefa termina.
   */
  const refresh = () => {
    setRefreshKey((key) => key + 1);
    setNoteRefreshKey((key) => key + 1);
    markVaultDirty();
  };

  /**
   * Recarrega lista e nota aberta sem marcar o cofre para envio. E o que o
   * login precisa: o retrato do Drive acabou de entrar no banco, e a lista
   * montada antes da abertura continuaria mostrando o estado vazio.
   */
  const recarregarNotas = () => {
    setRefreshKey((key) => key + 1);
    setNoteRefreshKey((key) => key + 1);
  };

  // Servico de sincronizacao em segundo plano: empurra mudancas locais e puxa
  // atualizacoes do Drive/pasta sem travar a tela. O APK chama os ganchos
  // __dyariumOnResume/__dyariumOnPause pelo MainActivity.
  useEffect(() => {
    const parar = startBackgroundSync({
      onApplied: () => {
        setRefreshKey((key) => key + 1);
        setNoteRefreshKey((key) => key + 1);
      },
    });
    const host = window as unknown as {
      __dyariumOnResume?: () => void;
      __dyariumOnPause?: () => void;
    };
    const onResume = () => {
      requestBackgroundSync("resume");
    };
    const onPause = () => {
      requestBackgroundSync("local");
      void runVaultSync().catch(() => undefined);
    };
    host.__dyariumOnResume = onResume;
    host.__dyariumOnPause = onPause;
    return () => {
      parar();
      if (host.__dyariumOnResume === onResume) delete host.__dyariumOnResume;
      if (host.__dyariumOnPause === onPause) delete host.__dyariumOnPause;
    };
  }, []);

  // A importacao do servidor roda fora do dialogo. Quando a tarefa termina —
  // com resultado ou com erro, porque notas podem ter entrado antes de falhar —
  // a lista recarrega, como o antigo `onImported` fazia. O flush do cofre agora
  // e da propria tarefa (5 s depois do fim), nao de quem abriu o dialogo.
  useEffect(() => {
    let visto: ImportJobState | null = null;
    return subscribeImportJob(() => {
      const estado = importJobState();
      if (visto === estado) return;
      visto = estado;
      if (estado.status === "done" || estado.status === "error") refresh();
    });
    // `refresh` so mexe em setters e na marca do cofre: a assinatura e a mesma.
  }, []);

  const handleEvent = useCallback(
    (event: ServerEvent) => {
      const id = typeof event.data.entry_id === "string" ? event.data.entry_id : "";
      if (id && (event.name === "analysis.ready" || event.name === "entry.status")) {
        api.invalidateAnalysis(id);
      }
      switch (event.name) {
        // Revisao por janela: so a nota aberta precisa recarregar. O feed de
        // atividades nao muda aqui (a passada ainda nao terminou).
        case "transcript.partial": {
          if (!id) break;
          setLiveTranscript((current) => {
            const base = current && current.entryId === id ? current.segments : [];
            const text = String(event.data.text ?? "").trim();
            if (text === "") return current;
            return {
              entryId: id,
              segments: [
                ...base,
                {
                  start_ms: Number(event.data.start_ms ?? 0),
                  end_ms: Number(event.data.end_ms ?? 0),
                  text,
                },
              ],
            };
          });
          break;
        }
        case "transcript.revised":
          if (id && id === openEntryRef.current) {
            setNoteRefreshKey((key) => key + 1);
          }
          break;
        case "entry.status":
        case "transcript.ready":
          if (id) {
            setLiveTranscript((current) => (current?.entryId === id ? null : current));
          }
          bumpRefresh();
          if (id && id === openEntryRef.current) {
            setNoteRefreshKey((key) => key + 1);
          }
          break;
        case "analysis.ready":
        case "entry.failed":
        case "model.download":
        case "notebook.changed":
          bumpRefresh();
          if (id && id === openEntryRef.current) {
            setNoteRefreshKey((key) => key + 1);
          }
          break;
        case "job.progress":
          if (id) {
            setEntryProgress((map) => ({
              ...map,
              [id]: {
                stage: String(event.data.stage ?? ""),
                done: Number(event.data.done ?? 0),
                total: Number(event.data.total ?? 0),
              },
            }));
          }
          break;
        default:
          break;
      }
      if (!id) {
        return;
      }
      if (event.name === "entry.failed") {
        const reason = String(event.data.reason ?? "falha ao processar");
        setFailures((map) => ({ ...map, [id]: reason }));
        setEntryProgress((map) => {
          const next = { ...map };
          delete next[id];
          return next;
        });
        // A falha nao vira toast: a lista marca a nota e o detalhe abre com ela.
      } else if (event.name === "entry.status") {
        const status = String(event.data.status ?? "");
        if (status === "ready" || status === "transcribed" || status === "failed") {
          setEntryProgress((map) => {
            if (!(id in map)) {
              return map;
            }
            const next = { ...map };
            delete next[id];
            return next;
          });
        }
        setFailures((map) => {
          if (!(id in map)) {
            return map;
          }
          const next = { ...map };
          delete next[id];
          return next;
        });
      }
    },
    [notify, bumpRefresh],
  );
  useEvents(token, handleEvent);

  // O primeiro acesso e publico: sem token, a instancia ainda nao foi
  // reivindicada. Falha de rede cai no portao de token normal.
  useEffect(() => {
    if (skipServer) {
      // Dev sem servidor ou APK: a resposta ja e conhecida e o portao do token
      // nao pode esconder o cofre local.
      setServerChecked(true);
      return;
    }
    let active = true;
    probeServer()
      .then((ok) => {
        if (!active) return;
        setServerAvailable(ok);
        // Site estatico: nao existe /api/v1. O cofre do navegador assume.
        if (!ok) return;
        return getSetupState().then((state) => {
          if (active && state.required) setSetupRequired(true);
        });
      })
      .finally(() => {
        if (active) setServerChecked(true);
      });
    return () => {
      active = false;
    };
  }, [skipServer]);

  // Cofre em pasta: grava o pendente ao abrir e ao fechar a aba. O alvo e o
  // Drive quando ha sessao viva; sem sessao, cai na pasta lembrada. Enquanto a
  // conta esta travada nada e gravado: o alvo e o proprio Drive, e o sync so
  // volta quando o cofre abrir.
  useEffect(() => {
    if (locked) return;
    if (!onboarded && !accountRemembered) return;
    // Voltamos do login: o cofre ainda vai abrir depois da troca do codigo.
    // Sincronizar agora subiria o banco local (vazio) por cima do que esta no
    // Drive, com uma chave que nem e a do cofre.
    if (authReturnPending) return;
    const semDrive = !driveClient();
    if (semDrive) {
      setVaultTargetKind("folder");
      setVaultTarget(async () => rememberFolder());
    } else {
      // Com Drive, restaura o retrato ANTES de qualquer sync. Um banco local
      // vazio (cache despejado, navegador novo) nao pode ser lido como "o
      // usuario apagou tudo" e limpar a pasta do Drive.
      setVaultTargetKind("drive");
      setVaultTarget(() => driveVaultRoot().catch(() => null));
      if (!autoOpenRef.current) {
        autoOpenRef.current = true;
        void connectAccount({ attachments: "skip", sync: "background" })
          .then(() => recarregarNotas())
          .catch((causa: unknown) => {
            console.warn("[drive] abertura automatica falhou", causa);
          });
      }
    }
    const flush = () => {
      // Sem a restauracao desta pagina, o sync poderia apagar arquivos que so
      // existem no Drive.
      if (driveClient() && !vaultIsOpen()) return;
      void runVaultSync().catch(() => undefined);
    };
    // O celular congela a aba ao trocar de app sem disparar `pagehide`; a
    // visibilidade e o ultimo aviso confiavel antes de a rede morrer.
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [onboarded, accountRemembered, locked, authReturnPending]);

  // Todo login que termina deixa a marca do Drive e atualiza a UI. A sessao
  // nao destrava antes do fim de `openDriveVault` (unlockInFlight).
  useEffect(
    () =>
      onDriveSessionChange(() => {
        if (driveSessionState() === "connected") rememberDriveVault();
        setAccount(driveProfile() ?? cachedAccountProfile());
        setDriveLive(driveSessionState());
        if (unlockInFlight.current) return;
        setAccountLocked(
          driveMarked() &&
            driveSessionState() !== "connected" &&
            cachedAccountProfile() === null,
        );
      }),
    [],
  );

  // Renova a sessao pelo Worker, sem abrir o Google. E o caminho que faz o site
  // abrir direto em qualquer aba enquanto a permissao existir.
  const renovarSessao = useCallback(async (): Promise<boolean> => {
    if (renewingRef.current) return false;
    renewingRef.current = true;
    try {
      const ok = await renewDriveSession();
      if (!ok) return false;
      setAccount(driveProfile() ?? cachedAccountProfile());
      setDriveLive(driveSessionState());
      setAccountLocked(false);
      setEntered(true);
      setVaultTargetKind("drive");
      setVaultTarget(() => driveVaultRoot().catch(() => null));
      try {
        // Restaura o retrato e so entao sincroniza; o mesmo caminho do login.
        await connectAccount({ attachments: "skip", sync: "background" });
        recarregarNotas();
      } catch (causa) {
        console.warn("[drive] abertura automatica falhou", causa);
      }
      return true;
    } finally {
      renewingRef.current = false;
    }
  }, []);

  /**
   * Renova com algumas tentativas. O Worker pode estar acordando ou a rede
   * piscar; uma unica falha deixava "reconectar" no rodape a sessao inteira.
   * A sessao definitivamente vencida (o Worker apagou o id) nao e insistida:
   * a reconexao passa a ser acao explicita do usuario.
   */
  const renovarComRetry = useCallback(async (): Promise<boolean> => {
    if (readOfflineMode() || driveScopeDenied) return false;
    if (!driveMarked() || !authSessionId()) return false;
    if (renewalLoopRef.current) return false;
    renewalLoopRef.current = true;
    setRenewingSession(true);
    try {
      return await renewWithRetry(renovarSessao, {
        connected: () => driveSessionState() === "connected",
        sessionGone: () => !authSessionId(),
      });
    } finally {
      renewalLoopRef.current = false;
      setRenewingSession(false);
    }
  }, [driveScopeDenied, renovarSessao]);

  // Token venceu no meio da sessao: o Worker emite outro em silencio.
  useEffect(
    () =>
      onDriveSessionChange(() => {
        if (driveSessionState() === "expired") void renovarComRetry();
      }),
    [renovarComRetry],
  );

  // A abertura automatica so vale quando este navegador ja tem um id de sessao:
  // sem ele nao ha o que renovar, e a primeira tela continua sendo o caminho.
  useEffect(() => {
    if (!serverChecked || localOnly) return;
    if (authReturnPending) return;
    if (driveSessionState() === "connected") return;
    if (!driveMarked() || readOfflineMode() || driveScopeDenied || !authSessionId()) return;
    void renovarComRetry();
  }, [serverChecked, localOnly, authReturnPending, driveScopeDenied, renovarComRetry]);

  // Rede de volta ou aba visivel de novo: o worker pode responder agora mesmo
  // que antes estava offline. Sem isto, uma falha passageira ficava congelada.
  useEffect(() => {
    if (!serverChecked || localOnly) return;
    const tentar = () => {
      if (driveSessionState() === "connected") return;
      if (!driveMarked() || readOfflineMode() || driveScopeDenied || !authSessionId()) return;
      void renovarComRetry();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") tentar();
    };
    window.addEventListener("online", tentar);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", tentar);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [serverChecked, localOnly, driveScopeDenied, renovarComRetry]);

  useEffect(() => onAccountChange((p) => setAccount(p ?? driveProfile())), []);

  // A volta do login (a aba inteira foi ao Google) chega com o codigo; a troca
  // no Worker e assincrona e precisa abrir o cofre ANTES do app aparecer. So o
  // App consome o sinal; a primeira tela recebe o erro por prop.
  useEffect(() => {
    if (!serverChecked) return;
    let vivo = true;
    void takeDriveLoginReturn().then((retorno) => {
      if (!vivo) return;
      setAuthReturnPending(false);
      if (!retorno) return;
      if ("erro" in retorno) {
        const motivo = describeDriveError(new Error(retorno.erro));
        setDriveLoginError(motivo);
        notify(motivo, "error");
        return;
      }
      setDriveLoginError("");
      void entrarPelaContaRef.current?.().catch(() => undefined);
    });
    return () => {
      vivo = false;
    };
  }, [serverChecked, notify]);

  // A token already stored may be stale (rotated on the server) or simply
  // wrong; validate it on load and fall back to the gate. A network failure
  // keeps the token so the app can still be used offline with cached data.
  useEffect(() => {
    if (skipServer) return;
    const stored = getToken();
    if (!stored) {
      return;
    }
    let active = true;
    verifyToken(stored)
      .then((ok) => {
        if (active && !ok) {
          clearToken();
          setTokenState("");
          setAuthError("Token invalido. Informe o token novamente.");
        }
      })
      .catch(() => {
        // Offline: keep the stored token and serve cached data.
      });
    return () => {
      active = false;
    };
  }, [skipServer]);

  // Cadernos: espelho do servidor. A selecao fica no navegador; se o caderno
  // sumiu, cai no padrao.
  useEffect(() => {
    let active = true;
    api
      .listNotebooks()
      .then((result) => {
        if (!active) return;
        const list = result.notebooks ?? [];
        setNotebooks(list);
        setActiveNotebookId((current) => {
          if (current === ALL_NOTEBOOKS) return current;
          if (list.some((notebook) => notebook.id === current)) return current;
          return ALL_NOTEBOOKS;
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [token, refreshKey]);

  useEffect(() => {
    void api
      .getSettings()
      .then((settings) => setOwnerName(settings.owner_name ?? ""))
      .catch(() => undefined);
  }, [token]);

  // Validate the token against the API before storing it, so a wrong token
  // keeps the gate open instead of entering an empty (broken) session.
  const handleLogin = async (value: string) => {
    setCheckingToken(true);
    setAuthError("");
    try {
      const ok = await verifyToken(value);
      if (!ok) {
        setAuthError("Token invalido. Confira o valor e tente de novo.");
        return;
      }
      setToken(value);
      setTokenState(value);
      if (!tokenIsPersisted()) {
        notify("O navegador bloqueou o armazenamento. O token vale só até fechar esta aba.", "info");
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setAuthError("Não foi possível validar o token. Tente de novo.");
        return;
      }
      // Falha de rede: entra em modo offline com o token informado.
      setToken(value);
      setTokenState(value);
      if (!tokenIsPersisted()) {
        notify("O navegador bloqueou o armazenamento. O token vale só até fechar esta aba.", "info");
      }
    } finally {
      setCheckingToken(false);
    }
  };

  const activeNotebook =
    activeNotebookId === ALL_NOTEBOOKS
      ? null
      : (notebooks.find((notebook) => notebook.id === activeNotebookId) ?? null);
  const isBook = activeNotebook?.kind === "book";
  const isMcp = activeNotebook?.kind === "mcp";

  // Uma unica carga do indice de projetos serve as duas superficies: a arvore
  // da sidebar e a area principal. Fora do caderno MCP nao busca nada.
  const projectsData = useProjectsIndex(isMcp ? activeNotebookId : "", refreshKey);

  // A lista de capitulos vive na sidebar, no lugar das notas. O App e o dono
  // dela para a sidebar e a casa do livro verem a mesma ordem.
  useEffect(() => {
    // Sem token o livro tambem tem capitulos: eles moram no cofre do navegador.
    if (!activeNotebook || activeNotebook.kind !== "book") {
      setBookChapters([]);
      setBookChaptersLoading(false);
      return;
    }
    let active = true;
    setBookChaptersLoading(true);
    void (async () => {
      const cached =
        (await api.listEntriesCached({ notebook_id: activeNotebook.id, limit: 1000 })) ??
        (await api.listEntriesCached({
          notebook_id: activeNotebook.id,
          include_words: true,
          limit: 1000,
        }));
      if (active && cached?.entries) setBookChapters(orderedChapters(cached.entries));
      try {
        const result = await api.listAllEntries({
          notebook_id: activeNotebook.id,
          include_words: true,
          limit: 1000,
        });
        if (active) setBookChapters(orderedChapters(result.entries ?? []));
      } catch {
        // Sem rede e com cache: mantem a lista que ja esta na tela.
      } finally {
        if (active) setBookChaptersLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token, activeNotebook?.id, activeNotebook?.kind, refreshKey]);

  // Abas: grava sempre que a mesa muda, para o recarregamento devolver o mesmo.
  useEffect(() => {
    writeTabs(tabsState);
  }, [tabsState]);

  // Abas restauradas: a primeira lista completa que chega descarta os ids que
  // nao existem mais e confirma o titulo das que ficaram. Abrir uma nota nova
  // enquanto isso nao a marca como invalida: so os ids restaurados sao
  // reconciliados, uma vez.
  useEffect(() => {
    if (tabsState.tabs.length === 0) return undefined;
    let active = true;
    const aplicar = (entries: Entry[], completo: boolean) => {
      if (!active) return;
      const porId = new Map(entries.map((entry) => [entry.id, noteTitle(entry)]));
      atualizarAbas((atual) => {
        let proximo = atual;
        for (const tab of atual.tabs) {
          const titulo = porId.get(tab.id);
          if (titulo) proximo = setTabTitle(proximo, tab.id, titulo);
        }
        if (completo && !abasReconciliadas.current) {
          const sumiram = new Set(tabsIniciais.current.filter((id) => !porId.has(id)));
          if (sumiram.size > 0) {
            proximo = reconcileTabs(proximo, (id) => !sumiram.has(id));
          }
        }
        return proximo;
      });
      if (completo && !abasReconciliadas.current) {
        abasReconciliadas.current = true;
        const sumiram = tabsIniciais.current;
        setOpenEntryId((atual) => {
          if (!atual || !sumiram.includes(atual) || porId.has(atual)) return atual;
          return tabsRef.current.activeId;
        });
      }
    };
    // O cache pinta os titulos antes da rede; a lista completa reconcilia.
    void api
      .listEntriesCached({ limit: 1000, exclude_books: true })
      .then((resultado) => {
        if (resultado?.entries) aplicar(resultado.entries, false);
      })
      .catch(() => undefined);
    void api
      .listAllEntries({ exclude_books: true })
      .then((resultado) => aplicar(resultado.entries ?? [], true))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [atualizarAbas, tabsState.tabs.length, refreshKey]);

  /**
   * Gancho do voltar do Android, registrado uma vez antes de qualquer retorno
   * antecipado (regra dos hooks). A funcao que decide e trocada mais abaixo.
   */
  const backRef = useRef<() => boolean>(() => false);
  useEffect(() => installBackHandler(() => backRef.current()), []);

  if (setupRequired) {
    return (
      <SetupGate
        onDone={(value) => {
          setToken(value);
          setTokenState(value);
          setSetupRequired(false);
          if (window.location.pathname.startsWith("/setup")) {
            window.history.replaceState({}, "", "/");
          }
        }}
      />
    );
  }

  // Servidor sem token pede o token; site estatico abre o cofre local.
  if (!serverChecked) {
    return nativeApp ? <BootSplash done={false} /> : null;
  }

  const finishOnboarding = () => {
    try {
      localStorage.setItem("dyarium.onboarded", "1");
    } catch {
      // sem localStorage a apresentacao volta na proxima abertura; nada se perde
    }
    setOnboarded(true);
  };

  /**
   * Sair da conta: grava o pendente, apaga o cache local e recarrega vazio. Se
   * a gravacao falhar, so a confirmacao destrutiva passa.
   */
  /** Offline: as notas ficam neste navegador, sem Drive e sem pasta. */
  const entrarOffline = () => {
    setDriveScopeDeniedPersisted(false);
    try {
      localStorage.setItem("dyarium.mode", "offline");
    } catch {
      // sem storage o modo vale so para esta aba
    }
    setAccountLocked(false);
    setEntered(true);
    setVaultTargetKind("none");
    setVaultTarget(async () => null);
    setAccount(driveProfile() ?? cachedAccountProfile());
    finishOnboarding();
    recarregarNotas();
  };

  /**
   * O cofre abriu: a tela travada sai e o app entra com o banco ja restaurado.
   * O onboarding fica gravado como em qualquer entrada pela conta.
   */
  const desbloquear = () => {
    // O alvo volta a ser o Drive antes de o app aparecer: nenhuma gravacao
    // pendente pode cair na pasta lembrada por causa da trava.
    setVaultTargetKind("drive");
    setVaultTarget(async () => driveVaultRoot());
    setVaultBoot(null);
    setAccountLocked(false);
    setEntered(true);
    setDriveScopeDeniedPersisted(false);
    try {
      localStorage.removeItem("dyarium.mode");
    } catch {
      // sem storage o modo vale so para esta aba
    }
    setAccount(driveProfile() ?? cachedAccountProfile());
    finishOnboarding();
    // O retrato entrou no banco agora: a lista que ja estava montada (tela do
    // Drive, trava ou aba aberta antes do redirect) precisa reler.
    recarregarNotas();
  };

  /**
   * Entrada interativa da tela travada: o mesmo caminho unico de sempre
   * (`connectAccount`), com a janela do Google quando ela for necessaria.
   */
  const entrarPelaContaTravada = async () => {
    if (unlockInFlight.current) return;
    unlockInFlight.current = true;
    setVaultBoot({ stage: "conectando", done: false });
    try {
      await connectAccount({
        // Login da trava: a tela destrava no fim do apply, e o resto (sync e
        // capas) segue no sinal discreto da linha do Drive.
        attachments: "skip",
        sync: "background",
        onStage: (stage: VaultStage) => setVaultBoot({ stage, done: false }),
        onProgress: (progress: StepProgress) =>
          setVaultBoot((atual) => (atual ? { ...atual, progress } : atual)),
      });
      desbloquear();
    } catch (causa) {
      const texto = causa instanceof Error ? causa.message : "";
      if (/drive_nao_autorizado/i.test(texto)) {
        setDriveScopeDeniedPersisted(true);
        setAccountLocked(false);
        setVaultBoot(null);
        finishOnboarding();
        unlockInFlight.current = false;
        return;
      }
      // O motivo tecnico fica no console; a tela de escolha (ou o aviso) mostra
      // a causa em uma linha. A falha nunca passa em silencio.
      console.error("[drive] falha ao entrar pela conta", causa);
      setVaultBoot(null);
      const motivo = describeDriveError(causa);
      notify(motivo, "error");
      throw causa;
    } finally {
      unlockInFlight.current = false;
    }
  };
  // A volta do redirect usa a mesma rotina, mesmo quando a conta nao estava
  // travada (tela do Drive ou app ja aberto).
  entrarPelaContaRef.current = entrarPelaContaTravada;

  if (!token && (serverAvailable || forceTokenGate)) {
    return (
      <TokenGate
        onSubmit={(value) => void handleLogin(value)}
        error={authError}
        checking={checkingToken}
      />
    );
  }

  // Marca do Drive sem sessao viva: o cache da conta nao vira o app. A trava
  // vem antes da apresentacao para quem ja tem conta nunca ver a primeira tela.
  if (locked && renewingSession && !vaultBoot) {
    return (
      <div className="account-gate-boot">
        <VaultBoot stage="conectando" done={false} />
      </div>
    );
  }

  if (locked) {
    if (vaultBoot) {
      return (
        <div className="account-gate-boot">
          <VaultBoot
            stage={vaultBoot.stage}
            progress={vaultBoot.progress}
            done={vaultBoot.done}
          />
        </div>
      );
    }
    return (
      <FirstRun
        googleReady={driveConfigured()}
        onDriveChosen={entrarPelaContaTravada}
        onUseBrowserOnly={entrarOffline}
        initialError={driveLoginError}
      />
    );
  }

  // Entrada do site: sem sessao viva e sem o modo offline escolhido, a tela
  // pede Google ou offline. E o unico lugar que decide de onde vem o dado.
  if (!token && !serverAvailable && !forceTokenGate && !entered && !driveScopeDenied) {
    return (
      <>
        {/* A primeira tela fica montada e escondida enquanto o cofre abre: e
            ela que guarda a linha de erro do Drive (o FirstRun mostra o
            motivo da falha), e desmonta-la perderia a mensagem. */}
        <div className="vault-boot-underlay" hidden={vaultBoot !== null}>
          <FirstRun
            googleReady={driveConfigured()}
            initialError={driveLoginError}
            onDriveChosen={async () => {
              // "conectando" entra antes do clique virar promessa: a tela de
              // carregamento nao espera o Google responder para aparecer.
              setVaultBoot({ stage: "conectando", done: false });
              try {
                // Entrada unica: login, abertura (Drive + local unidos, sem
                // passar por cima do mais novo) e o sync da uniao. A marca do
                // Drive nasce aqui, no fim. O caminho e o rapido: a primeira
                // tela sai com o retrato aplicado, e o sync/capas continuam.
                await connectAccount({
                  attachments: "skip",
                  sync: "background",
                  // Cada etapa chega sem o progresso da anterior: a contagem
                  // de notas nao pode aparecer no passo dos anexos.
                  onStage: (stage: VaultStage) => setVaultBoot({ stage, done: false }),
                  onProgress: (progress: StepProgress) =>
                    setVaultBoot((current) =>
                      current ? { ...current, progress } : current,
                    ),
                });
                setVaultTargetKind("drive");
                setVaultTarget(() => driveVaultRoot().catch(() => null));
                setVaultBoot((current) => (current ? { ...current, done: true } : current));
                await aguardar(VAULT_READY_HOLD_MS);
                setVaultBoot(null);
                setDriveScopeDeniedPersisted(false);
                finishOnboarding();
              } catch (causa) {
                const texto = causa instanceof Error ? causa.message : "";
                if (/drive_nao_autorizado/i.test(texto)) {
                  setDriveScopeDeniedPersisted(true);
                  setVaultBoot(null);
                  finishOnboarding();
                  return;
                }
                // De volta a primeira tela, que mostra a causa em uma linha.
                setVaultBoot(null);
                throw causa;
              }
            }}
            onUseBrowserOnly={entrarOffline}
          />
        </div>
        {vaultBoot && (
          <VaultBoot
            stage={vaultBoot.stage}
            progress={vaultBoot.progress}
            done={vaultBoot.done}
          />
        )}
      </>
    );
  }

  const closeDrawer = () => {
    if (window.innerWidth <= 900) setNavOpen(false);
  };

  /**
   * Abre uma nota comum em visao unica. Todo clique normal — lista, mapa,
   * calendario, busca, Notion, link interno — passa por aqui e nao cria aba:
   * se havia abas, elas fecham e a nota escolhida fica sozinha no editor.
   */
  const openNote = (id: string) => {
    recordNav();
    navigate("forward", () => {
      if (tabsRef.current.tabs.length > 0) atualizarAbas(() => EMPTY_TABS);
      setTagPage(null);
      setOpenEntryId(id);
      lastOpenEntryRef.current = id;
      // Abrir pela lista de audios volta para a lista de audios, nao para as
      // notas: o escopo de origem manda.
      setView((atual) => (atual === "audios" ? "audios" : "notes"));
      closeDrawer();
    }, `note:${id}`);
  };

  /**
   * "Abrir em nova aba" (menu da lista) e o unico gesto que cria aba. Sem abas,
   * a nota aberta vira a primeira e a escolhida a segunda; com abas, a escolhida
   * entra no fim (ou so e ativada, se ja for aba).
   */
  const openNoteInNewTab = (id: string, title = "") => {
    recordNav();
    navigate("forward", () => {
      atualizarAbas((atual) =>
        openInNewTab(atual, id, title, openEntryRef.current ?? lastOpenEntryRef.current),
      );
      setTagPage(null);
      setOpenEntryId(id);
      lastOpenEntryRef.current = id;
      setView("notes");
      closeDrawer();
    });
  };

  const selectNoteTab = (id: string) => {
    // Trocar de aba e uma navegacao lateral: a nova nota entra da direita,
    // como abrir uma nota; fechar devolve pela esquerda.
    recordNav();
    navigate("forward", () => {
      atualizarAbas((atual) => activateTab(atual, id));
      setTagPage(null);
      setOpenEntryId(id);
      lastOpenEntryRef.current = id;
      setView("notes");
    });
  };

  /** Fecha a aba; se era a ativa, a vizinha assume (ou o inicio). */
  const closeNoteTab = (id: string) => {
    navigate("back", () => {
      const proximo = atualizarAbas((atual) => closeTab(atual, id));
      if (openEntryRef.current === id) setOpenEntryId(proximo.activeId);
    });
  };

  /** Notas apagadas ou arquivadas levam a aba delas junto. */
  const closeTabsFor = (ids: string[]) => {
    if (ids.length === 0) return;
    navigate("back", () => {
      const proximo = atualizarAbas((atual) => closeTabs(atual, ids));
      if (openEntryRef.current && ids.includes(openEntryRef.current)) {
        setOpenEntryId(proximo.activeId);
      }
    });
  };


  // Voltar do Android/telefone: fecha overlay, depois desempilha o historico
  // ate a tela inicial. Nada de sair do app com nota ou tela aberta.
  backRef.current = () => {
    if (closeTopOverlay()) return true;
    if (popNav()) return true;
    const current = navStateRef.current;
    if (current.openEntryId || current.view !== "notes" || current.tagPage) {
      navigate("back", () => {
        setTagPage(null);
        setReturnView(null);
        setOpenEntryId(null);
        setView("notes");
        if (current.view === "audios") atualizarAbas(() => EMPTY_TABS);
      });
      return true;
    }
    return false;
  };

  const selectNotebook = (id: string) => {
    recordNav();
    navigate("back", () => {
      setActiveNotebookId(id);
      writeActiveNotebook(id);
      setTagPage(null);
      setOpenEntryId(null);
      setView("notes");
      closeDrawer();
    });
  };

  /** Recentes: a biblioteca inteira, sem caderno escolhido. */
  const openRecents = () => {
    recordNav();
    navigate("back", () => {
      setActiveNotebookId(ALL_NOTEBOOKS);
      writeActiveNotebook(ALL_NOTEBOOKS);
      setTagPage(null);
      setOpenEntryId(null);
      setView("notes");
      closeDrawer();
    });
  };

  /** Pagina de tag: todas as notas com ela, no mesmo corpo do caderno. */
  const openTag = (name: string) => {
    recordNav();
    navigate("back", () => {
      setTagPage(name);
      setOpenEntryId(null);
      setView("notes");
      closeDrawer();
    });
  };

  /** Abre um capitulo dentro do livro: o livro vira o escopo do main. */
  const openBookChapter = (bookId: string, chapterId: string) => {
    recordNav();
    navigate("forward", () => {
      setActiveNotebookId(bookId);
      writeActiveNotebook(bookId);
      setTagPage(null);
      setOpenEntryId(chapterId);
      setView("notes");
      closeDrawer();
    });
  };

  // Em "todos os cadernos" a nota nova nasce no padrao: o escopo e uma visao,
  // nao um caderno de verdade.
  const targetNotebookId = () =>
    activeNotebookId === ALL_NOTEBOOKS
      ? (notebooks.find((notebook) => notebook.is_default)?.id ?? DEFAULT_NOTEBOOK_ID)
      : activeNotebookId;

  const createNote = async () => {
    try {
      if (isBook && activeNotebook) {
        await createBookChapter("chapter");
        return;
      }
      const entry = await api.createEntry("", null, targetNotebookId());
      openNote(entry.id);
      refresh();
    } catch {
      notify(isBook ? "Não foi possível criar o capítulo." : "Não foi possível criar a nota.", "error");
      refresh();
    }
  };

  // O calendario cria a nota de hoje (data de geracao) e abre no editor.
  const createCalendarNote = async (title: string) => {
    const entry = await api.createEntry(title, null, targetNotebookId());
    openNote(entry.id);
    refresh();
  };

  const createBookChapter = async (kind: ChapterKind) => {
    if (!activeNotebook) return;
    try {
      const created = await api.createEntry("Sem título", null, activeNotebook.id, kind);
      setBookChapters((current) => orderedChapters([...current, created]));
      recordNav();
      navigate("forward", () => {
        setOpenEntryId(created.id);
        setView("notes");
        closeDrawer();
      });
      refresh();
    } catch {
      notify("Não foi possível criar o capítulo.", "error");
    }
  };

  // Ctrl+Enter no capitulo abre o proximo logo depois dele. A posicao e
  // recalculada pela mesma ordem que o arrastar usa, entao a lista continua
  // sendo uma so.
  const createBookChapterAfter = async (currentId: string) => {
    if (!activeNotebook) return;
    try {
      const created = await api.createEntry("Sem título", null, activeNotebook.id, "chapter");
      const list = orderedChapters([...bookChapters, created]).filter(
        (chapter) => chapter.id !== created.id,
      );
      const at = list.findIndex((chapter) => chapter.id === currentId);
      list.splice(at >= 0 ? at + 1 : list.length, 0, created);
      const payload = list.map((chapter, index) => ({
        entry_id: chapter.id,
        chapter_kind: (chapter.chapter_kind || "chapter") as ChapterKind,
        chapter_status: chapter.chapter_status || "draft",
        position: (index + 1) * 1024,
      }));
      await api.reorderChapters(activeNotebook.id, payload);
      setBookChapters(
        list.map((chapter, index) => ({ ...chapter, chapter_position: (index + 1) * 1024 })),
      );
      setOpenEntryId(created.id);
      refresh();
    } catch {
      notify("Não foi possível criar o capítulo.", "error");
    }
  };

  const reorderBookChapters = async (sourceId: string, targetId: string) => {
    if (!activeNotebook || sourceId === targetId) return;
    const list = orderedChapters(bookChapters);
    const from = list.findIndex((chapter) => chapter.id === sourceId);
    const to = list.findIndex((chapter) => chapter.id === targetId);
    if (from < 0 || to < 0) return;
    const moved = list.splice(from, 1)[0];
    list.splice(to, 0, moved);
    const payload = list.map((chapter, index) => ({
      entry_id: chapter.id,
      chapter_kind: (chapter.chapter_kind || "chapter") as ChapterKind,
      chapter_status: chapter.chapter_status || "draft",
      position: (index + 1) * 1024,
    }));
    try {
      await api.reorderChapters(activeNotebook.id, payload);
      setBookChapters(
        list.map((chapter, index) => ({ ...chapter, chapter_position: (index + 1) * 1024 })),
      );
      refresh();
    } catch {
      notify("Não foi possível reordenar.", "error");
      refresh();
    }
  };

  const finishNotionImport = (result: NotionImportResult) => {
    // Caderno vazio e removido ao fim: nao seleciona um id que ja nao existe.
    if (!result.notebookRemoved) {
      setActiveNotebookId(result.notebookId);
      writeActiveNotebook(result.notebookId);
    }
    refresh();
  };

  const openNotionEntry = (id: string) => {
    setImportOpen(false);
    openNote(id);
    refresh();
  };

  /**
   * EPUB entra como livro de leitura: o parser local extrai o texto e o livro
   * nasce com um capitulo por item do spine. Nada do arquivo vira HTML na tela.
   */
  const handleEpubFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || epubBusy) return;
    setEpubBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const parsed = parseEpub(bytes, epubTitleFromFilename(file.name));
      const result = await importEpubAsBook(parsed);
      refresh();
      selectNotebook(result.notebookId);
      notify(
        result.chapters === 1
          ? "EPUB importado: 1 capítulo"
          : `EPUB importado: ${result.chapters} capítulos`,
        "success",
      );
    } catch (err) {
      const message =
        err instanceof EpubError
          ? err.code === "too_large"
            ? "EPUB grande demais para importar."
            : err.code === "empty"
              ? "O EPUB não tem texto legível."
              : "O arquivo não é um EPUB válido."
          : "Não foi possível importar o EPUB.";
      notify(message, "error");
    } finally {
      setEpubBusy(false);
    }
  };

  const saveNotebook = async (input: { name: string; color: string }) => {
    if (!notebookDialog) return;
    try {
      if (notebookDialog.mode === "create") {
        const created = await api.createNotebook(input);
        selectNotebook(created.id);
      } else if (notebookDialog.notebook) {
        await api.updateNotebook(notebookDialog.notebook.id, input);
      }
      setNotebookDialog(null);
      refresh();
    } catch {
      notify("Não foi possível salvar o caderno.", "error");
    }
  };

  const deleteNotebook = (notebook: Notebook) => {
    if (notebook.is_default) return;
    // Um livro nao some com um clique: o dialogo pede o titulo e mostra que os
    // capitulos vao para a Lixeira.
    if (notebook.kind === "book") {
      setBookDialog({ notebook });
      return;
    }
    setDeleteTarget(notebook);
  };

  const confirmDeleteNotebook = async () => {
    const notebook = deleteTarget;
    if (!notebook) return;
    setDeletingNotebook(true);
    try {
      await api.deleteNotebook(notebook.id);
      if (activeNotebookId === notebook.id) {
        selectNotebook(DEFAULT_NOTEBOOK_ID);
      }
      setDeleteTarget(null);
      refresh();
      notify(
        isLocalMode()
          ? `“${notebook.name}” foi para a lixeira. Restaure em até 7 dias.`
          : `“${notebook.name}” foi excluído.`,
        "success",
      );
    } catch {
      notify("Não foi possível excluir o caderno.", "error");
    } finally {
      setDeletingNotebook(false);
    }
  };

  const saveBookCover = async (notebook: Notebook, image: Blob) => {
    try {
      await api.uploadCover(notebook.id, image);
      refresh();
    } catch {
      notify("Não foi possível salvar a capa.", "error");
      throw new Error("cap");
    }
  };

  const removeBookCover = async (notebook: Notebook) => {
    try {
      await api.deleteCover(notebook.id);
      refresh();
    } catch {
      notify("Não foi possível remover a capa.", "error");
      throw new Error("cap");
    }
  };

  const saveBook = async (form: BookForm) => {
    try {
      if (bookDialog?.notebook) {
        await api.updateNotebook(bookDialog.notebook.id, form);
      } else {
        const created = await api.createNotebook({ ...form, kind: "book" });
        selectNotebook(created.id);
      }
      setBookDialog(null);
      refresh();
    } catch {
      notify("Não foi possível salvar o livro.", "error");
    }
  };

  const activateBook = async (notebook: Notebook, form: BookForm) => {
    try {
      await api.updateNotebook(notebook.id, { ...form, kind: "book" });
      setBookDialog(null);
      selectNotebook(notebook.id);
      refresh();
    } catch {
      notify("Não foi possível ativar o modo escritor.", "error");
    }
  };

  const moveNotesAndActivate = async (notebook: Notebook, form: BookForm) => {
    try {
      const defaultID =
        notebooks.find((item) => item.is_default)?.id ?? DEFAULT_NOTEBOOK_ID;
      const result = await api.listAllEntries({ notebook_id: notebook.id, limit: 1000 });
      for (const entry of result.entries ?? []) {
        await api.patchEntry(entry.id, { notebook_id: defaultID });
      }
      await api.updateNotebook(notebook.id, { ...form, kind: "book" });
      setBookDialog(null);
      selectNotebook(notebook.id);
      refresh();
    } catch {
      notify("Não foi possível mover as notas.", "error");
    }
  };

  const deactivateBook = async (notebook: Notebook) => {
    const chapters = notebook.chapter_count ?? 0;
    if (chapters > 0) {
      const ok = await confirmAction({
        title: "Converter em caderno",
        message: `“${notebook.name}” vira um caderno comum.`,
        detail:
          chapters === 1
            ? "O capítulo continua como nota; só a estrutura do livro é descartada."
            : `Os ${chapters} capítulos continuam como notas; só a estrutura do livro é descartada.`,
        confirmLabel: "Converter",
      });
      if (!ok) return;
    }
    try {
      await api.updateNotebook(notebook.id, {
        kind: "notes",
        ...(chapters > 0 ? { confirm_convert: true } : {}),
      });
      setBookDialog(null);
      refresh();
    } catch {
      notify("Não foi possível desativar o livro.", "error");
    }
  };

  const deleteBook = async (notebook: Notebook, confirmName: string) => {
    try {
      await api.deleteNotebook(notebook.id, { trash: true, confirm: confirmName });
      if (activeNotebookId === notebook.id) {
        selectNotebook(DEFAULT_NOTEBOOK_ID);
      }
      setBookDialog(null);
      refresh();
    } catch {
      notify("Não foi possível excluir o livro.", "error");
    }
  };

  const openFromOtherView = (id: string) => {
    openNote(id);
  };

  const openView = (id: ViewId) => {
    // Entrar pelo menu abre a tela no estado padrao; um foco vindo de uma nota
    // so vale para a abertura imediata do mapa.
    recordNav();
    navigate("forward", () => {
      setEntityFocus(null);
      setReturnView(view === id ? null : view);
      if (id === "settings") setSettingsTab("analise");
      setView(id);
      closeDrawer();
    });
  };

  /** Configuracoes ja na secao da lixeira (a antiga entrada "Lixeira"). */
  const openTrash = () => {
    recordNav();
    navigate("forward", () => {
      setEntityFocus(null);
      setReturnView(view === "settings" ? returnView : view);
      setSettingsTab("dados");
      setView("settings");
      closeDrawer();
    });
  };
  const goBack = () => {
    if (popNav()) return;
    navigate("back", () => {
      const target = returnView ?? "notes";
      setReturnView(null);
      setView(target);
    });
  };

  // Voltar no telefone: mesmo caminho do botao do Android.
  const onMobileBack = () => {
    backRef.current();
  };

  // A barra de abas so vale com duas ou mais, e so na superficie de notas
  // comuns: com uma aba e so o editor, e livro/caderno de projetos abrem a nota
  // dentro da propria tela, sem aba.
  const showTabs = view === "notes" && !isBook && !isMcp && tabsState.tabs.length > 1;

  // Estado do cofre no rodape e no icone de nuvem. "reconectar" so aparece
  // depois que a renovacao silenciosa falha: durante o Worker o rotulo e
  // "conectando" e nada pisca pedindo acao.
  const vault = vaultStatus({
    configured: driveConfigured(),
    marked: driveMarked(),
    offline: readOfflineMode(),
    scopeDenied: driveScopeDenied,
    session: driveLive,
    renewing: renewingSession || authReturnPending,
    running: vaultWork.running,
    error: vaultWork.error,
  });
  const vaultNeedsYou = vault.needsYou;
  const syncLabel = vault.label;
  const syncState = vault.state;

  // --- casca do telefone -----------------------------------------------------
  // A home e a raiz das notas (sem nota, livro ou projeto aberto). Fora dela a
  // barra vira uma linha com voltar e titulo; as telas empurradas trazem o
  // proprio cabecalho.
  const notesRoot = view === "notes" && !openEntryId;
  const notesHome = notesRoot && !isBook && !isMcp;
  const noteNotebooks = notebooks.filter(
    (notebook) => notebook.kind !== "book" && notebook.kind !== "mcp",
  );
  const shelfBooks = notebooks.filter(
    (notebook) =>
      notebook.kind === "book" && (notebook.subtitle ?? "").trim().toLowerCase() !== "epub",
  );
  const epubBooks = notebooks.filter(
    (notebook) =>
      notebook.kind === "book" && (notebook.subtitle ?? "").trim().toLowerCase() === "epub",
  );
  const projectNotebooks = notebooks.filter((notebook) => notebook.kind === "mcp");
  const accountInitial = (account?.name?.trim() || account?.email?.trim() || "Você").slice(0, 1);
  const syncNow = () => {
    void runVaultSync()
      .then(() => recarregarNotas())
      .catch(() => notify("Não foi possível sincronizar.", "error"));
  };
  const openTagSheet = () => setMobileSheet("tags");
  const mobileFilterActive =
    mobileList.order !== "recent" || mobileList.archived || mobileList.tags > 0;

  // Escopo da pagina de workspace: tag, recentes ou o caderno aberto. Livro e
  // projetos continuam nas superficies proprias (BookView/ProjectsView).
  const workspaceScope: WorkspaceScope =
    view === "audios"
      ? { kind: "audios" }
      : tagPage
    ? { kind: "tag", tag: tagPage }
    : activeNotebook && activeNotebook.kind !== "book" && activeNotebook.kind !== "mcp"
      ? { kind: "notebook", notebook: activeNotebook }
      : { kind: "recents" };

  // A arvore nao conhece "__all__": Recentes e a ausencia de caderno.
  const treeNotebookId = tagPage
    ? ""
    : activeNotebookId === ALL_NOTEBOOKS
      ? ""
      : activeNotebookId;

  // O titulo da nota aberta vem da aba; a nota ainda carregando nao inventa
  // nome. O primeiro degrau do breadcrumb volta para o caderno de origem.
  const openTab = tabsState.tabs.find((tab) => tab.id === openEntryId) ?? null;
  const openTitle =
    openTab?.title?.trim() ||
    workspaceIndex.entries.find((entry) => entry.id === openEntryId)?.title?.trim() ||
    "Nota";
  // Caderno da nota aberta: a barra mostra onde a nota mora, nao o titulo.
  const openNotebookName = (() => {
    const entry = workspaceIndex.entries.find((item) => item.id === openEntryId);
    const id = entry?.notebook_id || activeNotebookId;
    return (
      notebooks.find((notebook) => notebook.id === id)?.name ??
      (id === ALL_NOTEBOOKS ? "Recentes" : "Notas ao acaso")
    );
  })();
  // A barra do celular nomeia a tela atual: a nota aberta (ou o capitulo), a
  // pagina de tag e, sem nada aberto, o caderno/Recentes. Antes, ler uma nota
  // continuava mostrando "Recentes" no topo.
  const mobileTitle =
    view === "audios"
      ? "Áudios"
      : view === "map"
      ? "Mapa"
      : view === "calendar"
        ? "Agenda"
        : view === "writing"
          ? "Números"
          : view === "settings"
            ? "Configurações"
            : view === "vault"
              ? "Google Drive"
              : view === "lab"
                ? "Laboratório"
                : openEntryId
                  ? openTitle
                  : tagPage
                    ? `#${tagPage}`
                    : activeNotebookId === ALL_NOTEBOOKS
                      ? "Recentes"
                      : (notebooks.find((notebook) => notebook.id === activeNotebookId)?.name ??
                        "Notas ao acaso");
  const crumb: { label: string; run?: () => void; bold?: boolean }[] = [];
  if (view === "notes") {
    if (tagPage) {
      crumb.push({ label: "Tags" });
      crumb.push({ label: `#${tagPage}`, bold: true });
    } else if (isBook && activeNotebook) {
      crumb.push({ label: "Livros" });
      crumb.push({
        label: activeNotebook.name,
        bold: !openEntryId,
        run: openEntryId ? () => selectNotebook(activeNotebook.id) : undefined,
      });
      if (openEntryId) crumb.push({ label: openTitle, bold: true });
    } else if (isMcp && activeNotebook) {
      crumb.push({ label: "Projetos" });
      crumb.push({
        label: activeNotebook.name,
        bold: !openEntryId,
        run: openEntryId ? () => selectNotebook(activeNotebook.id) : undefined,
      });
      if (openEntryId) crumb.push({ label: openTitle, bold: true });
    } else if (openEntryId) {
      crumb.push({
        label: activeNotebook && activeNotebookId !== ALL_NOTEBOOKS ? activeNotebook.name : "Recentes",
        run:
          activeNotebook && activeNotebookId !== ALL_NOTEBOOKS
            ? () => selectNotebook(activeNotebook.id)
            : openRecents,
      });
      crumb.push({ label: openTitle, bold: true });
    } else if (activeNotebook) {
      crumb.push({ label: "Cadernos" });
      crumb.push({ label: activeNotebook.name, bold: true });
    } else {
      crumb.push({ label: "Recentes", bold: true });
    }
  } else {
    const names: Record<string, string> = {
      map: "Mapa",
      writing: "Estatísticas",
      calendar: "Calendário",
      settings: "Configurações",
      vault: "Google Drive",
      lab: "Laboratório",
    };
    crumb.push({ label: names[view] ?? "", bold: true });
  }

  // O icone da pagina acompanha o que esta aberto: caderno, livro, projeto,
  // tag, nota ou uma das visoes. Ele mora no topo, antes da trilha.
  const pageIcon: IconName =
    view === "notes"
      ? tagPage
        ? "tag"
        : isBook
          ? "book"
          : isMcp
            ? "tree"
            : openEntryId || activeNotebook
              ? "doc"
              : "clock"
      : view === "map"
        ? "network"
        : view === "calendar"
          ? "calendar"
          : view === "writing"
            ? "chart"
            : view === "vault"
              ? "cloud"
              : view === "settings"
                ? "gear"
                : "grid";

  // Itens do menu Importar, no cartao ancorado (desktop) ou na folha (telefone).
  const importItems = (
    <>
      <button
        type="button"
        role="menuitem"
        className="menu-item"
        onClick={() => {
          setImportMenuOpen(false);
          setImportServerOpen(true);
        }}
      >
        De um servidor
      </button>
      <button
        type="button"
        role="menuitem"
        className="menu-item"
        onClick={() => {
          setImportMenuOpen(false);
          setImportOpen(true);
        }}
      >
        Do Notion
      </button>
      <button
        type="button"
        role="menuitem"
        className="menu-item"
        onClick={() => {
          setImportMenuOpen(false);
          epubInputRef.current?.click();
        }}
        disabled={epubBusy}
      >
        EPUB
      </button>
    </>
  );

  return (
    <div className={`app app--workspace${navOpen ? "" : " app--collapsed"}`}>
      {nativeApp && <BootSplash done={bootDone} />}
      {WorkerKeepAlive && (
        <Suspense fallback={null}>
          <WorkerKeepAlive />
        </Suspense>
      )}
      <PulseBoot />
      {compact &&
      (view === "notes" ||
        view === "audios" ||
        view === "map" ||
        view === "calendar" ||
        view === "writing") ? (
        <header className={notesHome ? "mobile-bar mobile-bar--home" : "mobile-bar"} aria-label="Barra do app">
          <div className="mbar-row">
            {openEntryId || isBook || isMcp ? (
              <button
                type="button"
                className="mbar-ib"
                onClick={() => onMobileBack()}
                aria-label="Voltar"
                title="Voltar"
              >
                <Icon name="back" size={18} />
              </button>
            ) : view !== "notes" ? (
              <>
                <button
                  type="button"
                  className="mbar-ib"
                  onClick={() => goBack()}
                  aria-label="Voltar"
                  title="Voltar"
                >
                  <Icon name="back" size={18} />
                </button>
                <span className="mbar-title">{mobileTitle}</span>
              </>
            ) : mobileSearchOpen ? null : (
              <button
                type="button"
                className="mbar-place"
                onClick={() => setMobileSheet("notebooks")}
                aria-label="Cadernos"
                aria-haspopup="dialog"
              >
                <Icon name={tagPage ? "tag" : activeNotebookId === ALL_NOTEBOOKS ? "clock" : "book"} size={16} />
                <span className="mbar-place-name">{mobileTitle}</span>
                <span className="mbar-count">{mobileList.count}</span>
                <Icon name="chevron" size={12} />
              </button>
            )}
            {mobileSearchOpen ? (
              <div className="mbar-search">
                <input
                  ref={mobileSearchRef}
                  type="search"
                  value={mobileQuery}
                  onChange={(event) => setMobileQuery(event.target.value)}
                  placeholder="Buscar"
                  aria-label="Buscar nas notas"
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="mbar-ib"
                  onClick={() => {
                    setMobileSearchOpen(false);
                    setMobileQuery("");
                  }}
                  aria-label="Fechar busca"
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            ) : openEntryId ? (
              <span className="mbar-title">{openNotebookName}</span>
            ) : isBook || isMcp ? (
              <span className="mbar-title">{mobileTitle}</span>
            ) : null}
            {!mobileSearchOpen && !openEntryId ? <span className="mbar-spacer" /> : null}
          </div>
          {notesHome ? (
            <div className="mbar-row mbar-row--acts">
              <button
                type="button"
                className={view === ("map" as ViewId) ? "mbar-ib mbar-ib--on" : "mbar-ib"}
                onClick={() => openView("map")}
                aria-label="Mapa"
                title="Mapa"
              >
                <Icon name="network" size={18} />
              </button>
              <button
                type="button"
                className={view === ("calendar" as ViewId) ? "mbar-ib mbar-ib--on" : "mbar-ib"}
                onClick={() => openView("calendar")}
                aria-label="Agenda"
                title="Agenda"
              >
                <Icon name="calendar" size={18} />
              </button>
              <button
                type="button"
                className={view === ("writing" as ViewId) ? "mbar-ib mbar-ib--on" : "mbar-ib"}
                onClick={() => openView("writing")}
                aria-label="Números"
                title="Números"
              >
                <Icon name="chart" size={18} />
              </button>
              <button
                type="button"
                className={mobileFilterActive ? "mbar-ib mbar-ib--on" : "mbar-ib"}
                onClick={() => setMobileSheet("filters")}
                aria-label="Filtros"
                title="Filtros"
                aria-haspopup="dialog"
              >
                <Icon name="sort" size={16} />
              </button>
              <button
                type="button"
                className={mobileList.tags > 0 ? "mbar-ib mbar-ib--on" : "mbar-ib"}
                onClick={openTagSheet}
                aria-label="Tags"
                title="Tags"
                aria-haspopup="dialog"
              >
                <Icon name="tag" size={16} />
              </button>
              <button
                type="button"
                className="mbar-ib"
                onClick={() => setMobileSearchOpen(true)}
                aria-label="Buscar"
                title="Buscar"
              >
                <Icon name="search" size={16} />
              </button>
              <NotificationsMenu
                refreshKey={refreshKey}
                onOpen={(id) => {
                  setMobileSheet(null);
                  openNote(id);
                }}
              />
              <span className="mbar-spacer" />
              <button
                type="button"
                className="mbar-avatar"
                onClick={() => setMobileSheet("you")}
                aria-label="Você"
                title={syncLabel || "Você"}
                aria-haspopup="dialog"
              >
                <span aria-hidden="true">{accountInitial}</span>
                <span
                  className="mbar-dot"
                  data-state={vaultNeedsYou ? "warn" : syncState}
                  aria-hidden="true"
                />
              </button>
            </div>
          ) : null}
        </header>
      ) : null}
      {compact && notesHome ? (
        <div className="capture-dock" role="group" aria-label="Nova captura">
          <button
            type="button"
            className="capture-dock-btn"
            onClick={() => setCaptureOpen(true)}
            aria-label="Nova nota de áudio"
            title="Gravar"
          >
            <Icon name="mic" size={22} />
          </button>
          <span className="capture-dock-div" aria-hidden="true" />
          <button
            type="button"
            className="capture-dock-btn"
            onClick={() => void createNote()}
            aria-label="Nova nota de texto"
            title="Escrever"
          >
            <Icon name="doc" size={22} />
          </button>
        </div>
      ) : null}
      {captureOpen ? (
        <RecordScreen
          onDone={(id) => {
            setCaptureOpen(false);
            openNote(id);
          }}
          onClose={() => setCaptureOpen(false)}
        />
      ) : null}
      {!compact && navOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          onClick={() => setNavOpen(false)}
          aria-label="Fechar menu"
        />
      )}
      <OfflineBanner />

      {!compact && navOpen && (
        <aside className="sidebar sidebar--workspace" aria-label="Navegação principal">
          <WorkspaceTree
            notebooks={notebooks}
            entries={workspaceIndex.entries}
            tags={workspaceIndex.tags}
            activeNotebookId={treeNotebookId}
            activeTag={tagPage}
            activeNoteId={openEntryId}
            view={
              view === "lab" ? "notes" : view === "settings" && settingsTab === "dados" ? "trash" : view
            }
            refreshKey={refreshKey}
            syncLabel={syncLabel}
            syncState={syncState}
            account={account}
            onToggleCollapsed={() => setNavOpen((open) => !open)}
            focusSearchKey={focusSearchKey}
            notifications={<NotificationsMenu refreshKey={refreshKey} onOpen={(id) => openNote(id)} />}
            onOpenRecents={openRecents}
            onOpenNotebook={selectNotebook}
            onOpenTag={openTag}
            onOpenNote={openNote}
            onOpenChapter={openBookChapter}
            onOpenView={(next) => {
              if (next === "notes") openRecents();
              else if (next !== "trash") openView(next);
            }}
            onOpenSettings={() => openView("settings")}
            onOpenTrash={openTrash}
            onOpenVault={() => openView("vault")}
            onNewNote={() => void createNote()}
            onNewNotebook={() => {
              closeDrawer();
              setNotebookDialog({ mode: "create" });
            }}
            onNewBook={() => {
              closeDrawer();
              setBookDialog({});
            }}
            onImportEpub={() => epubInputRef.current?.click()}
            onRenameNotebook={(notebook) => {
              closeDrawer();
              setNotebookDialog({ mode: "rename", notebook });
            }}
            onDeleteNotebook={(notebook) => {
              closeDrawer();
              deleteNotebook(notebook);
            }}
          />
        </aside>
      )}

      <main className="workspace" aria-label="Conteúdo">
        {!compact && (
          <header className="app-bar" aria-label="Ações globais">
            {!navOpen ? (
              <button
                type="button"
                className="app-bar-open"
                onClick={() => setNavOpen(true)}
                aria-label="Abrir menu"
                title="Abrir menu"
              >
                <Icon name="panel" size={16} />
              </button>
            ) : null}
            <span className="app-bar-page-icon" aria-hidden="true">
              <Icon name={pageIcon} size={14} />
            </span>
            <nav className="ws-crumb" aria-label="Trilha">
              {crumb.map((item, index) => (
                <span key={`${item.label}-${index}`} className="ws-crumb-item">
                  {index > 0 ? <span className="ws-crumb-sep">/</span> : null}
                  {item.run && !item.bold ? (
                    <button type="button" className="ws-crumb-link" onClick={item.run}>
                      {item.label}
                    </button>
                  ) : (
                    <b className="ws-crumb-here">{item.label}</b>
                  )}
                </span>
              ))}
            </nav>
            <div className="app-bar-actions">
              {!isMcp && (
                <div className="app-bar-menu-wrap" ref={importMenuRef}>
                  <button
                    type="button"
                    className={
                      importMenuOpen
                        ? "app-bar-action app-bar-action--labeled app-bar-action--active"
                        : "app-bar-action app-bar-action--labeled"
                    }
                    onClick={() => setImportMenuOpen((open) => !open)}
                    aria-label="Importar"
                    aria-haspopup="menu"
                    aria-expanded={importMenuOpen}
                    title="Importar"
                  >
                    <Icon name="server" size={16} />
                    <span className="app-bar-action-label">Importar</span>
                  </button>
                  {narrow ? (
                    <Sheet
                      open={importMenuOpen}
                      label="Importar"
                      onClose={() => setImportMenuOpen(false)}
                    >
                      <div className="app-bar-popover" role="menu" aria-label="Importar">
                        {importItems}
                      </div>
                    </Sheet>
                  ) : importMenuOpen ? (
                    <div className="app-bar-popover" role="menu" aria-label="Importar">
                      {importItems}
                    </div>
                  ) : null}
                </div>
              )}
              <button
                type="button"
                className="app-bar-action"
                onClick={() => {
                  setNavOpen(true);
                  setFocusSearchKey((key) => key + 1);
                }}
                aria-label="Buscar"
                title="Buscar (⌘K)"
              >
                <Icon name="search" size={16} />
              </button>
              <button
                type="button"
                className="app-bar-action"
                onClick={() => setHelpOpen(true)}
                aria-label="Atalhos"
                title="Atalhos"
              >
                ?
              </button>
            </div>
          </header>
        )}
        {/* A importacao continua depois do dialogo fechar e nao pertence a
            nenhuma tela: fica acima do conteudo para sobreviver a troca de
            Mapa, Calendario ou Configuracoes. */}
        {/* O painel que anima na troca de tela: so o corpo desliza; barra do
            app, gaveta e dock ficam parados (docs/design/system.md). */}
        <div className="workspace-stack" data-nav-pane>
          <ImportJobStrip />
          <ErrorBoundary resetKey={`${view}:${openEntryId ?? ""}`}>
          {view === "notes" && isBook && activeNotebook ? (
            <BookView
              book={activeNotebook}
              chapters={bookChapters}
              loading={bookChaptersLoading}
              activeChapterId={openEntryId}
              onOpenChapter={(id) => openBookChapter(activeNotebook.id, id)}
              onCloseChapter={() => {
                if (!popNav()) navigate("back", () => setOpenEntryId(null));
              }}
              onCloseBook={() => selectNotebook(ALL_NOTEBOOKS)}
              onCreateChapter={(kind) => void createBookChapter(kind)}
              onCreateChapterAfter={(id) => void createBookChapterAfter(id)}
              onReorderChapter={(source, target) => void reorderBookChapters(source, target)}
              onChanged={refresh}
              onOpenSettings={() => setBookDialog({ notebook: activeNotebook })}
              panelSignal={chapterPanelKey}
            />
          ) : view === "notes" || view === "audios" ? (
            <div className="notes-shell">
              <div
                className={
                  showTabs
                    ? "editor-pane editor-pane--tabs"
                    : isMcp
                      ? "editor-pane editor-pane--pjx"
                      : "editor-pane"
                }
              >
                {showTabs && (
                  <NoteTabs
                    tabs={tabsState.tabs}
                    activeId={openEntryId}
                    onSelect={selectNoteTab}
                    onClose={closeNoteTab}
                  />
                )}
                {openEntryId && isMcp ? (
                  // Caderno de projetos: a nota abre por cima da superficie; a
                  // faixa devolve para a leitura do no, como o menu faz com o livro.
                  <div className="pjx-backbar">
                    <button
                      type="button"
                      className="pjx-back dy-label"
                      onClick={() => {
                        if (!popNav()) navigate("back", () => setOpenEntryId(null));
                      }}
                      aria-label="Voltar para projetos"
                      title="Projetos"
                    >
                      <span className="pjx-ico pjx-ico--sm" aria-hidden="true">
                        <svg
                          viewBox="0 0 16 16"
                          fill="none"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M10 3 5 8l5 5" />
                        </svg>
                      </span>
                      Projetos
                    </button>
                  </div>
                ) : null}
                {openEntryId ? (
                  <NoteEditor
                    key={openEntryId}
                    entryId={openEntryId}
                    refreshKey={noteRefreshKey}
                    failureReason={failures[openEntryId]}
                    progress={entryProgress[openEntryId]}
                    liveSegments={
                      liveTranscript?.entryId === openEntryId
                        ? liveTranscript.segments
                        : undefined
                    }
                    onChanged={refresh}
                    onDeleted={() => {
                      // A nota que foi apagada leva a aba dela; a vizinha assume
                      // se era a ativa, e navegar no meio do caminho nao troca
                      // a nota que ja esta aberta.
                      closeNoteTab(openEntryId);
                      refresh();
                    }}
                    onOpenEntity={(kind, name, edit) => {
                      recordNav();
                      navigate("forward", () => {
                        setEntityFocus({ kind, name, edit });
                        setReturnView(view);
                        setView("map");
                      });
                    }}
                    onOpenEntry={(id) => openNote(id)}
                    onOpenMap={() => openView("map")}
                    notebooks={notebooks}
                    asideSignal={notePanelKey}
                  />
                ) : isMcp ? (
                  // Caderno de projetos MCP: a lista da sidebar sao os projetos;
                  // abrir um escopa esta area. Clicar numa linha abre a nota
                  // daquele projeto no mesmo editor, como a lista de notas faz.
                  <div className="page page--projects">
                    <ProjectsView
                      index={projectsData.index}
                      loading={projectsData.loading}
                      error={projectsData.error}
                      node={pjNode}
                      onSelectNode={setPjNode}
                      onOpenEntry={(id) => {
                        recordNav();
                        navigate("forward", () => {
                          setView("notes");
                          setOpenEntryId(id);
                          closeDrawer();
                        });
                      }}
                    />
                  </div>
                ) : (
                  <WorkspacePage
                    scope={workspaceScope}
                    entries={workspaceIndex.entries}
                    tags={workspaceIndex.tags}
                    notebooks={notebooks}
                    loading={workspaceIndex.loading}
                    compact={compact}
                    query={mobileQuery}
                    onQueryChange={setMobileQuery}
                    mobileSheet={
                      mobileSheet === "filters" || mobileSheet === "tags" ? mobileSheet : null
                    }
                    onMobileSheetClose={() => setMobileSheet(null)}
                    onMobileState={setMobileList}
                    onOpenTrash={openTrash}
                    failures={failures}
                    progress={entryProgress}
                    onOpenNote={openNote}
                    onOpenNoteInNewTab={(id, title) => openNoteInNewTab(id, title)}
                    onMutated={(removed) => closeTabsFor(removed)}
                    onNewNote={() => void createNote()}
                    onChanged={refresh}
                    onOpenTag={openTag}
                    onOpenTagManager={() => setTagsOpen(true)}
                    onRenameNotebook={async (notebook, name) => {
                      try {
                        await api.updateNotebook(notebook.id, { name });
                        refresh();
                      } catch {
                        notify("Não foi possível renomear o caderno.", "error");
                        throw new Error("rename");
                      }
                    }}
                    onConvertToBook={(notebook) => setBookDialog({ notebook })}
                    onDeleteNotebook={deleteNotebook}
                  />
                )}
              </div>
            </div>
          ) : view === "vault" ? (
            <VaultView
              onBack={goBack}
              onScopeDenied={() => setDriveScopeDeniedPersisted(true)}
              onConnected={() => {
                setDriveScopeDeniedPersisted(false);
                // O login pela tela do Drive tambem restaura notas: a lista
                // atras precisa reler em vez de ficar no estado vazio.
                recarregarNotas();
              }}
            />
          ) : view === "map" ? (
            <div className="page page--map">
              <MapView
                refreshKey={refreshKey}
                onOpen={openFromOtherView}
                focus={entityFocus}
                onFocusApplied={() => setEntityFocus(null)}
              />
            </div>
          ) : view === "writing" ? (
            <div className="page page--writing">
              <WritingView refreshKey={refreshKey} />
            </div>
          ) : view === "calendar" ? (
            <div className="page page--calendar">
              <CalendarView
                refreshKey={refreshKey}
                notebookId={activeNotebookId}
                notebooks={notebooks}
                onOpenNote={openFromOtherView}
                onCreateNote={createCalendarNote}
              />
            </div>
          ) : view === "lab" && LabView ? (
            <div className="page page--lab">
              <Suspense fallback={null}>
                <LabView onBack={goBack} />
              </Suspense>
            </div>
          ) : (
            <div className="page">
              <SettingsView
                refreshKey={refreshKey}
                initialTab={settingsTab}
                onBack={goBack}
                onDataChanged={refresh}
                onOpenLab={LAB_ENABLED ? () => openView("lab") : undefined}
                onOpenProject={(notebookId, entryId) => {
                  setActiveNotebookId(notebookId);
                  writeActiveNotebook(notebookId);
                  // Qualquer nota aberta por fora da lista chega em visao unica:
                  // abas nascem so pelo menu da lista.
                  openNote(entryId);
                }}
              />
            </div>
          )}
          </ErrorBoundary>
        </div>
      </main>

      {/* Folhas da casca do telefone. A barra abre cadernos, filtros, tags,
          atividade e o bloco "Você"; a aba Mais leva as colecoes. Nenhuma
          acao da gaveta fica so la: cada item tem destino aqui. */}
      <Sheet
        open={mobileSheet === "notebooks"}
        label="Cadernos"
        onClose={() => setMobileSheet(null)}
      >
        <div className="m-sheet">
          <div className="m-sheet-head">
            <span className="m-sheet-title">Cadernos</span>
            <span className="m-sheet-sub">{workspaceIndex.entries.length}</span>
          </div>
          <button
            type="button"
            className={view === "audios" ? "m-row m-row--on" : "m-row"}
            onClick={() => {
              setMobileSheet(null);
              openView("audios");
            }}
          >
            <Icon name="mic" size={16} />
            <span className="m-row-label">Áudios</span>
            <span className="m-row-value">{workspaceIndex.entries.filter((e) => (e.duration_seconds ?? 0) > 0).length}</span>
            {view === "audios" ? <Icon name="check" size={16} /> : null}
          </button>
          <button
            type="button"
            className={activeNotebookId === ALL_NOTEBOOKS && !tagPage ? "m-row m-row--on" : "m-row"}
            onClick={() => {
              setMobileSheet(null);
              openRecents();
            }}
          >
            <Icon name="clock" size={16} />
            <span className="m-row-label">Recentes</span>
            <span className="m-row-value">{workspaceIndex.entries.length}</span>
            {activeNotebookId === ALL_NOTEBOOKS && !tagPage ? (
              <Icon name="check" size={16} />
            ) : null}
          </button>
          {noteNotebooks.map((notebook) => {
            const active = !tagPage && notebook.id === activeNotebookId;
            return (
              <div className="m-row-wrap" key={notebook.id}>
                <button
                  type="button"
                  className={active ? "m-row m-row--on" : "m-row"}
                  onClick={() => {
                    setMobileSheet(null);
                    selectNotebook(notebook.id);
                  }}
                >
                  <Icon name="book" size={16} />
                  <span className="m-row-label">{notebook.name}</span>
                  <span className="m-row-value">{notebook.entry_count ?? ""}</span>
                  {active ? <Icon name="check" size={16} /> : null}
                </button>
                <button
                  type="button"
                  className="m-row-more"
                  aria-label={`Ações de ${notebook.name}`}
                  title="Ações"
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    setMobileNotebookMenu({
                      x: rect.right,
                      y: rect.bottom,
                      notebook,
                    });
                  }}
                >
                  <Icon name="more" size={14} />
                </button>
              </div>
            );
          })}
          <div className="m-sheet-sep" />
          <button
            type="button"
            className="m-row"
            onClick={() => {
              setMobileSheet(null);
              setNotebookDialog({ mode: "create" });
            }}
          >
            <Icon name="plus" size={16} />
            <span className="m-row-label">Novo caderno</span>
            <Icon name="chevron" size={14} />
          </button>
        </div>
      </Sheet>

      <Sheet
        open={mobileSheet === "more"}
        label="Mais"
        onClose={() => setMobileSheet(null)}
      >
        <div className="m-sheet">
          <div className="m-sheet-head">
            <span className="m-sheet-title">Mais</span>
          </div>
          <button
            type="button"
            className="m-row"
            onClick={() => setMobileSheet("notebooks")}
          >
            <Icon name="tree" size={16} />
            <span className="m-row-label">Cadernos</span>
            <span className="m-row-value">{noteNotebooks.length}</span>
            <Icon name="chevron" size={14} />
          </button>
          <button
            type="button"
            className="m-row"
            onClick={() => setMobileSheet("tagsAll")}
          >
            <Icon name="tag" size={16} />
            <span className="m-row-label">Tags</span>
            <span className="m-row-value">{workspaceIndex.tags.length}</span>
            <Icon name="chevron" size={14} />
          </button>
          <div className="m-sheet-sep" />
          <div className="m-sheet-label">Livros</div>
          {shelfBooks.length === 0 ? (
            <p className="m-sheet-empty">Nenhum livro</p>
          ) : (
            shelfBooks.map((book) => (
              <button
                type="button"
                key={book.id}
                className="m-row"
                onClick={() => {
                  setMobileSheet(null);
                  selectNotebook(book.id);
                }}
              >
                <Icon name="book" size={16} />
                <span className="m-row-label">{book.name}</span>
                <span className="m-row-value">{book.chapter_count ?? ""}</span>
              </button>
            ))
          )}
          <button
            type="button"
            className="m-row"
            onClick={() => {
              setMobileSheet(null);
              setBookDialog({});
            }}
          >
            <Icon name="plus" size={16} />
            <span className="m-row-label">Novo livro</span>
            <Icon name="chevron" size={14} />
          </button>
          <div className="m-sheet-label">Epubs</div>
          {epubBooks.length === 0 ? (
            <p className="m-sheet-empty">Nenhum epub</p>
          ) : (
            epubBooks.map((book) => (
              <button
                type="button"
                key={book.id}
                className="m-row"
                onClick={() => {
                  setMobileSheet(null);
                  selectNotebook(book.id);
                }}
              >
                <Icon name="grid" size={16} />
                <span className="m-row-label">{book.name}</span>
                <span className="m-row-value">{book.chapter_count ?? ""}</span>
              </button>
            ))
          )}
          <button
            type="button"
            className="m-row"
            onClick={() => {
              setMobileSheet(null);
              epubInputRef.current?.click();
            }}
          >
            <Icon name="plus" size={16} />
            <span className="m-row-label">Importar EPUB</span>
            <Icon name="chevron" size={14} />
          </button>
          {projectNotebooks.length > 0 ? (
            <>
              <div className="m-sheet-label">Projetos</div>
              {projectNotebooks.map((project) => (
                <button
                  type="button"
                  key={project.id}
                  className="m-row"
                  onClick={() => {
                    setMobileSheet(null);
                    selectNotebook(project.id);
                  }}
                >
                  <Icon name="network" size={16} />
                  <span className="m-row-label">{project.name}</span>
                  <Icon name="chevron" size={14} />
                </button>
              ))}
            </>
          ) : null}
          <div className="m-sheet-sep" />
          <button
            type="button"
            className="m-row"
            onClick={() => {
              setMobileSheet(null);
              openTrash();
            }}
          >
            <Icon name="trash" size={16} />
            <span className="m-row-label">Lixeira</span>
            <Icon name="chevron" size={14} />
          </button>
          <button
            type="button"
            className="m-row"
            onClick={() => {
              setMobileSheet(null);
              openView("settings");
            }}
          >
            <Icon name="gear" size={16} />
            <span className="m-row-label">Configurações</span>
            <Icon name="chevron" size={14} />
          </button>
        </div>
      </Sheet>

      <Sheet
        open={mobileSheet === "tagsAll"}
        label="Tags"
        onClose={() => setMobileSheet(null)}
      >
        <div className="m-sheet">
          <div className="m-sheet-head">
            <span className="m-sheet-title">Tags</span>
          </div>
          {workspaceIndex.tags.length === 0 ? (
            <p className="m-sheet-empty">Nenhuma tag</p>
          ) : (
            workspaceIndex.tags.map((tag) => (
              <button
                type="button"
                key={tag.id || tag.name}
                className={tagPage === tag.name ? "m-row m-row--on" : "m-row"}
                onClick={() => {
                  setMobileSheet(null);
                  openTag(tag.name);
                }}
              >
                <Icon name="tag" size={16} />
                <span className="m-row-label">{tag.name}</span>
                <span className="m-row-value">{tag.entry_count}</span>
              </button>
            ))
          )}
        </div>
      </Sheet>

      <Sheet
        open={mobileSheet === "you"}
        label="Você"
        onClose={() => setMobileSheet(null)}
      >
        <div className="m-sheet">
          <div className="m-sheet-head">
            <span className="m-sheet-title">Você</span>
            <span className="m-sheet-sub">{account?.name || account?.email || "local"}</span>
          </div>
          <button
            type="button"
            className="m-row"
            onClick={() => setMobileSheet("more")}
          >
            <Icon name="tree" size={16} />
            <span className="m-row-label">Biblioteca</span>
            <span className="m-row-value">{noteNotebooks.length}</span>
            <Icon name="chevron" size={14} />
          </button>
          <button
            type="button"
            className="m-row"
            onClick={() => {
              setMobileSheet(null);
              openView("vault");
            }}
          >
            <Icon name="cloud" size={16} />
            <span className="m-row-label">Cofre</span>
            <span className="m-row-value">{syncLabel}</span>
            <Icon name="chevron" size={14} />
          </button>
          <div className="m-row">
            <Icon name="sync" size={16} />
            <span className="m-row-label">Envio</span>
            <span className="m-row-value">
              {syncState === "ok"
                ? "em dia"
                : syncState === "busy"
                  ? "sincronizando"
                  : syncState === "warn"
                    ? "falhou"
                    : "local"}
            </span>
            <button
              type="button"
              className="m-row-more"
              onClick={syncNow}
              aria-label="Sincronizar"
              title="Sincronizar"
            >
              <Icon name="sync" size={16} />
            </button>
          </div>
          <div className="m-row">
            <Icon name="theme" size={16} />
            <span className="m-row-label">Tema</span>
            <span className="m-seg" role="group" aria-label="Tema">
              {(
                [
                  ["light", "Claro"],
                  ["dark", "Escuro"],
                  ["amoled", "Preto"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={themeChoice === value}
                  onClick={() => setThemeChoice(value)}
                >
                  {label}
                </button>
              ))}
            </span>
          </div>
          <div className="m-row">
            <Icon name="theme" size={16} />
            <span className="m-row-label">Fundo fosco</span>
            <span className="m-seg" role="group" aria-label="Fundo fosco">
              <button type="button" aria-pressed={acrylic} onClick={() => setAcrylic(true)}>
                Sim
              </button>
              <button type="button" aria-pressed={!acrylic} onClick={() => setAcrylic(false)}>
                Não
              </button>
            </span>
          </div>
          <div className="m-sheet-label">Dados</div>
          <button
            type="button"
            className="m-row"
            onClick={() => {
              setMobileSheet(null);
              recordNav();
              navigate("forward", () => {
                setEntityFocus(null);
                setReturnView(view === "settings" ? returnView : view);
                setSettingsTab("cofre");
                setView("settings");
              });
            }}
          >
            <Icon name="cloud" size={16} />
            <span className="m-row-label">Backup</span>
            <Icon name="chevron" size={14} />
          </button>
          <button
            type="button"
            className="m-row"
            onClick={() => setMobileSheet("import")}
          >
            <Icon name="server" size={16} />
            <span className="m-row-label">Importar</span>
            <Icon name="chevron" size={14} />
          </button>
          <button
            type="button"
            className="m-row"
            onClick={() => {
              setMobileSheet(null);
              openView("settings");
            }}
          >
            <Icon name="gear" size={16} />
            <span className="m-row-label">Configurações</span>
            <Icon name="chevron" size={14} />
          </button>
        </div>
      </Sheet>

      <Sheet
        open={mobileSheet === "import"}
        label="Importar"
        onClose={() => setMobileSheet(null)}
      >
        <div className="m-sheet" onClickCapture={() => setMobileSheet(null)}>
          <div className="m-sheet-head">
            <span className="m-sheet-title">Importar</span>
          </div>
          <div className="app-bar-popover" role="menu" aria-label="Importar">
            {importItems}
          </div>
        </div>
      </Sheet>

      {mobileNotebookMenu ? (
        <ContextMenu
          x={mobileNotebookMenu.x}
          y={mobileNotebookMenu.y}
          label={`Ações de ${mobileNotebookMenu.notebook.name}`}
          onClose={() => setMobileNotebookMenu(null)}
          items={[
            {
              key: "rename",
              label: "Renomear",
              onSelect: () => setNotebookDialog({ mode: "rename", notebook: mobileNotebookMenu.notebook }),
            },
            ...(mobileNotebookMenu.notebook.is_default
              ? []
              : [
                  {
                    key: "delete",
                    label: "Apagar caderno",
                    danger: true,
                    onSelect: () => deleteNotebook(mobileNotebookMenu.notebook),
                  },
                ]),
          ]}
        />
      ) : null}

      <NotebookDialog
        open={notebookDialog !== null}
        title={notebookDialog?.mode === "create" ? "Novo caderno" : "Renomear caderno"}
        initialName={notebookDialog?.notebook?.name ?? ""}
        initialColor={notebookDialog?.notebook?.color ?? ""}
        onClose={() => setNotebookDialog(null)}
        onSave={(input) => void saveNotebook(input)}
      />

      {deleteTarget ? (
        <DeleteNotebookDialog
          notebook={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => void confirmDeleteNotebook()}
          busy={deletingNotebook}
          recoverable={isLocalMode()}
        />
      ) : null}

      <BookDialog
        open={bookDialog !== null}
        notebook={bookDialog?.notebook}
        defaultAuthor={ownerName}
        chapterCount={bookDialog?.notebook?.chapter_count ?? 0}
        onClose={() => setBookDialog(null)}
        onSave={(form) => void saveBook(form)}
        onActivate={(form) => bookDialog?.notebook && void activateBook(bookDialog.notebook, form)}
        onMoveNotes={(form) =>
          bookDialog?.notebook && void moveNotesAndActivate(bookDialog.notebook, form)
        }
        onDeactivate={() => bookDialog?.notebook && void deactivateBook(bookDialog.notebook)}
        onDelete={(confirm) => bookDialog?.notebook && void deleteBook(bookDialog.notebook, confirm)}
        onCoverSave={
          bookDialog?.notebook ? (image) => saveBookCover(bookDialog.notebook!, image) : undefined
        }
        onCoverRemove={
          bookDialog?.notebook ? () => removeBookCover(bookDialog.notebook!) : undefined
        }
      />

      <TagManager
        open={tagsOpen}
        onClose={() => setTagsOpen(false)}
        onChanged={refresh}
      />

      <input
        ref={epubInputRef}
        type="file"
        accept=".epub,application/epub+zip"
        style={{ display: "none" }}
        onChange={(event) => void handleEpubFile(event)}
        aria-hidden="true"
        tabIndex={-1}
      />

      {importServerOpen && (
        <ImportServerDialog onClose={() => setImportServerOpen(false)} />
      )}

      {importOpen && (
        <NotionImportDialog
          open
          notebooks={notebooks}
          currentNotebookId={targetNotebookId()}
          onClose={() => setImportOpen(false)}
          onFinished={finishNotionImport}
          onOpenEntry={openNotionEntry}
        />
      )}

      {helpMounted ? (
        <div
          className={helpClosing ? "modal-backdrop modal-backdrop--closing" : "modal-backdrop"}
          role="presentation"
          onMouseDown={() => setHelpOpen(false)}
        >
          <div
            className={helpClosing ? "modal-card modal-card--closing" : "modal-card"}
            role="dialog"
            aria-modal="true"
            aria-label="Atalhos"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 className="modal-title">Atalhos</h2>
            <ul className="ws-help-list">
              <li>
                <kbd>⌘K</kbd> buscar
              </li>
              <li>
                <kbd>Esc</kbd> fechar
              </li>
              <li>
                <kbd>⋯</kbd> ações da nota
              </li>
              <li>
                <kbd>Propriedades</kbd> ficha da nota
              </li>
            </ul>
            <div className="modal-actions">
              <button type="button" className="button button--primary" onClick={() => setHelpOpen(false)}>
                Fechar
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default App;
