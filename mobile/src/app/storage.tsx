import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { back, push } from '@/services/appNavigation';
import { useCallback, useMemo, useRef, useState, useEffect } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/AppText';
import { Press } from '@/components/Press';
import { Screen } from '@/components/Screen';
import { formatBytes } from '@/core/format';
import type {
  NoteStorageUsage,
  StorageCategoryId,
  StorageReport,
} from '@/core/storage';
import { clearAllStorageCaches, scanStorage } from '@/services/storageScan';
import { useLibrary } from '@/state/LibraryContext';
import {
  designChip,
  designControl,
  designFocus,
  designFont,
  designIcon,
  designRadius,
  designRow,
  designSpace,
  designType,
} from '@/theme/design';
import { Icon } from '@/ui/icons';
import { Meter } from '@/ui/Meter';
import { useDesign } from '@/ui/useDesign';

const CATEGORY_META: Record<StorageCategoryId, { label: string }> = {
  audio: { label: 'Áudio' },
  images: { label: 'Imagens' },
  'models-transcription': { label: 'Modelos de transcrição' },
  'models-analysis': { label: 'Modelos de análise' },
  cache: { label: 'Cache' },
  database: { label: 'Banco de dados' },
  other: { label: 'Outros' },
};

const NOTE_PREVIEW = 20;

function categoryBytes(report: StorageReport, id: StorageCategoryId): number {
  return report.categories.find((category) => category.id === id)?.bytes ?? 0;
}

type ActionVariant = 'primary' | 'secondary' | 'danger';

interface ActionButtonProps {
  label: string;
  onPress: () => void;
  variant?: ActionVariant;
  disabled?: boolean;
  loading?: boolean;
}

/** Botao da casa: primaria preenchida, secundaria hairline, danger so no destrutivo. */
function ActionButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
}: ActionButtonProps) {
  const colors = useDesign();
  const isDisabled = disabled || loading;

  const background = isDisabled
    ? variant === 'primary'
      ? colors.primarySoft
      : 'transparent'
    : variant === 'primary'
      ? colors.primary
      : variant === 'secondary'
        ? colors.surfaceAlt
        : 'transparent';
  const border = isDisabled
    ? colors.line
    : variant === 'primary'
      ? colors.primary
      : variant === 'secondary'
        ? colors.line
        : colors.danger;
  const text = isDisabled
    ? colors.textMuted
    : variant === 'primary'
      ? colors.onPrimary
      : variant === 'danger'
        ? colors.danger
        : colors.text;

  return (
    <Press
      style={[
        styles.button,
        {
          backgroundColor: background,
          borderColor: border,
        },
      ]}
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
    >
      {loading ? (
        <View style={styles.buttonRow}>
          <ActivityIndicator size="small" color={text} />
          <Text style={[styles.buttonLabel, { color: text }]}>{label}</Text>
        </View>
      ) : (
        <Text style={[styles.buttonLabel, { color: text }]}>{label}</Text>
      )}
    </Press>
  );
}

function CategoryChip({ label, value }: { label: string; value: string }) {
  const colors = useDesign();

  return (
    <View style={[styles.chip, { borderColor: colors.line }]}>
      <View style={[styles.chipDot, { backgroundColor: colors.textMuted }]} />
      <Text style={[styles.chipLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.chipValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

function Row({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const colors = useDesign();

  return (
    <View
      style={[
        styles.row,
        last && styles.rowLast,
        { borderBottomColor: colors.line },
      ]}
    >
      <Text style={[styles.rowLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: colors.text }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function Badge({ children, tone }: { children: string; tone: 'muted' | 'warning' }) {
  const colors = useDesign();
  const color = tone === 'warning' ? colors.warning : colors.line;

  return (
    <View style={[styles.badge, { borderColor: color }]}>
      <Text
        style={[
          styles.badgeText,
          { color: tone === 'warning' ? colors.warning : colors.textMuted },
        ]}
      >
        {children}
      </Text>
    </View>
  );
}

function NoteRow({
  note,
  busy,
  last,
  onFree,
}: {
  note: NoteStorageUsage;
  busy: boolean;
  last: boolean;
  onFree(): void;
}) {
  const colors = useDesign();

  const parts: string[] = [];
  if (note.audioBytes > 0) parts.push(`Áudio ${formatBytes(note.audioBytes)}`);
  if (note.imageBytes > 0) parts.push(`Imagens ${formatBytes(note.imageBytes)}`);
  if (note.otherBytes > 0) parts.push(`Outros ${formatBytes(note.otherBytes)}`);

  return (
    <View
      style={[
        styles.noteRow,
        last && styles.rowLast,
        { borderBottomColor: colors.line },
      ]}
    >
      <View style={styles.noteMain}>
        <View style={styles.noteTitleRow}>
          <Text style={[styles.noteTitle, { color: colors.text }]} numberOfLines={1}>
            {note.title}
          </Text>
          {note.archived ? <Badge tone="muted">Arquivada</Badge> : null}
          {!note.synced ? <Badge tone="warning">Só no aparelho</Badge> : null}
        </View>
        <Text style={[styles.noteMeta, { color: colors.textMuted }]}>
          {parts.join(' · ')}
        </Text>
      </View>
      {note.canFreeAudio ? (
        <Press
          style={[
            styles.rowAction,
            { borderColor: busy ? colors.line : colors.danger },
          ]}
          onPress={onFree}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`Liberar áudio de ${note.title}`}
        >
          <Text
            style={[
              styles.rowActionText,
              { color: busy ? colors.textMuted : colors.danger },
            ]}
          >
            Liberar áudio
          </Text>
        </Press>
      ) : null}
    </View>
  );
}

export default function StorageScreen() {
  const colors = useDesign();

  const { recordings, freeSyncedAudio, freeAudioForNote } = useLibrary();
  const [report, setReport] = useState<StorageReport | null>(null);
  const [scanning, setScanning] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scanIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const scanId = scanIdRef.current + 1;
    scanIdRef.current = scanId;
    setScanning(true);
    setError(null);
    try {
      const next = await scanStorage(recordings);
      if (scanId === scanIdRef.current) setReport(next);
    } catch {
      if (scanId === scanIdRef.current) {
        setError('Não foi possível ler o armazenamento do aparelho.');
      }
    } finally {
      if (scanId === scanIdRef.current) {
        setScanning(false);
        setLoaded(true);
      }
    }
  }, [recordings]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  useEffect(() => {
    if (loaded) return undefined;
    // Teto para o esqueleto de carregamento: se a varredura demorar (ou falhar
    // sem preencher o relatorio), a tela mostra o erro em vez de girar para
    // sempre. O relatorio continua chegando quando terminar.
    const timer = setTimeout(() => {
      setLoaded(true);
    }, 3000);
    return () => clearTimeout(timer);
  }, [loaded]);

  const notes = useMemo(() => report?.notes ?? [], [report]);
  const visibleNotes = useMemo(
    () => (showAll ? notes : notes.slice(0, NOTE_PREVIEW)),
    [notes, showAll],
  );

  const cacheBytes = report
    ? report.caches.reduce((sum, cache) => sum + cache.bytes, 0)
    : 0;
  const modelBytes = report
    ? report.models.transcriptionBytes + report.models.analysisBytes
    : 0;
  const meterValue =
    report && report.totalBytes !== null && report.freeBytes !== null
      ? report.totalBytes - report.freeBytes
      : 0;
  const meterMax = report && report.totalBytes !== null ? report.totalBytes : 0;

  const handleFreeAll = () => {
    if (!report || report.syncedWithAudio === 0) return;
    const audioBytes = categoryBytes(report, 'audio');
    Alert.alert(
      'Liberar áudio',
      `Remove o áudio local de ${report.syncedWithAudio} nota(s) já sincronizada(s), cerca de ${formatBytes(audioBytes)}. Imagens, transcrições e o áudio no servidor continuam intactos.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Liberar',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            void freeSyncedAudio()
              .then((result) => {
                if (result.notes > 0) {
                  Alert.alert(
                    'Espaço liberado',
                    `${result.notes} nota(s), ${formatBytes(result.bytes)} liberados.`,
                  );
                }
              })
              .catch(() => {
                Alert.alert('Não foi possível liberar', 'Tente novamente.');
              })
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };

  const handleFreeNote = (note: NoteStorageUsage) => {
    Alert.alert(
      'Liberar áudio',
      `Remove o áudio local de “${note.title}” (${formatBytes(note.audioBytes)}). Imagens e transcrição ficam. O áudio continua no servidor.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Liberar',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            void freeAudioForNote(note.id)
              .then((bytes) => {
                if (bytes > 0) {
                  Alert.alert('Espaço liberado', `${formatBytes(bytes)} liberados.`);
                }
              })
              .catch(() => {
                Alert.alert('Não foi possível liberar', 'Tente novamente.');
              })
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };

  const handleClearCache = () => {
    if (!report || cacheBytes === 0) return;
    Alert.alert(
      'Limpar cache',
      `Remove ${formatBytes(cacheBytes)} de caches regeneráveis, como anexos baixados e WAV temporário. Modelos, notas e banco de dados ficam. Imagens do servidor podem precisar baixar de novo.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Limpar',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            try {
              const freed = clearAllStorageCaches();
              Alert.alert('Cache limpo', `${formatBytes(freed)} liberados.`);
              void refresh();
            } catch {
              Alert.alert('Não foi possível limpar', 'Tente novamente.');
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  return (
    <Screen>
      <View style={[styles.header, { borderBottomColor: colors.line }]}>
        <Press
          onPress={() => back()}
          style={[styles.iconButton, styles.backButton]}
          accessibilityLabel="Voltar"
          accessibilityRole="button"
        >
          <Icon name="back" size={designIcon.lg} color={colors.text} />
        </Press>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Armazenamento</Text>
        <Press
          onPress={() => void refresh()}
          style={styles.iconButton}
          accessibilityLabel="Atualizar"
          accessibilityRole="button"
        >
          {scanning ? (
            <ActivityIndicator size="small" color={colors.textMuted} />
          ) : (
            <Icon name="sync" size={designIcon.lg} color={colors.text} />
          )}
        </Press>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={scanning}
            onRefresh={() => void refresh()}
            tintColor={colors.textMuted}
            progressBackgroundColor={colors.surface}
          />
        }
      >
        {!report && !loaded ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.textMuted} />
          </View>
        ) : null}

        {error ? (
          <View
            style={[
              styles.card,
              styles.errorCard,
              { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
            ]}
          >
            <Text style={[styles.error, { color: colors.danger }]}>{error}</Text>
            <ActionButton
              label="Tentar de novo"
              variant="secondary"
              onPress={() => void refresh()}
            />
          </View>
        ) : null}

        {report ? (
          <>
            <View
              style={[
                styles.card,
                styles.summaryCard,
                { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
              ]}
            >
              <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>
                Armazenamento do app
              </Text>
              <Text style={[styles.summaryValue, { color: colors.text }]}>
                {formatBytes(report.appBytes)}
              </Text>
              {report.freeBytes !== null ? (
                <Text style={[styles.summaryHint, { color: colors.textMuted }]}>
                  {formatBytes(report.freeBytes)} livres
                  {report.totalBytes !== null ? ` de ${formatBytes(report.totalBytes)}` : ''} no aparelho
                </Text>
              ) : null}
              {report.totalBytes !== null && report.freeBytes !== null ? (
                <Meter value={meterValue} max={meterMax} showValue={false} />
              ) : null}
              <View style={styles.legend}>
                {report.categories
                  .filter((category) => category.bytes > 0)
                  .map((category) => (
                    <CategoryChip
                      key={category.id}
                      label={CATEGORY_META[category.id].label}
                      value={formatBytes(category.bytes)}
                    />
                  ))}
              </View>
            </View>

            {report.lowSpace ? (
              <View
                style={[
                  styles.warning,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.warning },
                ]}
              >
                <Icon name="alert" size={designIcon.md} color={colors.warning} />
                <Text style={[styles.warningText, { color: colors.text }]}>
                  Espaço livre baixo no aparelho. Libere áudio ou cache para continuar gravando.
                </Text>
              </View>
            ) : null}

            <View style={styles.metrics}>
              <View
                style={[
                  styles.metric,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
                ]}
              >
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>Notas</Text>
                <Text style={[styles.metricValue, { color: colors.text }]}>{report.noteCount}</Text>
              </View>
              <View
                style={[
                  styles.metric,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
                ]}
              >
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>Com áudio</Text>
                <Text style={[styles.metricValue, { color: colors.text }]}>{report.withAudio}</Text>
              </View>
              <View
                style={[
                  styles.metric,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
                ]}
              >
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>
                  Podem liberar
                </Text>
                <Text style={[styles.metricValue, { color: colors.text }]}>
                  {report.syncedWithAudio}
                </Text>
              </View>
              <View
                style={[
                  styles.metric,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
                ]}
              >
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>
                  Só no aparelho
                </Text>
                <Text style={[styles.metricValue, { color: colors.text }]}>
                  {report.protectedNotes}
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.card,
                { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
              ]}
            >
              <Row label="Áudio" value={formatBytes(categoryBytes(report, 'audio'))} />
              <Row label="Imagens" value={formatBytes(categoryBytes(report, 'images'))} />
              <Row label="Banco de dados" value={formatBytes(categoryBytes(report, 'database'))} />
              <Row
                label="Outros arquivos"
                value={formatBytes(categoryBytes(report, 'other'))}
                last
              />
            </View>

            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Cache</Text>
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
              ]}
            >
              {report.caches.map((cache, index) => (
                <Row
                  key={cache.id}
                  label={cache.label}
                  value={formatBytes(cache.bytes)}
                  last={index === report.caches.length - 1}
                />
              ))}
            </View>

            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Modelos</Text>
            <Press
              onPress={() => push('/transcription')}
              accessibilityRole="button"
              style={[
                styles.card,
                styles.linkCard,
                { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
              ]}
            >
              <View style={styles.linkText}>
                <Text style={[styles.linkTitle, { color: colors.text }]}>
                  Gerenciar modelos
                </Text>
                <Text style={[styles.linkHint, { color: colors.textMuted }]}>
                  Transcrição {formatBytes(report.models.transcriptionBytes)} · Análise{' '}
                  {formatBytes(report.models.analysisBytes)}
                </Text>
              </View>
              <Icon name="forward" size={designIcon.md} color={colors.textMuted} />
            </Press>

            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Ações</Text>
            <View style={styles.actions}>
              <ActionButton
                label={
                  report.syncedWithAudio > 0
                    ? `Liberar áudio sincronizado (${report.syncedWithAudio})`
                    : 'Nenhum áudio sincronizado'
                }
                onPress={handleFreeAll}
                disabled={report.syncedWithAudio === 0 || busy}
                loading={busy}
              />
              <ActionButton
                label={cacheBytes > 0 ? `Limpar cache (${formatBytes(cacheBytes)})` : 'Sem cache'}
                variant="secondary"
                onPress={handleClearCache}
                disabled={cacheBytes === 0 || busy}
              />
            </View>

            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              Notas com arquivos locais
            </Text>
            {notes.length === 0 ? (
              <Text style={[styles.hint, { color: colors.textMuted }]}>
                Nenhuma nota com áudio ou imagem local. O texto das notas fica no banco de dados.
              </Text>
            ) : (
              <View
                style={[
                  styles.card,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
                ]}
              >
                {visibleNotes.map((note, index) => (
                  <NoteRow
                    key={note.id}
                    note={note}
                    busy={busy}
                    last={index === visibleNotes.length - 1}
                    onFree={() => handleFreeNote(note)}
                  />
                ))}
              </View>
            )}

            {notes.length > NOTE_PREVIEW ? (
              <Press
                onPress={() => setShowAll((value) => !value)}
                style={styles.showAll}
                accessibilityRole="button"
                accessibilityLabel={showAll ? 'Mostrar menos' : `Mostrar todas (${notes.length})`}
              >
                <Text style={[styles.showAllText, { color: colors.primary }]}>
                  {showAll ? 'Mostrar menos' : `Mostrar todas (${notes.length})`}
                </Text>
                <Ionicons
                  name={showAll ? 'chevron-up' : 'chevron-down'}
                  size={designIcon.sm}
                  color={colors.primary}
                />
              </Press>
            ) : null}

            <Text style={[styles.hint, { color: colors.textMuted }]}>
              Liberar áudio remove apenas os arquivos de áudio das notas já sincronizadas. Imagens,
              transcrições e o áudio no servidor continuam intactos. Modelos: {formatBytes(modelBytes)}.
            </Text>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    height: designRow.touch,
    paddingHorizontal: designSpace.s16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconButton: {
    width: designRow.touch,
    height: designRow.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButton: { marginStart: -designSpace.s12 },
  headerTitle: {
    flex: 1,
    fontFamily: designFont.semibold,
    fontSize: designType.title.size,
    lineHeight: Math.round(designType.title.size * designType.title.lineHeight),
    letterSpacing: designType.title.letterSpacing,
    fontWeight: 'normal',
    textAlign: 'center',
  },
  content: {
    paddingHorizontal: designSpace.s16,
    paddingBottom: designSpace.s16,
    gap: designSpace.s8,
  },
  center: { paddingVertical: designSpace.s32, alignItems: 'center' },

  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: designRadius.surface,
    paddingHorizontal: designSpace.s12,
  },
  errorCard: { paddingVertical: designSpace.s12, gap: designSpace.s8 },
  summaryCard: { paddingVertical: designSpace.s12, gap: designSpace.s6 },
  summaryLabel: {
    fontFamily: designFont.regular,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
  },
  summaryValue: {
    fontFamily: designFont.semibold,
    fontSize: designType.display.size,
    lineHeight: Math.round(designType.display.size * designType.display.lineHeight),
    letterSpacing: designType.display.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  summaryHint: {
    fontFamily: designFont.regular,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
  },

  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: designSpace.s6,
    marginTop: designSpace.s4,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s4,
    height: designChip.height,
    paddingHorizontal: designControl.padSm,
    borderRadius: designChip.radius,
    borderWidth: designFocus.width,
  },
  chipDot: { width: 5, height: 5, borderRadius: 2.5 },
  chipLabel: {
    fontFamily: designFont.regular,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
  },
  chipValue: {
    fontFamily: designFont.monoStack,
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
    fontVariant: ['tabular-nums'],
  },

  warning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s8,
    borderRadius: designRadius.surface,
    borderWidth: StyleSheet.hairlineWidth,
    padding: designSpace.s12,
  },
  warningText: {
    flex: 1,
    fontFamily: designFont.regular,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
  },

  metrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: designSpace.s8,
  },
  metric: {
    flexBasis: '47%',
    flexGrow: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: designRadius.surface,
    padding: designSpace.s12,
    gap: designSpace.s2,
  },
  metricLabel: {
    fontFamily: designFont.regular,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
  },
  metricValue: {
    fontFamily: designFont.semibold,
    fontSize: 22,
    lineHeight: 26,
    letterSpacing: designType.display.letterSpacing,
    fontVariant: ['tabular-nums'],
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: designSpace.s12,
    minHeight: designRow.touch,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLast: { borderBottomWidth: 0 },
  rowLabel: {
    fontFamily: designFont.regular,
    fontSize: 11,
    lineHeight: 15,
  },
  rowValue: {
    flexShrink: 1,
    fontFamily: designFont.monoStack,
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },

  sectionLabel: {
    fontFamily: designFont.regular,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
    marginTop: designSpace.s8,
  },

  linkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s12,
    minHeight: designRow.touch,
  },
  linkText: { flex: 1, gap: designSpace.s2, paddingVertical: designSpace.s8 },
  linkTitle: {
    fontFamily: designFont.semibold,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
  },
  linkHint: {
    fontFamily: designFont.monoStack,
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
    fontVariant: ['tabular-nums'],
  },

  actions: { gap: designSpace.s8 },
  button: {
    height: designRow.touch,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: designControl.padLg,
    borderRadius: designRadius.control,
    borderWidth: designFocus.width,
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: designSpace.s6,
  },
  buttonLabel: {
    fontFamily: designFont.semibold,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
  },

  noteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s12,
    minHeight: designRow.touch,
    paddingVertical: designSpace.s6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  noteMain: { flex: 1, gap: designSpace.s2 },
  noteTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s4,
    flexWrap: 'wrap',
  },
  noteTitle: {
    flexShrink: 1,
    fontFamily: designFont.semibold,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
  },
  noteMeta: {
    fontFamily: designFont.monoStack,
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  badge: {
    height: designChip.small,
    justifyContent: 'center',
    paddingHorizontal: designSpace.s6,
    borderRadius: designChip.radius,
    borderWidth: designFocus.width,
  },
  badgeText: {
    fontFamily: designFont.regular,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
  },
  rowAction: {
    height: designControl.lg,
    justifyContent: 'center',
    paddingHorizontal: designControl.padMd,
    borderRadius: designRadius.control,
    borderWidth: designFocus.width,
  },
  rowActionText: {
    fontFamily: designFont.semibold,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
  },

  showAll: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: designSpace.s4,
    minHeight: designRow.touch,
  },
  showAllText: {
    fontFamily: designFont.semibold,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
  },

  hint: {
    fontFamily: designFont.regular,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
  },
  error: {
    fontFamily: designFont.regular,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
  },
});
