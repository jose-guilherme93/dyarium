import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { newId } from '@/core/id';
import {
  DEFAULT_NOTEBOOK_ID,
  sameNotebooks,
  type Notebook,
} from '@/core/notebooks';
import { buildDraftNote, buildTextNote, noteHasContent } from '@/core/note';
import { attachAudioToNote, audioRefFromPath, canFreeLocalAudio } from '@/core/noteAudio';
import type { NoteInsertPosition } from '@/core/noteDocument';
import { sameNoteContent } from '@/core/noteDocument';
import { markQueued } from '@/core/queue';
import { isUploadable, needsNoteSync, needsTranscript, type AuthorRole, type Recording, type SummaryDetail } from '@/core/types';
import { bumpRender } from '@/dev/perf';
import { clockNode } from '@/services/clock';
import { deleteRecordingRow, ensureEntityDerivation, getRecording, listRecordings, updateRecordingNote, upsertRecording } from '@/services/db';
import { invalidateSessionSnapshot } from '@/services/graphData';
import { deleteServerEntry, restoreServerEntry } from '@/services/entries';
import { deleteSessionAudioFiles, deleteSessionFiles } from '@/services/files';
import { notifyLocalChange } from '@/services/localChange';
import {
  deleteLocalNotebook,
  insertLocalNotebook,
  listNotebooks,
  updateLocalNotebook,
} from '@/services/notebooks';
import { pushNotebooks } from '@/services/notebookSync';
import { analysisModelById } from '@/core/analysisModels';
import { reviewNeedsResume } from '@/core/transcriptReview';
import { pushLocalAnalyses } from '@/services/analysis';
import { isAnalysisModelInstalled } from '@/services/analysisModels';
import { localAnalysisAvailable } from '@/services/localAnalysis';
import { maybeTranscribeLocally, transcribePendingLocally } from '@/services/localTranscription';
import { markSpan } from '@/services/trace';
import { reviewRecording } from '@/services/transcriptReview';
import { backgroundPaused } from '@/services/noteVisibility';
import { pullServerEntries } from '@/services/pull';
import { putTombstone, removeTombstone } from '@/services/sync/state';
import { reconcileAllServers } from '@/services/sync/engine';
import { pushPendingTranscriptsOnce } from '@/services/transcriptSync';
import { fetchTranscriptsOnce } from '@/services/transcripts';
import { emitRecording, observeUploads, runUploadQueueOnce } from '@/services/uploaderLoop';
import { purgeExpiredTrash } from '@/services/trash';

import { useSettings } from './SettingsContext';

interface LibraryValue {
  recordings: Recording[];
  notebooks: Notebook[];
  ready: boolean;
  /** O SQLite nao pode ser lido: a home mostra erro, nao "biblioteca vazia". */
  loadError: boolean;
  /** Tenta ler o banco de novo depois de uma falha de boot. */
  reload(): Promise<void>;
  /** Relê a lista do banco e devolve a lista mesclada que a tela desenha. */
  refresh(): Promise<Recording[]>;
  refreshNotebooks(): Promise<void>;
  /** Cria um caderno local; o push ao servidor e best-effort. */
  createNotebook(input: {
    name: string;
    color?: string;
  }): Promise<Notebook>;
  /** Renomeia, recolore ou ajusta o detalhe do resumo de um caderno. */
  renameNotebook(
    id: string,
    patch: { name?: string; color?: string },
  ): Promise<void>;
  /** Exclui um caderno; as notas vao para "Notas ao acaso". */
  removeNotebook(id: string): Promise<void>;
  /** Move uma nota de caderno. */
  moveNoteToNotebook(id: string, notebookId: string): Promise<void>;
  /** Substitui as tags da nota. */
  setNoteTags(id: string, tags: string[]): Promise<void>;
  /** Troca o autor da nota (vazio volta ao padrao da instancia). */
  setNoteAuthor(id: string, author: AuthorRole): Promise<void>;
  /** Ajusta o detalhe do resumo do projeto (entrada MCP). */
  setNoteSummaryDetail(id: string, detail: SummaryDetail): Promise<void>;
  /** Coloca uma gravacao recem-finalizada na fila e dispara o envio. */
  enqueue(recording: Recording): Promise<void>;
  /** Cria uma nota somente texto e a coloca na fila. */
  createTextNote(input: {
    title: string;
    text: string;
    recordedAt?: string;
    notebookId?: string;
    capture?: { sourceId: string; startMs: number };
  }): Promise<Recording>;
  /** Cria um rascunho vazio de nota (nao entra na fila ainda). */
  createDraftNote(notebookId?: string, prepared?: Recording): Promise<Recording>;
  /** Salva titulo/texto da nota (autosave). */
  updateNote(id: string, patch: { title?: string; text?: string }): Promise<void>;
  /**
   * Anexa um audio gravado a uma nota como no do corpo. `at` e o cursor onde o
   * player deve entrar; sem ele, o audio vai para o fim. `false` se a nota nao
   * existe mais.
   */
  attachAudio(id: string, audio: Recording, at?: NoteInsertPosition | null): Promise<boolean>;
  /** Ao sair da nota: envia rascunho com conteudo (ou descarta vazio) e sincroniza editados. */
  submitNote(id: string): Promise<void>;
  /** Arquiva/desarquiva a nota (sai da lista principal). */
  archiveNote(id: string): Promise<void>;
  unarchiveNote(id: string): Promise<void>;
  /** Remove o audio local de notas ja sincronizadas (o audio continua no servidor). */
  freeSyncedAudio(): Promise<{ notes: number; bytes: number }>;
  /** Remove o audio local de uma nota sincronizada; devolve os bytes liberados. */
  freeAudioForNote(id: string): Promise<number>;
  retry(id: string): Promise<void>;
  /** Manda a nota para a lixeira; ela pode voltar por 7 dias. */
  remove(id: string): Promise<void>;
  /** Tira a nota da lixeira e a devolve para a lista. */
  restoreFromTrash(id: string): Promise<void>;
  /** Dispara a fila agora (envio manual). */
  kick(): void;
  /** Traz notas do servidor (pull) e atualiza a lista. */
  pull(): void;
}

const LibraryContext = createContext<LibraryValue | null>(null);

/**
 * Mescla a lista lida do banco com a atual, reutilizando os objetos que nao
 * mudaram (mesmo id/updatedAt/status). Assim um refresh que encontra uma unica
 * nota alterada re-renderiza so o card dela, nao os 46. `updatedAt` muda a cada
 * escrita.
 */
function mergeRecordings(prev: Recording[], next: Recording[]): Recording[] {
  const byId = new Map(prev.map((r) => [r.id, r]));
  let identical = prev.length === next.length;
  const merged = next.map((item, index) => {
    const old = byId.get(item.id);
    if (
      old &&
      old.updatedAt === item.updatedAt &&
      old.status === item.status &&
      old.notebookId === item.notebookId &&
      old.author === item.author &&
      (old.tags ?? []).join('\u0000') === (item.tags ?? []).join('\u0000')
    ) {
      if (prev[index] !== old) identical = false;
      return old;
    }
    identical = false;
    return item;
  });
  return identical ? prev : merged;
}

/** Enquanto houver itens na fila, tenta enviar neste intervalo. */
const WORKER_INTERVAL_MS = 15_000;

/** Espera a home assentar antes de qualquer sincronizacao no boot. */
const BOOT_SYNC_DELAY_MS = 6_000;

/**
 * Pausa antes do trabalho pesado (reconciliacao, transcricao, analise) dentro
 * da cadeia. Fora da janela em que o usuario abre o app e toca numa nota.
 */
const HEAVY_SYNC_DELAY_MS = 10_000;

/** Intervalo de busca da transcricao enquanto houver alguma pendente. */
const TRANSCRIPT_INTERVAL_MS = 8_000;

/** Com o app aberto, busca edicoes feitas no servidor (dashboard). */
const SERVER_PULL_INTERVAL_MS = 20_000;

/** Reconciliacao completa por ambiente: cara, entao roda devagar. */
const SERVER_RECONCILE_INTERVAL_MS = 120_000;

export function LibraryProvider({ children }: { children: ReactNode }) {
  const {
    config,
    reviewTranscript: reviewEnabled,
    literalTranscript,
    analysisModel,
    analysisLowPower,
  } = useSettings();
  bumpRender('LibraryProvider');
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    bumpRender('recordings.changed');
  }, [recordings]);

  // Espelho sempre atual das gravacoes, para callbacks estaveis (sem depender
  // do array em si) — evita re-render das linhas da lista.
  const recordingsRef = useRef<Recording[]>([]);
  useEffect(() => {
    recordingsRef.current = recordings;
  }, [recordings]);

  const refreshInFlight = useRef<Promise<Recording[]> | null>(null);
  /**
   * Rascunhos criados no toque de gravar, antes da escrita terminar. O anexo
   * do audio espera esta promessa: o banco pode estar ocupado por sync/analise
   * e a nota ainda nao existir quando o usuario para a gravacao.
   */
  const pendingNoteWrites = useRef(new Map<string, Promise<void>>());
  const refresh = useCallback(() => {
    // Single-flight: a cadeia de boot chama refresh varias vezes em sequencia
    // (kick, transcripts, push, pull). Sem isto cada uma relia 570 notas.
    if (refreshInFlight.current) return refreshInFlight.current;
    bumpRender('refresh.called');
    const task = (async () => {
      const list = await listRecordings();
      // Reutiliza os itens inalterados: so o card que mudou re-renderiza.
      // Devolve a lista ja mesclada, e nao a do banco: quem aquece cache com ela
      // (o Painel de metricas) precisa dos mesmos objetos que vao ser desenhados.
      const merged = mergeRecordings(recordingsRef.current, list);
      setRecordings((prev) =>
        prev === recordingsRef.current ? merged : mergeRecordings(prev, list),
      );
      return merged;
    })();
    refreshInFlight.current = task;
    task
      .finally(() => {
        if (refreshInFlight.current === task) refreshInFlight.current = null;
      })
      .catch(() => undefined);
    return task;
  }, []);

  const refreshNotebooks = useCallback(async () => {
    const list = await listNotebooks();
    // O banco devolve objetos novos a cada leitura. Manter a identidade quando
    // nada mudou evita re-renderizar a home (e todos os cards) a cada ciclo.
    setNotebooks((prev) => (sameNotebooks(prev, list) ? prev : list));
  }, []);

  const kick = useCallback(() => {
    bumpRender('kick.called');
    // Enquanto a nota esta aberta, upload/rede/SQLite esperam: eles competem
    // com a leitura e a digitacao. A fila e persistente e retoma ao sair.
    if (backgroundPaused()) return Promise.resolve();
    // Cadernos pendentes (criados/renomeados/excluidos offline) sobem **antes**
    // da fila: uma nota que aponta para um caderno ainda inexistente no servidor
    // levaria 422 invalid_notebook e ficaria falha para sempre.
    // Devolve a promessa para o boot poder encadear uma etapa depois da outra.
    return pushNotebooks()
      .then(refreshNotebooks)
      .catch(() => undefined)
      // A fila ja emite cada nota alterada por `observeUploads`; reler a
      // biblioteca inteira aqui era o custo de sair de qualquer nota.
      .then(() => runUploadQueueOnce())
      .catch(() => undefined);
  }, [refreshNotebooks]);

  const readLibrary = useCallback(async () => {
    const startedAt = Date.now();
    const [list, notebooksRead] = await Promise.all([listRecordings(), listNotebooks()]);
    // A biblioteca inteira sai em duas consultas grandes; o numero de notas e
    // cadernos diz se a lentidao escala com a biblioteca ou e fixa.
    markSpan('library.load', 'db', startedAt, Date.now(), {
      notas: list.length,
      cadernos: notebooksRead.length,
    });
    return { list, notebooks: notebooksRead };
  }, []);

  /** Nova tentativa depois de uma falha de leitura do SQLite. */
  const reload = useCallback(async () => {
    setReady(false);
    try {
      const { list, notebooks: notebooksRead } = await readLibrary();
      setRecordings(list);
      setNotebooks(notebooksRead);
      setLoadError(false);
    } catch {
      // Continua com o aviso na home: lista vazia e erro de leitura nao podem
      // parecer a mesma coisa.
      setLoadError(true);
    } finally {
      setReady(true);
    }
  }, [readLibrary]);

  useEffect(() => {
    let alive = true;
    // A lixeira local so libera audio/linha depois dos 7 dias. A limpeza vem
    // antes da leitura para a lista ja nascer sem uma nota expirada.
    purgeExpiredTrash()
      .catch(() => 0)
      .then(() => readLibrary())
      .then(({ list, notebooks: notebooksRead }) => {
        if (!alive) return;
        setRecordings(list);
        setNotebooks(notebooksRead);
        setLoadError(false);
      })
      .catch(() => {
        // Nunca engolir a falha: "Nenhuma nota ainda" com o banco quebrado faz
        // o usuario achar que perdeu a biblioteca.
        if (alive) setLoadError(true);
      })
      .finally(() => {
        if (alive) setReady(true);
      });
    const unsubscribe = observeUploads((updated) => {
      // Uma nota apagada enquanto subia nao pode voltar para a lista pelo
      // evento do uploader: a lixeira e a unica dona dela ate restaurar.
      if (updated.deletedAt) {
        setRecordings((prev) => prev.filter((r) => r.id !== updated.id));
        return;
      }
      setRecordings((prev) => {
        const exists = prev.some((r) => r.id === updated.id);
        return exists ? prev.map((r) => (r.id === updated.id ? updated : r)) : [updated, ...prev];
      });
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [readLibrary]);

  // Worker: tenta enviar assim que a fila carrega, quando o servidor e
  // configurado, periodicamente enquanto houver itens, e ao voltar ao app.
  const hasPending = recordings.some((r) => isUploadable(r) || needsNoteSync(r));
  const hasPendingTranscripts = recordings.some(needsTranscript);

  const pullTranscripts = useCallback(() => {
    // A nota aberta e local-first: nada de rede/SQLite de fundo competindo.
    if (backgroundPaused()) return Promise.resolve();
    bumpRender('transcripts.called');
    return fetchTranscriptsOnce()
      .then((changed) => (changed > 0 ? refresh() : undefined))
      .catch(() => undefined);
  }, [refresh]);

  // Traz notas do servidor para o app (best-effort). Se nada novo chegou, nao
  // mexe na lista local.
  // Transcricao feita no aparelho (inclusive por versao anterior do app, ou
  // envio que falhou offline) sobe para o servidor. Sem isso o dashboard
  // mostrava a nota transcrita sem texto.
  const pushTranscripts = useCallback(() => {
    if (backgroundPaused()) return Promise.resolve();
    // O envio pode adotar a transcricao refeita no servidor: recarrega a lista
    // para o texto certo aparecer sem esperar o proximo ciclo.
    // Sem refresh aqui: a adocao de uma transcricao do servidor chega pelo
    // pull de transcricoes; reler a biblioteca inteira a cada envio era caro.
    return pushPendingTranscriptsOnce().catch(() => undefined);
  }, []);

  // Uma revisao interrompida (app morto no meio) retoma no boot, como a
  // transcricao. Sem isso o chip ficava em "revisando" para sempre e o texto
  // nunca terminava de ser limpo.
  const resumeReviews = useCallback(async () => {
    if (!reviewEnabled || backgroundPaused()) return;
    // Revisao e trabalho pesado: sem o app na frente nao da para abrir o
    // servico em primeiro plano (Android 12+) e o processo seria encerrado.
    if (AppState.currentState !== 'active') return;
    if (!localAnalysisAvailable() || !isAnalysisModelInstalled(analysisModel)) return;
    const model = analysisModelById(analysisModel);
    if (!model) return;
    const list = await listRecordings().catch(() => [] as Recording[]);
    for (const recording of list) {
      if (recording.transcriptOrigin === 'server') continue;
      if (!recording.transcriptSegments?.length) continue;
      if (!reviewNeedsResume(recording.transcriptReview, recording.transcriptOrigin)) continue;
      // A nota pode ter aberto durante a leitura da lista: nao inicia llama
      // com a tela na frente.
      if (backgroundPaused()) return;
      try {
        await reviewRecording(recording, model, {
          literal: literalTranscript,
          lowPower: analysisLowPower,
          title: recording.title,
        });
      } catch {
        // retoma na proxima abertura
      }
      break;
    }
  }, [reviewEnabled, literalTranscript, analysisModel, analysisLowPower]);

  const pullServer = useCallback(() => {
    if (backgroundPaused()) return Promise.resolve();
    bumpRender('pullserver.called');
    return pullServerEntries()
      .then(async (changed) => {
        await refreshNotebooks();
        if (changed > 0) return refresh();
        return undefined;
      })
      .catch(() => undefined);
  }, [refresh, refreshNotebooks]);

  // Reconciliacao por ambiente: une o que so existe de um lado e propaga
  // tombstones. Roda ao conectar, ao voltar para o app e num intervalo lento;
  // nao a cada 20 s, porque o manifesto percorre a biblioteca inteira.
  const reconcile = useCallback(() => {
    if (backgroundPaused()) return Promise.resolve();
    return reconcileAllServers()
      .then((summaries) => {
        if (summaries.some((summary) => summary.pulled + summary.pushed > 0)) {
          return refresh();
        }
        return undefined;
      })
      .catch(() => undefined);
  }, [refresh]);

  // Sincronizacao de fundo em serie. Uma etapa por vez (cada uma rele a
  // biblioteca) e as pesadas so depois da janela de abertura: abrir o app,
  // tocar numa nota e esperar quase 10 s era o resultado de reconciliacao,
  // transcricao e analise de escrita partindo em cima do primeiro toque.
  const syncing = useRef(false);
  const runSyncChain = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    try {
      await kick();
      await pullTranscripts();
      await pushTranscripts();
      await pullServer();
      // Daqui para baixo o trabalho le a biblioteca inteira e pode abrir
      // whisper/llama. Espera a tela ficar parada antes de encostar nisso.
      await new Promise<void>((resolve) => setTimeout(resolve, HEAVY_SYNC_DELAY_MS));
      if (backgroundPaused()) return;
      await reconcile();
      if (backgroundPaused()) return;
      // Deriva as entidades das analises antigas. Antes isso rodava 2,5 s
      // depois de o mapa aparecer: a varredura travava a thread de JS e um
      // recorte novo reiniciava o desenho na frente do usuario. Aqui e
      // manutencao de dados, feita com a home parada; o mapa seguinte ja le o
      // resultado.
      const derived = await ensureEntityDerivation().catch(() => 0);
      if (derived > 0) invalidateSessionSnapshot();
      if (backgroundPaused()) return;
      // O que ficou pela metade antes de o app morrer continua de onde parou.
      // A fila local so roda com o app na frente: trabalho pesado iniciado do
      // fundo nao consegue abrir o servico em primeiro plano no Android 12+.
      await transcribePendingLocally().catch(() => undefined);
      if (backgroundPaused()) return;
      await resumeReviews().catch(() => undefined);
      // Analises feitas no aparelho antes da conexao sobem agora (idempotente).
      await pushLocalAnalyses().catch(() => undefined);
    } finally {
      syncing.current = false;
    }
  }, [kick, pullTranscripts, pushTranscripts, pullServer, reconcile, resumeReviews]);

  useEffect(() => {
    if (!ready) return undefined;
    // A lista e a prioridade do boot. Envio, transcricao e pull entram depois
    // que a tela assentou, e cada um desiste se uma nota abrir no meio. Sem
    // servidor o mesmo fluxo roda: a fila do aparelho (ou online) tambem
    // precisa continuar sozinha.
    const timer = setTimeout(() => {
      void runSyncChain().catch(() => undefined);
    }, BOOT_SYNC_DELAY_MS);
    return () => clearTimeout(timer);
  }, [ready, runSyncChain]);

  useEffect(() => {
    // Sem servidor nao ha para onde enviar: pendentes ficam no banco e sao
    // tentadas ao conectar, no boot ou ao voltar ao app. Um timer de 15 s aqui
    // so relia o SQLite e re-renderizava a home parada.
    if (!config || !hasPending) return undefined;
    const id = setInterval(() => kick(), WORKER_INTERVAL_MS);
    return () => clearInterval(id);
  }, [config, hasPending, kick]);

  // Caderno criado/alterado offline tambem tenta de novo periodicamente, mesmo
  // sem nota pendente.
  useEffect(() => {
    if (!config || !notebooks.some((notebook) => notebook.dirty)) return undefined;
    const id = setInterval(() => kick(), WORKER_INTERVAL_MS);
    return () => clearInterval(id);
  }, [config, notebooks, kick]);

  useEffect(() => {
    if (!hasPendingTranscripts) return undefined;
    const id = setInterval(() => pullTranscripts(), TRANSCRIPT_INTERVAL_MS);
    return () => clearInterval(id);
  }, [hasPendingTranscripts, pullTranscripts]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        // Em serie: antes as cinco etapas partiam juntas ao voltar para o app,
        // cada uma varrendo a biblioteca e disputando a thread de JS.
        void runSyncChain().catch(() => undefined);
      }
    });
    return () => subscription.remove();
  }, [runSyncChain]);

  // Nota editada no dashboard aparece no app sem precisar reabrir: com o app em
  // primeiro plano, busca as versoes novas a cada intervalo. Fora de foco, o
  // listener acima ja puxa ao voltar.
  useEffect(() => {
    if (!config) return undefined;
    const id = setInterval(() => {
      if (AppState.currentState === 'active') {
        pullServer();
      }
    }, SERVER_PULL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [config, pullServer]);

  // A reconciliacao completa (manifesto de todos os ambientes) e mais cara que
  // o pull do primario: roda devagar, e de imediato so ao conectar/voltar.
  useEffect(() => {
    if (!config) return undefined;
    const id = setInterval(() => {
      if (AppState.currentState === 'active') {
        reconcile();
      }
    }, SERVER_RECONCILE_INTERVAL_MS);
    return () => clearInterval(id);
  }, [config, reconcile]);

  const enqueue = useCallback(
    async (recording: Recording) => {
      const queued = markQueued(recording, new Date());
      await upsertRecording(queued);
      setRecordings((prev) => {
        const exists = prev.some((r) => r.id === queued.id);
        return exists ? prev.map((r) => (r.id === queued.id ? queued : r)) : [queued, ...prev];
      });
      notifyLocalChange();
      kick();
      // A transcricao no aparelho comeca aqui, logo depois de a nota existir:
      // esperar o proximo boot fazia o texto so aparecer minutos depois.
      void maybeTranscribeLocally(queued.id).catch(() => undefined);
    },
    [kick],
  );

  const createTextNote = useCallback(
    async (input: {
      title: string;
      text: string;
      recordedAt?: string;
      notebookId?: string;
      /** Nota/instante de onde um trecho de transcricao foi capturado. */
      capture?: { sourceId: string; startMs: number };
    }) => {
      const note = {
        ...buildTextNote({
          id: newId('note_'),
          title: input.title,
          text: input.text,
          recordedAt: input.recordedAt,
          capture: input.capture,
          now: new Date(),
        }),
        notebookId: input.notebookId || DEFAULT_NOTEBOOK_ID,
      };
      await upsertRecording(note);
      setRecordings((prev) => [note, ...prev]);
      notifyLocalChange();
      kick();
      return note;
    },
    [kick],
  );

  const createDraftNote = useCallback(async (notebookId = DEFAULT_NOTEBOOK_ID, prepared?: Recording) => {
    // A nota nasce 100% local. A entrada no servidor e criada no envio (sync),
    // com o id temporal da nota — o app nao depende do servidor pra existir.
    // `prepared` permite a tela de gravacao navegar antes desta escrita: o id
    // ja existe e o microfone nao espera o SQLite para abrir a interface.
    const note = {
      ...(prepared ?? buildDraftNote({ id: newId('note_'), now: new Date() })),
      notebookId,
    };
    const write = (async () => {
      await upsertRecording(note);
      setRecordings((prev) => [note, ...prev]);
      notifyLocalChange();
    })();
    pendingNoteWrites.current.set(note.id, write);
    try {
      await write;
    } finally {
      pendingNoteWrites.current.delete(note.id);
    }
    return note;
  }, []);

  const updateNote = useCallback(
    async (id: string, patch: { title?: string; text?: string }) => {
      // Update direcionado: o autosave nao pode ler e reescrever a linha inteira
      // (transcricao, segmentos e anexos) a cada pausa da digitacao.
      const existing = recordingsRef.current.find((item) => item.id === id);
      if (existing) {
        const titleSame = patch.title === undefined || patch.title === existing.title;
        const textSame =
          patch.text === undefined ||
          (existing.text !== undefined && sameNoteContent(patch.text, existing.text));
        // O editor reemite o documento normalizado ao montar; gravar isso sem
        // mudanca real acordava o auto-sync do Drive e baixava o cofre inteiro
        // toda vez que uma nota era aberta.
        if (titleSame && textSame) return;
      }
      await updateRecordingNote(id, patch);
      notifyLocalChange();
      // Mantem a copia em memoria igual ao que acabou de ser gravado, senao a
      // proxima emissao identica volta a parecer uma edicao.
      if (existing) {
        recordingsRef.current = recordingsRef.current.map((item) =>
          item.id === id
            ? {
                ...item,
                ...(patch.title !== undefined ? { title: patch.title } : {}),
                ...(patch.text !== undefined ? { text: patch.text } : {}),
              }
            : item,
        );
      }
    },
    [],
  );

  const attachAudio = useCallback(
    async (id: string, audio: Recording, at?: NoteInsertPosition | null) => {
      // A tela de gravacao entra antes da escrita do rascunho; o audio so pode
      // ser anexado depois que a linha existe.
      await pendingNoteWrites.current.get(id)?.catch(() => undefined);
      const current = await getRecording(id);
      // A nota pode ter sido apagada enquanto a gravacao acontecia. Quem chama
      // precisa saber: sem isso o audio era descartado em silencio.
      if (!current) return false;
      const ref = audioRefFromPath(audio.filePath);
      if (!ref) return false;
      const updated = attachAudioToNote(
        current,
        {
          ref,
          filePath: audio.filePath,
          durationMs: audio.durationMs,
          sizeBytes: audio.sizeBytes,
        },
        at,
      );
      await upsertRecording(updated);
      setRecordings((prev) => prev.map((r) => (r.id === id ? updated : r)));
      notifyLocalChange();
      return true;
    },
    [],
  );

  const retry = useCallback(
    async (id: string) => {
      const current = recordingsRef.current.find((r) => r.id === id);
      if (!current) return;
      const requeued = markQueued(
        { ...current, nextAttemptAt: undefined, lastError: undefined },
        new Date(),
      );
      await upsertRecording(requeued);
      setRecordings((prev) => prev.map((r) => (r.id === id ? requeued : r)));
      kick();
    },
    [kick],
  );

  const remove = useCallback(
    async (id: string) => {
      const current =
        recordingsRef.current.find((r) => r.id === id) ?? (await getRecording(id));
      if (!current) return;
      // Apagar e logico: os arquivos ficam no aparelho ate a janela da lixeira
      // fechar, senao restaurar uma nota devolveria o texto sem o audio.
      const deletedAt = new Date().toISOString();
      const trashed: Recording = { ...current, deletedAt, updatedAt: deletedAt };
      await upsertRecording(trashed);
      // A intencao de exclusao fica permanente, mesmo depois de a lixeira
      // purgar o conteudo: um ambiente offline por mais tempo que a janela
      // ainda precisa aprender que a nota foi apagada.
      await putTombstone({
        id: current.entryId ?? current.id,
        kind: 'entry',
        deletedAt,
        origin: await clockNode(),
      });
      setRecordings((prev) => prev.filter((r) => r.id !== id));
      notifyLocalChange();
      // O servidor tem a mesma lixeira de 7 dias; a chamada e best-effort para
      // apagar offline nao impedir a nota de sair da lista local agora.
      if (current.entryId) {
        void deleteServerEntry(current.entryId).catch(() => undefined);
      }
    },
    [],
  );

  /** Rascunho vazio nunca foi uma nota: sai direto, sem passar pela lixeira. */
  const discardDraft = useCallback(async (id: string) => {
    deleteSessionFiles(id);
    await deleteRecordingRow(id);
    setRecordings((prev) => prev.filter((r) => r.id !== id));
    notifyLocalChange();
  }, []);

  const restoreFromTrash = useCallback(
    async (id: string) => {
      const current = await getRecording(id);
      if (!current?.deletedAt) return;
      const restored: Recording = {
        ...current,
        deletedAt: undefined,
        updatedAt: new Date().toISOString(),
      };
      await upsertRecording(restored);
      await removeTombstone(current.entryId ?? current.id, 'entry');
      await refresh();
      notifyLocalChange();
      // Desfaz a exclusao logica no servidor. Sem isso o proximo pull veria a
      // entrada na lixeira dele e apagaria a nota de novo.
      if (current.entryId) {
        void restoreServerEntry(current.entryId).catch(() => undefined);
      }
    },
    [refresh],
  );

  const submitNote = useCallback(
    async (id: string) => {
      const current = (await getRecording(id)) ?? recordings.find((r) => r.id === id);
      if (!current) return;
      if (current.status === 'draft') {
        if (!noteHasContent(current)) {
          await discardDraft(id);
          return;
        }
        // Nota so de texto: o texto ja e o conteudo (nao ha transcricao a esperar).
        const ready: Recording = current.filePath
          ? current
          : { ...current, transcript: current.text, transcriptStatus: 'ready' };
        await enqueue(ready);
        notifyLocalChange();
        return;
      }
      if (current.status === 'completed') {
        // Edicao local numa nota ja enviada: persiste o flag e deixa o worker da
        // fila enviar. Sobrevive a fechar o app e reenvia quando houver rede.
        const updated: Recording = {
          ...current,
          noteDirty: true,
          updatedAt: new Date().toISOString(),
        };
        await upsertRecording(updated);
        setRecordings((prev) => prev.map((r) => (r.id === id ? updated : r)));
        notifyLocalChange();
        kick();
      }
    },
    [recordings, enqueue, discardDraft, kick],
  );

  const setArchived = useCallback(async (id: string, archived: boolean) => {
    const current = await getRecording(id);
    if (!current) return;
    if (Boolean(current.archived) === archived) return;
    const updated: Recording = {
      ...current,
      archived: archived || undefined,
      // O sync manda o interruptor so quando ele mudou. O pull respeita o flag:
      // arquivar no aparelho nao volta atras antes de o servidor confirmar.
      archivedDirty: true,
      updatedAt: new Date().toISOString(),
    };
    await upsertRecording(updated);
    setRecordings((prev) => prev.map((r) => (r.id === id ? updated : r)));
    notifyLocalChange();
    if (current.entryId) kick();
  }, [kick]);

  const archiveNote = useCallback((id: string) => setArchived(id, true), [setArchived]);
  const unarchiveNote = useCallback((id: string) => setArchived(id, false), [setArchived]);

  const createNotebook = useCallback(
    async (input: {
      name: string;
      color?: string;
    }) => {
      const now = new Date().toISOString();
      const notebook: Notebook = {
        id: newId('nb_'),
        name: input.name.trim(),
        color: input.color ?? '',
        isDefault: false,
        createdAt: now,
        updatedAt: now,
        dirty: true,
        synced: false,
      };
      await insertLocalNotebook(notebook);
      setNotebooks((prev) => [...prev, notebook]);
      notifyLocalChange();
      void pushNotebooks().then(refreshNotebooks).catch(() => undefined);
      return notebook;
    },
    [refreshNotebooks],
  );

  const renameNotebook = useCallback(
    async (
      id: string,
      patch: { name?: string; color?: string },
    ) => {
      await updateLocalNotebook(id, patch);
      await refreshNotebooks();
      notifyLocalChange();
      void pushNotebooks().then(refreshNotebooks).catch(() => undefined);
    },
    [refreshNotebooks],
  );

  const removeNotebook = useCallback(
    async (id: string) => {
      // A exclusao do caderno tambem precisa sobreviver a purga local e
      // chegar aos outros ambientes; o tombstone e a prova.
      await putTombstone({
        id,
        kind: 'notebook',
        deletedAt: new Date().toISOString(),
        origin: await clockNode(),
      });
      await deleteLocalNotebook(id);
      await Promise.all([refresh(), refreshNotebooks()]);
      notifyLocalChange();
      void pushNotebooks().then(refreshNotebooks).catch(() => undefined);
    },
    [refresh, refreshNotebooks],
  );

  const moveNoteToNotebook = useCallback(
    async (id: string, notebookId: string) => {
      const current = await getRecording(id);
      if (!current || current.notebookId === notebookId) return;
      const updated: Recording = {
        ...current,
        notebookId,
        // Nota ja enviada: o sync leva o caderno. Rascunho local leva junto na
        // criacao da entrada no servidor.
        notebookDirty: current.entryId ? true : undefined,
        updatedAt: new Date().toISOString(),
      };
      await upsertRecording(updated);
      setRecordings((prev) => prev.map((r) => (r.id === id ? updated : r)));
      notifyLocalChange();
      if (current.entryId) kick();
    },
    [kick],
  );

  const setNoteTags = useCallback(
    async (id: string, tags: string[]) => {
      const seen = new Set<string>();
      const normalized = tags
        .map((tag) => tag.trim())
        .filter((tag) => {
          const key = tag.toLowerCase();
          if (!tag || seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
      const current = await getRecording(id);
      if (!current) return;
      const before = (current.tags ?? []).join('\u0000');
      if (before === normalized.join('\u0000')) return;
      const updated: Recording = {
        ...current,
        tags: normalized.length > 0 ? normalized : undefined,
        // Mesmo sem entrada criada ainda: a nota sobe depois com o conjunto.
        // Sem o flag, as tags ficavam so no aparelho e o pull as apagava.
        tagsDirty: true,
        updatedAt: new Date().toISOString(),
      };
      await upsertRecording(updated);
      setRecordings((prev) => prev.map((r) => (r.id === id ? updated : r)));
      notifyLocalChange();
      if (current.entryId) kick();
    },
    [kick],
  );

  const setNoteAuthor = useCallback(
    async (id: string, author: AuthorRole) => {
      const current = await getRecording(id);
      if (!current) return;
      if ((current.author ?? '') === author) return;
      const updated: Recording = {
        ...current,
        author,
        // O pull respeita a escolha pendente: trocar no aparelho nao volta
        // atras antes de o servidor confirmar.
        authorDirty: true,
        updatedAt: new Date().toISOString(),
      };
      await upsertRecording(updated);
      setRecordings((prev) => prev.map((r) => (r.id === id ? updated : r)));
      notifyLocalChange();
      if (current.entryId) kick();
    },
    [kick],
  );

  const setNoteSummaryDetail = useCallback(
    async (id: string, detail: SummaryDetail) => {
      const current = await getRecording(id);
      if (!current) return;
      if ((current.summaryDetail ?? 'concise') === detail) return;
      const updated: Recording = {
        ...current,
        summaryDetail: detail,
        summaryDetailDirty: true,
        updatedAt: new Date().toISOString(),
      };
      await upsertRecording(updated);
      setRecordings((prev) => prev.map((r) => (r.id === id ? updated : r)));
      if (current.entryId) kick();
    },
    [kick],
  );

  const freeAudioForNote = useCallback(
    async (id: string) => {
      const current =
        (await getRecording(id)) ?? recordingsRef.current.find((item) => item.id === id);
      if (!current) return 0;
      if (!canFreeLocalAudio(current)) return 0;

      const freed = deleteSessionAudioFiles(id);
      if (freed.files === 0) return 0;

      const updated: Recording = {
        ...current,
        filePath: undefined,
        sizeBytes: undefined,
        updatedAt: new Date().toISOString(),
      };
      await upsertRecording(updated);
      emitRecording(updated);
      await refresh();
      return freed.bytes;
    },
    [refresh],
  );

  const freeSyncedAudio = useCallback(async () => {
    const list = await listRecordings();
    let notes = 0;
    let bytes = 0;
    for (const recording of list) {
      if (!canFreeLocalAudio(recording)) continue;
      const freed = deleteSessionAudioFiles(recording.id);
      if (freed.files === 0) continue;
      const updated: Recording = {
        ...recording,
        filePath: undefined,
        sizeBytes: undefined,
        updatedAt: new Date().toISOString(),
      };
      await upsertRecording(updated);
      emitRecording(updated);
      notes += 1;
      bytes += freed.bytes;
    }
    await refresh();
    return { notes, bytes };
  }, [refresh]);

  const value = useMemo<LibraryValue>(
    () => ({
      recordings,
      notebooks,
      ready,
      loadError,
      reload,
      refresh,
      refreshNotebooks,
      createNotebook,
      renameNotebook,
      removeNotebook,
      moveNoteToNotebook,
      setNoteTags,
      setNoteAuthor,
      setNoteSummaryDetail,
      enqueue,
      createTextNote,
      createDraftNote,
      updateNote,
      attachAudio,
      submitNote,
      archiveNote,
      unarchiveNote,
      freeSyncedAudio,
      freeAudioForNote,
      retry,
      remove,
      restoreFromTrash,
      kick,
      pull: pullServer,
    }),
    [
      recordings,
      notebooks,
      ready,
      loadError,
      reload,
      refresh,
      refreshNotebooks,
      createNotebook,
      renameNotebook,
      removeNotebook,
      moveNoteToNotebook,
      setNoteTags,
      setNoteAuthor,
      setNoteSummaryDetail,
      enqueue,
      createTextNote,
      createDraftNote,
      updateNote,
      attachAudio,
      submitNote,
      archiveNote,
      unarchiveNote,
      freeSyncedAudio,
      freeAudioForNote,
      retry,
      remove,
      restoreFromTrash,
      kick,
      pullServer,
    ],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryValue {
  const value = useContext(LibraryContext);
  if (!value) throw new Error('useLibrary deve ser usado dentro de LibraryProvider');
  return value;
}
