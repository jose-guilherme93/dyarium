import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { push } from '@/services/appNavigation';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, Share, View } from 'react-native';
import { Text } from '@/components/AppText';
import { Press } from '@/components/Press';
import { Swipeable } from 'react-native-gesture-handler';

import { ActivityCenter } from '@/components/ActivityCenter';
import { activityDestination } from '@/services/activity';
import { useActivities } from '@/state/useActivities';
import { HomeHeader } from '@/components/HomeHeader';
import { HomeNoteCard, type HomeNoteBusy } from '@/components/HomeNoteCard';
import { NoteActionsSheet } from '@/components/NoteActionsSheet';
import type { NoteProperty } from '@/components/NoteMenu';
import { NotebookPicker } from '@/components/NotebookPicker';
import { Screen } from '@/components/Screen';
import { UpdateBanner } from '@/components/UpdateBanner';
import { ReleaseNotesBanner } from '@/components/ReleaseNotesBanner';
import { DriveExpiredBanner } from '@/components/DriveExpiredBanner';
import { STATUS_LABELS } from '@/components/StatusChip';
import { RecentCard } from '@/components/RecentCard';
import { NoteOrderSheet } from '@/components/NoteOrderSheet';
import { formatBytes, formatDateTime, noteDateIso } from '@/core/format';
import { recordingNotebookId } from '@/core/notebookFilter';
import { DEFAULT_NOTEBOOK_ID, noteNotebooks } from '@/core/notebooks';
import { buildRecentItems, filterRecent, sortRecent, type RecentItem } from '@/core/recent';
import { noteStats } from '@/core/noteStats';
import { markdownToPlain } from '@/core/richText';
import { displayTitle } from '@/core/title';
import { needsNoteSync, type Recording } from '@/core/types';
import { useRenderCount } from '@/dev/perf';
import { directoryBytes, sessionDirectory } from '@/services/files';
import { useLibrary } from '@/state/LibraryContext';
import { useDrive } from '@/state/useDrive';
import { useRecording } from '@/state/RecordingContext';
import { useSettings } from '@/state/SettingsContext';
import { baseColors, fontSize, radius, spacing } from '@/theme/tokens';
import { useTheme, useThemedStyles } from '@/theme/ThemeContext';
import { defineStyles } from '@/theme/themedStyles';
import { Button, Icon } from '@/ui';
import { designRadius, designSpace, designType } from '@/theme/design';
import { useDesign } from '@/ui/useDesign';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const PENDING_STATUSES = ['recorded', 'queued', 'uploading', 'failed'];
/** Recortes da lista: 570 notas nao podem virar 570 cards no primeiro frame. */
const PAGE_SIZE = 30;

interface SwipeRowProps {
  children: React.ReactNode;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  onAction: () => void;
}

function SwipeRow({ children, label, icon, color, onAction }: SwipeRowProps) {
  const styles = useThemedStyles(baseStyles);
  const { colors } = useTheme();

  const ref = useRef<Swipeable>(null);
  return (
    <Swipeable
      ref={ref}
      overshootRight={false}
      renderRightActions={() => (
        <Press
          style={[styles.swipeAction, { backgroundColor: color }]}
          onPress={() => {
            ref.current?.close();
            onAction();
          }}
          accessibilityLabel={label}
        >
          <Ionicons name={icon} size={22} color={colors.onAccent} />
          <Text style={styles.swipeLabel}>{label}</Text>
        </Press>
      )}
    >
      {children}
    </Swipeable>
  );
}

interface NoteRowProps {
  item: Recording;
  swipeDelete: boolean;
  notebookLabel?: string;
  selectedTag?: string | null;
  onToggleTag?(tag: string): void;
  onOpen(id: string): void;
  onLongPress(item: Recording, anchor: { x: number; y: number }): void;
  onRemove(id: string): void;
  onArchive(id: string): void;
  onUnarchive(id: string): void;
  busy?: HomeNoteBusy | null;
}

// Linha memoizada: a home re-renderiza quando a fila muda; sem isto, todos os
// cartoes (com Swipeable) eram recriados a cada mudanca.
const NoteRow = memo(function NoteRow({
  item,
  swipeDelete,
  notebookLabel,
  selectedTag,
  onToggleTag,
  onOpen,
  onLongPress,
  onRemove,
  onArchive,
  onUnarchive,
  busy = null,
}: NoteRowProps) {
  const { colors } = useTheme();

  return (
    <SwipeRow
      label={swipeDelete ? 'Apagar' : item.archived ? 'Desarquivar' : 'Arquivar'}
      icon={swipeDelete ? 'trash-outline' : 'archive-outline'}
      color={swipeDelete ? colors.danger : colors.warning}
      onAction={() =>
        swipeDelete ? onRemove(item.id) : item.archived ? onUnarchive(item.id) : onArchive(item.id)
      }
    >
      <HomeNoteCard
        recording={item}
        notebookLabel={notebookLabel}
        selectedTag={selectedTag}
        onToggleTag={onToggleTag}
        busy={busy}
        onOpen={onOpen}
        onLongPress={onLongPress}
      />
    </SwipeRow>
  );
});

// Identidade estavel: evita re-render dos cards a cada atualizacao da lista.
function keyExtractor(item: RecentItem) {
  if (item.kind === 'note') return `note:${item.recording.id}`;
  if (item.kind === 'book') return `book:${item.notebook.id}`;
  return `project:${item.mcpId}:${item.name}`;
}

export default function NotebookScreen() {
  const styles = useThemedStyles(baseStyles);
  const { colors } = useTheme();
  const designColors = useDesign();
  const insets = useSafeAreaInsets();

  const {
    recordings,
    notebooks,
    ready,
    loadError,
    reload,
    remove,
    kick,
    refresh,
    pull,
    createDraftNote,
    archiveNote,
    unarchiveNote,
  } = useLibrary();
  const { start: startRecording } = useRecording();
  const { config, swipeAction, lastNotebookId, setLastNotebookId, noteOrder, setNoteOrder } =
    useSettings();
  const drive = useDrive();
  useRenderCount('NotebookScreen');
  // Trabalho pesado em andamento por nota: o card mostra icone e porcentagem.
  const activities = useActivities();
  const busyByNote = useMemo(() => {
    const map = new Map<
      string,
      {
        kind: 'transcription' | 'analysis';
        percent?: number;
        queued?: boolean;
        remote?: boolean;
      }
    >();
    for (const activity of activities) {
      if (activity.status !== 'running') continue;
      if (activity.kind !== 'transcription' && activity.kind !== 'analysis') continue;
      const destination = activityDestination(activity);
      if (!destination?.noteId) continue;
      const current = map.get(destination.noteId);
      const next = {
        kind: activity.kind,
        percent: activity.progress,
        queued: activity.progress === undefined,
        remote: activity.detail === 'No servidor',
      };
      // O trabalho mais recente da nota aparece; os demais seguem no centro.
      if (!current || (next.percent ?? 0) >= (current.percent ?? 0)) {
        map.set(destination.noteId, next);
      }
    }
    return map;
  }, [activities]);

  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  // A lista vazia por filtro oferece a saida em um toque, sem paragrafo.
  const clearFilters = useCallback(() => {
    setQuery('');
    setSelectedTag(null);
  }, []);
  const [refreshing, setRefreshing] = useState(false);
  const [notebookPickerOpen, setNotebookPickerOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  // `null` = paginas recentes (todos os cadernos); um id = so aquele caderno.
  const [scopeId, setScopeId] = useState<string | null>(null);
  const [actionsNote, setActionsNote] = useState<Recording | null>(null);
  const [actionsProps, setActionsProps] = useState<NoteProperty[]>([]);
  const [actionsAnchor, setActionsAnchor] = useState<{ x: number; y: number } | null>(null);

  // Livros e o caderno MCP ficam fora da lista de notas: livros viram linhas
  // proprias e o MCP vira projetos. O picker de caderno continua mostrando o
  // MCP, porque seleciona-lo abre a superficie Projetos.
  const shownNotebooks = useMemo(() => noteNotebooks(notebooks), [notebooks]);
  const noteNotebookIds = useMemo(
    () => new Set(notebooks.filter((n) => n.kind !== 'book' && n.kind !== 'mcp').map((n) => n.id)),
    [notebooks],
  );
  const diaryRecordings = useMemo(
    () => recordings.filter((recording) => noteNotebookIds.has(recordingNotebookId(recording))),
    [recordings, noteNotebookIds],
  );
  const scopeNotebook = scopeId
    ? shownNotebooks.find((notebook) => notebook.id === scopeId)
    : undefined;
  // O caderno do escopo tambem e o destino de novas notas; sem escopo, vale o
  // ultimo escolhido e, por fim, o padrao.
  const targetNotebook =
    scopeNotebook ??
    shownNotebooks.find((notebook) => notebook.id === lastNotebookId) ??
    shownNotebooks.find((notebook) => notebook.isDefault) ??
    shownNotebooks[0];
  // Handlers da lista nao podem depender de `notebooks`: cada refresh do banco
  // troca a identidade da lista, e isso recriava `openActions` e re-renderizava
  // todos os cards. As refs guardam a versao mais nova sem mudar os handlers.
  const notebooksRef = useRef(shownNotebooks);
  const targetNotebookRef = useRef(targetNotebook);
  useEffect(() => {
    notebooksRef.current = shownNotebooks;
  }, [shownNotebooks]);
  useEffect(() => {
    targetNotebookRef.current = targetNotebook;
  }, [targetNotebook]);

  const notebookId = targetNotebook?.id ?? DEFAULT_NOTEBOOK_ID;

  const pending = diaryRecordings.filter(
    (r) => PENDING_STATUSES.includes(r.status) || needsNoteSync(r),
  ).length;
  const interrupted = diaryRecordings.filter((r) => r.status === 'interrupted').length;

  const syncState: 'ok' | 'syncing' | 'error' = diaryRecordings.some((r) => r.status === 'failed')
    ? 'error'
    : pending > 0
      ? 'syncing'
      : 'ok';

  const recentItems = useMemo(
    () => buildRecentItems({ recordings, notebooks }),
    [recordings, notebooks],
  );
  const itemList = useMemo(
    () =>
      sortRecent(
        filterRecent(recentItems, {
          query,
          tags: selectedTag ? [selectedTag] : [],
          notebookId: scopeNotebook?.id ?? null,
        }),
        noteOrder,
      ),
    [recentItems, query, selectedTag, scopeNotebook, noteOrder],
  );
  // O FlatList so recebe um recorte. Mesmo que a virtualizacao falhe num
  // aparelho pequeno, o custo e o do recorte, nunca o da biblioteca inteira.
  const visibleItems = useMemo(
    () => itemList.slice(0, visibleCount),
    [itemList, visibleCount],
  );
  // Filtro/ordem/caderno novos comecam do primeiro recorte.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisibleCount(PAGE_SIZE);
  }, [query, selectedTag, scopeId, noteOrder]);
  const showMore = useCallback(() => {
    setVisibleCount((count) => Math.min(itemList.length, count + PAGE_SIZE));
  }, [itemList.length]);
  const notebookNames = useMemo(
    () => new Map(notebooks.map((notebook) => [notebook.id, notebook.name])),
    [notebooks],
  );
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
      kick();
      pull();
    } finally {
      setRefreshing(false);
    }
  }, [refresh, kick, pull]);

  const startTextNote = useCallback(async () => {
    const note = await createDraftNote(notebookId);
    push({ pathname: '/note/[id]', params: { id: note.id, action: 'text' } });
  }, [createDraftNote, notebookId]);

  const startAudio = useCallback(async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    // O microfone abre no toque, antes da nota ser criada: a tela de gravacao
    // entra na frente enquanto o rascunho e resolvido por tras.
    void startRecording();
    const note = await createDraftNote(notebookId);
    push({ pathname: '/record', params: { noteId: note.id, from: 'home' } });
  }, [createDraftNote, notebookId, startRecording]);

  const openNote = useCallback(
    (noteId: string) => push({ pathname: '/note/[id]', params: { id: noteId } }),
    [],
  );
  const removeNote = useCallback((noteId: string) => void remove(noteId), [remove]);

  const openActions = useCallback((item: Recording, anchor: { x: number; y: number }) => {
    // Uma conversao para texto puro alimenta palavras, caracteres e tamanho.
    const stats = noteStats(item.text ?? '');
    const bytes = directoryBytes(sessionDirectory(item.id)) + stats.bodyBytes;
    const notebook =
      notebooksRef.current.find((entry) => entry.id === (item.notebookId || DEFAULT_NOTEBOOK_ID)) ??
      targetNotebookRef.current;
    setActionsAnchor(anchor);
    setActionsNote(item);
    setActionsProps([
      { label: 'Caderno', value: notebook?.name ?? 'Notas ao acaso' },
      { label: 'Gravada em', value: formatDateTime(noteDateIso(item)) },
      item.source === 'share'
        ? { label: 'Importada em', value: formatDateTime(item.createdAt) }
        : { label: 'Criada em', value: formatDateTime(item.createdAt) },
      ...(item.tags && item.tags.length > 0
        ? [{ label: 'Tags', value: item.tags.join(', ') }]
        : []),
      {
        label: 'Origem',
        value: item.filePath ? (item.source === 'share' ? 'Áudio importado' : 'Áudio') : 'Texto',
      },
      { label: 'Palavras', value: String(stats.words) },
      { label: 'Caracteres', value: String(stats.chars) },
      { label: 'Tamanho', value: formatBytes(bytes) },
      { label: 'Status', value: STATUS_LABELS[item.status] },
    ]);
  }, []);

  const closeActions = useCallback(() => setActionsNote(null), []);

  const shareActions = useCallback(() => {
    const item = actionsNote;
    setActionsNote(null);
    if (!item) return;
    const parts = [displayTitle(item)];
    const plain = markdownToPlain(item.text ?? '').trim();
    if (plain) parts.push('', plain);
    if (item.transcript && item.transcript.trim() && item.transcript !== item.text) {
      parts.push('', item.transcript.trim());
    }
    void Share.share({ message: parts.join('\n') }).catch(() => undefined);
  }, [actionsNote]);

  const archiveActions = useCallback(() => {
    const item = actionsNote;
    setActionsNote(null);
    if (!item) return;
    void (item.archived ? unarchiveNote(item.id) : archiveNote(item.id));
  }, [actionsNote, archiveNote, unarchiveNote]);

  const deleteActions = useCallback(() => {
    const item = actionsNote;
    setActionsNote(null);
    if (!item) return;
    void remove(item.id);
  }, [actionsNote, remove]);
  const archive = useCallback((noteId: string) => void archiveNote(noteId), [archiveNote]);
  const unarchive = useCallback((noteId: string) => void unarchiveNote(noteId), [unarchiveNote]);
  const swipeDelete = swipeAction === 'delete';

  const toggleTag = useCallback((name: string) => {
    setSelectedTag((prev) => (prev?.toLowerCase() === name.toLowerCase() ? null : name));
  }, []);

  const toggleSearch = useCallback(() => {
    if (searchOpen) {
      setSearchOpen(false);
      setQuery('');
      return;
    }
    setSearchOpen(true);
  }, [searchOpen]);

  const selectScope = useCallback(
    (id: string | null) => {
      // O caderno de projetos nao e uma lista de notas: no app ele abre a
      // superficie Projetos, com as abas Itens e Projetos (docs/projetos.md).
      if (id) {
        const target = notebooksRef.current.find((notebook) => notebook.id === id);
        if (target?.kind === 'mcp') {
          setNotebookPickerOpen(false);
          push({ pathname: '/projects', params: { notebook: id } });
          return;
        }
      }
      setScopeId(id);
      setNotebookPickerOpen(false);
      setQuery('');
      setSelectedTag(null);
      if (id) void setLastNotebookId(id);
    },
    [setLastNotebookId],
  );

  const renderRecentItem = useCallback(
    ({ item }: { item: RecentItem }) => {
      if (item.kind === 'note') {
        const recording = item.recording;
        return (
          <NoteRow
            item={recording}
            swipeDelete={swipeDelete}
            notebookLabel={
              scopeNotebook
                ? undefined
                : (notebookNames.get(recordingNotebookId(recording)) ?? 'Notas ao acaso')
            }
            selectedTag={selectedTag}
            onToggleTag={toggleTag}
            onOpen={openNote}
            onLongPress={openActions}
            onRemove={removeNote}
            onArchive={archive}
            onUnarchive={unarchive}
            busy={busyByNote.get(recording.id) ?? null}
          />
        );
      }
      return <RecentCard item={item} />;
    },
    [
      swipeDelete,
      scopeNotebook,
      notebookNames,
      selectedTag,
      toggleTag,
      openNote,
      openActions,
      busyByNote,
      removeNote,
      archive,
      unarchive,
    ],
  );

  const header = (
    <HomeHeader
      notebook={scopeNotebook}
      syncState={syncState}
      syncEnabled={Boolean(config)}
      searchOpen={searchOpen}
      query={query}
      searchPlaceholder={
        scopeNotebook ? 'Buscar neste caderno' : 'Buscar em todos os cadernos'
      }
      onToggleSearch={toggleSearch}
      onChangeQuery={setQuery}
      onPressSort={() => setOrderOpen(true)}
      onOpenNotebooks={() => setNotebookPickerOpen(true)}
      onOpenSync={() => push('/sync')}
      onOpenMap={() => push('/map')}
      onOpenCalendar={() => push('/calendar')}
      onOpenActivity={() => setActivityOpen(true)}
      onOpenSettings={() => push('/settings')}
      profile={drive.profile}
      accountState={
        drive.status === 'connected'
          ? 'connected'
          : drive.status === 'expired'
            ? 'expired'
            : 'off'
      }
      onOpenProfile={() => push('/perfil')}
    />
  );

  if (!ready) {
    // O cabecalho aparece no primeiro frame; so a lista espera o SQLite.
    return (
      <Screen style={styles.screen}>
        {header}
        <NoteListSkeleton />
      </Screen>
    );
  }

  if (loadError) {
    // Banco ilegivel nao e biblioteca vazia: sem este aviso o usuario acha que
    // perdeu as notas e tenta criar outra por cima.
    return (
      <Screen style={styles.screen}>
        {header}
        <View style={styles.empty}>
          <Icon name="alert" size={24} color={designColors.warning} />
          <Text style={styles.emptyTitle}>Não foi possível ler a biblioteca</Text>
          <View style={styles.emptyAction}>
            <Button
              title="tentar de novo"
              variant="secondary"
              onPress={() => void reload()}
            />
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen style={styles.screen}>
      {header}

      <DriveExpiredBanner />
      <UpdateBanner />
      <ReleaseNotesBanner />

      {interrupted > 0 ? (
        <Press
          style={[
            styles.alert,
            { borderColor: designColors.warning, backgroundColor: designColors.surfaceAlt },
          ]}
          onPress={() => push('/recovery')}
        >
          <Icon name="alert" size={12} color={designColors.warning} />
          <Text style={[styles.alertText, { color: designColors.text }]}>
            {interrupted === 1
              ? 'Uma gravação foi interrompida'
              : `${interrupted} gravações interrompidas`}
          </Text>
          <Icon name="forward" size={12} color={designColors.warning} />
        </Press>
      ) : null}

      <FlatList
        data={visibleItems}
        keyExtractor={keyExtractor}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={NoteSeparator}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        // A home abre com 10 linhas, nao com a tela inteira de cards: cada card
        // monta um Swipeable e o icone da capa. Montar 50 no boot segurava o
        // primeiro toque do usuario.
        initialNumToRender={10}
        maxToRenderPerBatch={6}
        windowSize={5}
        updateCellsBatchingPeriod={80}
        removeClippedSubviews
        onEndReached={showMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          visibleCount < itemList.length ? (
            <Press
              style={styles.more}
              onPress={showMore}
              accessibilityLabel="Carregar mais notas"
            >
              <Ionicons name="chevron-down" size={16} color={designColors.textMuted} />
              <Text style={[styles.moreText, { color: designColors.textMuted }]}>mais</Text>
            </Press>
          ) : null
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.textSecondary}
          />
        }
        renderItem={renderRecentItem}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Icon
              name={query || selectedTag ? 'search' : scopeNotebook ? 'book' : 'clock'}
              size={24}
              color={designColors.textMuted}
            />
            <Text style={styles.emptyTitle}>
              {query || selectedTag
                ? 'Nenhuma nota com esse filtro'
                : scopeNotebook
                  ? 'Nenhuma nota neste caderno'
                  : 'Nenhuma nota ainda'}
            </Text>
            <View style={styles.emptyAction}>
              {query || selectedTag ? (
                <Button title="limpar filtros" variant="secondary" onPress={clearFilters} />
              ) : (
                <Button title="nova nota" onPress={() => void startTextNote()} />
              )}
            </View>
          </View>
        }
      />

      <View
        testID="home-capture-pill"
        style={[
          styles.dock,
          {
            bottom: insets.bottom + 12,
            backgroundColor: designColors.primary,
          },
        ]}
      >
        <Press
          style={styles.dockButton}
          onPress={() => void startAudio()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Nova nota de áudio"
        >
          <Icon name="mic" size={18} color={designColors.onPrimary} />
        </Press>
        <View style={[styles.dockDivider, { backgroundColor: designColors.onPrimary }]} />
        <Press
          style={styles.dockButton}
          onPress={() => void startTextNote()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Nova nota de texto"
        >
          <Icon name="doc" size={18} color={designColors.onPrimary} />
        </Press>
      </View>

      <NotebookPicker
        visible={notebookPickerOpen}
        notebooks={shownNotebooks}
        currentId={scopeNotebook?.id}
        recentSelected={!scopeNotebook}
        title="Cadernos"
        onClose={() => setNotebookPickerOpen(false)}
        onSelectRecent={() => selectScope(null)}
        onManage={() => {
          setNotebookPickerOpen(false);
          push('/notebooks');
        }}
        onSelect={selectScope}
      />

      {activityOpen ? (
        <ActivityCenter visible onClose={() => setActivityOpen(false)} />
      ) : null}

      <NoteOrderSheet
        visible={orderOpen}
        order={noteOrder}
        onChange={(next) => void setNoteOrder(next)}
        onClose={() => setOrderOpen(false)}
      />

      <NoteActionsSheet
        recording={actionsNote}
        properties={actionsProps}
        anchor={actionsAnchor}
        onClose={closeActions}
        onShare={shareActions}
        onArchive={archiveActions}
        onDelete={deleteActions}
      />
    </Screen>
  );
}

function NoteSeparator() {
  const styles = useThemedStyles(baseStyles);
  return <View style={styles.separator} />;
}

/** Esqueleto da lista: o app abre antes do SQLite terminar de ler. */
function NoteListSkeleton() {
  const styles = useThemedStyles(baseStyles);
  const colors = useDesign();

  return (
    <View
      style={styles.skeleton}
      testID="home-loading"
      pointerEvents="none"
      accessibilityLabel="Carregando notas"
    >
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <View
          key={index}
          style={[
            styles.skeletonCard,
            { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
          ]}
        >
          <View style={[styles.skeletonTitle, { backgroundColor: colors.line }]} />
          <View style={[styles.skeletonSub, { backgroundColor: colors.line }]} />
        </View>
      ))}
    </View>
  );
}

const baseStyles = defineStyles({
  screen: { paddingHorizontal: 0 },
  list: { padding: designSpace.s8, paddingBottom: 110 },
  separator: { height: designSpace.s6 },
  more: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: designSpace.s2,
    paddingVertical: designSpace.s8,
  },
  moreText: { fontSize: fontSize.sm, fontWeight: '600' },
  skeleton: { padding: designSpace.s8, gap: designSpace.s6 },
  skeletonCard: {
    borderWidth: 1,
    borderRadius: designRadius.surface,
    padding: designSpace.s8,
    gap: designSpace.s8,
  },
  skeletonTitle: { width: '55%', height: 12, borderRadius: 3 },
  skeletonSub: { width: '82%', height: 10, borderRadius: 3, opacity: 0.7 },
  swipeAction: {
    width: 88,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
  },
  swipeLabel: { color: baseColors.onAccent, fontSize: fontSize.xs, fontWeight: '700' },
  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.sm,
    marginBottom: spacing.sm,
    backgroundColor: baseColors.warningSoft,
    borderRadius: radius.sm,
    padding: spacing.sm,
  },
  alertText: { flex: 1, fontSize: designType.body.size, fontWeight: '500' },
  empty: { alignItems: 'center', gap: designSpace.s8, paddingTop: designSpace.s32 },
  emptyAction: { alignSelf: 'center', marginTop: designSpace.s4 },
  emptyTitle: {
    color: baseColors.text,
    fontSize: designType.title.size,
    fontWeight: '600',
    letterSpacing: -0.085,
  },
  // Pilula de captura: 123x46, 60% maior que a anterior (77x29).
  dock: {
    position: 'absolute',
    right: designSpace.s16,
    width: 123,
    height: 46,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 10,
  },
  dockButton: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockDivider: {
    width: 1,
    height: 19,
    opacity: 0.3,
    flexShrink: 0,
  },
});
