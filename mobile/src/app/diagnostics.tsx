import { File, Paths } from 'expo-file-system';
import * as Legacy from 'expo-file-system/legacy';
import Constants from 'expo-constants';
import { useFocusEffect } from 'expo-router';
import { back } from '@/services/appNavigation';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Text } from '@/components/AppText';
import { Press } from '@/components/Press';
import { Screen } from '@/components/Screen';
import {
  summarizeAnalysisRuns,
  type AnalysisRun,
  type AnalysisRunSummary,
} from '@/core/analysisRuns';
import { DyariumApi, type FetchLike, type ServerAnalysisRunsSummary } from '@/core/api';
import { formatBytes, formatDuration } from '@/core/format';
import { buildMetricsReport, type AnalysisFact } from '@/core/metrics';
import { buildMetricsSnapshot } from '@/core/metricsSnapshot';
import { installedAnalysisModels } from '@/services/analysisModels';
import { downloadUpdate, restartWithUpdate, runningUpdate, shortUpdateId, updatesEnabled } from '@/services/updates';
import { lastVaultFailure } from '@/services/driveVault';
import { vaultErrorDetail } from '@/core/vaultError';
import {
  listAnalysisRuns,
  listCachedAnalyses,
  type CachedAnalysis,
} from '@/services/db';
import { scanImageBytes } from '@/services/storageScan';
import {
  diagnosticsConfigured,
  diagnosticsEnabled,
  readDiagnosticsEnabled,
  setDiagnosticsEnabled,
} from '@/services/diagnostics';
import { installedModels } from '@/services/transcriptionModels';
import { useLibrary } from '@/state/LibraryContext';
import { useSettings } from '@/state/SettingsContext';
import {
  designControl,
  designFont,
  designFocus,
  designIcon,
  designMeter,
  designRadius,
  designRow,
  designSpace,
  designType,
} from '@/theme/design';
import { Icon } from '@/ui/icons';
import { Meter } from '@/ui/Meter';
import { useDesign } from '@/ui/useDesign';

const doFetch = globalThis.fetch as unknown as FetchLike;
const ANALYSIS_DAYS = 30;

/** Superficie do sistema: `surface-alt`, hairline de 1px, raio 7. */
function Panel({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useDesign();

  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Rotulo de secao: 10, caixa alta, muted. */
function SectionLabel({ children }: { children: string }) {
  const colors = useDesign();

  return (
    <Text style={[styles.sectionLabel, { color: colors.textMuted }]} numberOfLines={1}>
      {children}
    </Text>
  );
}

function Row({
  label,
  value,
  mono = true,
  last = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
  last?: boolean;
}) {
  const colors = useDesign();

  return (
    <View
      style={[styles.row, last && styles.rowLast, { borderBottomColor: colors.line }]}
    >
      <Text style={[styles.rowLabel, { color: colors.textMuted }]} numberOfLines={1}>
        {label}
      </Text>
      <Text
        style={
          mono
            ? [styles.rowValue, { color: colors.text }]
            : [styles.rowValueText, { color: colors.text }]
        }
      >
        {value}
      </Text>
    </View>
  );
}

/** Contagem como numero de exibicao, rotulo de 10 em caixa alta. */
function Metric({ label, value }: { label: string; value: string }) {
  const colors = useDesign();

  return (
    <View style={styles.metric}>
      <Text style={[styles.metricLabel, { color: colors.textMuted }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.metricValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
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

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function toFacts(items: CachedAnalysis[]): AnalysisFact[] {
  return items.map((item) => ({
    entryId: item.entryId,
    origin: item.origin ?? 'server',
    contentHash: item.contentHash,
    model: item.analysis.model,
    sentiment: item.analysis.sentiment,
    sentimentLabel: item.analysis.sentiment_label,
    emotions: item.analysis.emotions,
    themes: (item.analysis.themes ?? []).map((theme) => theme.name),
    people: item.analysis.people ?? undefined,
    places: item.analysis.places ?? undefined,
  }));
}

function SummaryCard({ summary }: { summary: AnalysisRunSummary }) {
  const colors = useDesign();
  const healthy = summary.runs > 0 && summary.successRate >= 0.8;
  const tone =
    summary.runs === 0 ? colors.textMuted : healthy ? colors.success : colors.warning;

  return (
    <Panel>
      <SectionLabel>Saúde da análise</SectionLabel>
      <View style={styles.meterRow}>
        <Meter value={summary.successRate * 100} max={100} showValue={false} />
        <Text style={[styles.meterValue, { color: colors.text }]}>
          {percent(summary.successRate)}
        </Text>
      </View>
      <Text style={[styles.health, { color: tone }]}>
        {summary.runs === 0
          ? 'Sem execuções registradas.'
          : `${percent(summary.successRate)} de sucesso em ${summary.runs} execuções nos últimos ${ANALYSIS_DAYS} dias.`}
      </Text>
      <Row label="Sucesso" value={percent(summary.successRate)} />
      <Row label="Simplificadas" value={percent(summary.simplifiedRate)} />
      <Row label="Tempo médio" value={formatDuration(summary.avgDurationMs)} />
      <Row label="Tokens/s" value={summary.tokensPerSecond.toFixed(1)} />
      <Row
        label="Bateria por análise"
        value={
          summary.avgBatteryDeltaPct === null
            ? 'sem medição'
            : `${summary.avgBatteryDeltaPct.toFixed(1)}%`
        }
        last
      />
    </Panel>
  );
}

function ModelsCard({ summary }: { summary: AnalysisRunSummary }) {
  const colors = useDesign();

  if (summary.models.length === 0) return null;
  return (
    <Panel>
      <SectionLabel>Por modelo</SectionLabel>
      {summary.models.map((model, index) => (
        <View
          key={`${model.runtime}-${model.provider}-${model.model}`}
          style={[
            styles.modelRow,
            index === summary.models.length - 1 && styles.rowLast,
            { borderBottomColor: colors.line },
          ]}
        >
          <View style={styles.modelMain}>
            <Text style={[styles.modelName, { color: colors.text }]} numberOfLines={1}>
              {model.model}
            </Text>
            <Text style={[styles.modelMeta, { color: colors.textMuted }]}>{model.runtime === 'local' ? 'aparelho' : model.runtime === 'online' ? 'online' : 'servidor'} · {model.provider} ·{' '}
              {model.runs} execuções
            </Text>
          </View>
          <View style={styles.modelStats}>
            <Text style={[styles.modelValue, { color: colors.text }]}>
              {percent(model.successRate)}
            </Text>
            <Text style={[styles.modelMeta, { color: colors.textMuted }]}>
              {formatDuration(model.avgDurationMs)} · {model.tokensPerSecond.toFixed(1)} tok/s
            </Text>
          </View>
        </View>
      ))}
    </Panel>
  );
}

function ServerCard({
  summary,
  configured,
}: {
  summary: ServerAnalysisRunsSummary | null;
  configured: boolean;
}) {
  const colors = useDesign();

  if (!summary) {
    return (
      <Panel>
        <SectionLabel>Servidor</SectionLabel>
        <Text style={[styles.muted, { color: colors.textMuted }]}>
          {configured
            ? 'Não foi possível ler o diagnóstico do servidor agora.'
            : 'Configure o servidor para ver as execuções do worker.'}
        </Text>
      </Panel>
    );
  }
  return (
    <Panel>
      <SectionLabel>Servidor</SectionLabel>
      <Row label="Execuções" value={String(summary.totals.runs)} />
      <Row label="Sucesso" value={percent(summary.totals.success_rate)} />
      <Row label="Simplificadas" value={percent(summary.totals.simplified_rate)} />
      <Row label="Tempo médio" value={formatDuration(summary.totals.avg_duration_ms)} />
      <Row
        label="Tokens/s"
        value={summary.totals.tokens_per_second.toFixed(1)}
        last={summary.models.length === 0}
      />
      {summary.models.length > 0 ? (
        <View style={styles.serverModels}>
          {summary.models.map((model) => (
            <Text
              key={`${model.runtime}-${model.provider}-${model.model}`}
              style={[styles.modelMeta, { color: colors.textMuted }]}
            >
              {model.model} · {percent(model.success_rate)} · {model.runs} execuções
            </Text>
          ))}
        </View>
      ) : null}
    </Panel>
  );
}

export default function DiagnosticsScreen() {
  const colors = useDesign();

  const { recordings } = useLibrary();
  const { config, analysisLowPower } = useSettings();
  const [runs, setRuns] = useState<AnalysisRun[]>([]);
  const [analyses, setAnalyses] = useState<CachedAnalysis[]>([]);
  const [server, setServer] = useState<ServerAnalysisRunsSummary | null>(null);
  const [since, setSince] = useState(0);
  const [analysisModels, setAnalysisModels] = useState<ReturnType<typeof installedAnalysisModels>>([]);
  const [transcriptionBytes, setTranscriptionBytes] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [diagnosticsOn, setDiagnosticsOn] = useState(() => diagnosticsEnabled());
  const [update, setUpdate] = useState(() => runningUpdate());
  const [vault, setVault] = useState(() => vaultErrorDetail(lastVaultFailure()));
  const [updateCheck, setUpdateCheck] = useState<'idle' | 'checking' | 'ready' | 'none' | 'error'>(
    'idle',
  );

  useEffect(() => {
    void readDiagnosticsEnabled().then(setDiagnosticsOn);
  }, []);

  const toggleDiagnostics = useCallback(async (next: boolean) => {
    setDiagnosticsOn(next);
    await setDiagnosticsEnabled(next);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setSince(Date.now() - ANALYSIS_DAYS * 24 * 60 * 60 * 1000);
    try {
      const [localRuns, cached] = await Promise.all([
        listAnalysisRuns(),
        listCachedAnalyses().catch(() => []),
      ]);
      setRuns(localRuns);
      setAnalyses(cached);
      setAnalysisModels(installedAnalysisModels());
      setTranscriptionBytes(installedModels().reduce((sum, model) => sum + model.bytes, 0));
      if (config) {
        try {
          const api = new DyariumApi(config, doFetch);
          setServer(await api.analysisRunsSummary(ANALYSIS_DAYS));
        } catch {
          setServer(null);
        }
      } else {
        setServer(null);
      }
    } catch {
      setError('Não foi possível ler o diagnóstico local.');
    } finally {
      setLoading(false);
    }
  }, [config]);

  useFocusEffect(
    useCallback(() => {
      void load();
      setVault(vaultErrorDetail(lastVaultFailure()));
    }, [load]),
  );

  const local = useMemo(
    () => summarizeAnalysisRuns(runs, since > 0 ? since : undefined),
    [runs, since],
  );
  const facts = useMemo(() => toFacts(analyses), [analyses]);
  const coverage = useMemo(
    () => buildMetricsReport({ recordings, analyses: facts }).windows['30d'].analysis,
    [recordings, facts],
  );
  const analysisBytes = analysisModels.reduce((sum, model) => sum + model.bytes, 0);

  const checkUpdates = useCallback(async () => {
    setUpdateCheck('checking');
    const outcome = await downloadUpdate();
    setUpdate(() => runningUpdate());
    setUpdateCheck(outcome);
  }, []);

  const exportJson = useCallback(async () => {
    setExporting(true);
    try {
      const now = new Date();
      const document = {
        generated_at: now.toISOString(),
        diagnostics: {
          local: summarizeAnalysisRuns(runs, now.getTime() - ANALYSIS_DAYS * 24 * 60 * 60 * 1000),
          server,
        },
        snapshot: buildMetricsSnapshot(
          recordings,
          now,
          toFacts(analyses),
          scanImageBytes(recordings),
        ),
      };
      const name = `dyarium-metricas-${now.toISOString().replace(/[:.]/g, '-')}.json`;
      const file = new File(Paths.cache, name);
      await Legacy.writeAsStringAsync(file.uri, JSON.stringify(document, null, 2));
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Exportar', 'Compartilhamento indisponível neste aparelho.');
        return;
      }
      await Sharing.shareAsync(file.uri, {
        mimeType: 'application/json',
        dialogTitle: 'Exportar métricas',
      });
    } catch {
      Alert.alert('Exportar', 'Não foi possível gerar o arquivo de métricas.');
    } finally {
      setExporting(false);
    }
  }, [analyses, recordings, runs, server]);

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
        <Text style={[styles.headerTitle, { color: colors.text }]}>Diagnóstico</Text>
        <Press
          onPress={() => void load()}
          style={styles.iconButton}
          accessibilityLabel="Atualizar"
          accessibilityRole="button"
        >
          {loading ? (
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
            refreshing={loading && runs.length > 0}
            onRefresh={load}
            tintColor={colors.textMuted}
            progressBackgroundColor={colors.surface}
          />
        }
      >
        {error ? (
          <Panel>
            <Text style={[styles.error, { color: colors.danger }]}>{error}</Text>
          </Panel>
        ) : null}

        <Panel>
          <View style={styles.switchRow}>
            <View style={styles.switchText}>
              <SectionLabel>Enviar diagnóstico</SectionLabel>
              {!diagnosticsConfigured() ? (
                <Text style={[styles.muted, { color: colors.textMuted }]}>Sem destino</Text>
              ) : null}
            </View>
            <Switch
              value={diagnosticsOn}
              onValueChange={(next) => void toggleDiagnostics(next)}
              trackColor={{ false: colors.surfaceRaised, true: colors.success }}
              thumbColor={colors.text}
              accessibilityRole="switch"
              accessibilityLabel="Enviar diagnóstico"
              accessibilityState={{ checked: diagnosticsOn }}
            />
          </View>
        </Panel>

        <Panel>
          <SectionLabel>Atualização</SectionLabel>
          <Row label="Versão" value={String(Constants.expoConfig?.version ?? '—')} />
          <Row label="Canal" value={update.channel ?? 'local'} />
          <Row
            label="Bundle"
            value={`${shortUpdateId(update.id)}${update.embedded ? ' · embutido' : ''}`}
          />
          <Row label="Runtime" value={shortUpdateId(update.runtime)} />
          <Row label="Cofre" value={vault || 'ok'} mono={false} last />
          <ActionButton
            label={
              updateCheck === 'checking'
                ? 'Procurando...'
                : updateCheck === 'ready'
                  ? 'Pronta · reiniciar'
                  : updateCheck === 'none'
                    ? 'Sem novidade'
                    : updateCheck === 'error'
                      ? 'Falhou · tentar'
                      : 'Procurar atualização'
            }
            variant="secondary"
            loading={updateCheck === 'checking'}
            disabled={!updatesEnabled() || updateCheck === 'checking'}
            onPress={() => {
              if (updateCheck === 'ready') void restartWithUpdate();
              else void checkUpdates();
            }}
          />
        </Panel>

        <SummaryCard summary={local} />
        <ModelsCard summary={local} />

        <Panel>
          <SectionLabel>Cobertura da análise</SectionLabel>
          <View style={styles.meterRow}>
            <Meter value={coverage.coverage * 100} max={100} showValue={false} />
            <Text style={[styles.meterValue, { color: colors.text }]}>
              {percent(coverage.coverage)}
            </Text>
          </View>
          <View style={styles.metrics}>
            <Metric
              label="Notas analisadas"
              value={`${coverage.notesAnalyzed} de ${coverage.notesWithContent} (${percent(coverage.coverage)})`}
            />
            <Metric label="Desatualizadas" value={String(coverage.stale)} />
            <Metric label="Simplificadas" value={String(coverage.simplified)} />
          </View>
        </Panel>

        <ServerCard summary={server} configured={Boolean(config)} />

        <Panel>
          <SectionLabel>Modelos no aparelho</SectionLabel>
          <Row label="Transcrição" value={formatBytes(transcriptionBytes)} />
          <Row label="Análise" value={formatBytes(analysisBytes)} />
          {analysisModels.map((model) => (
            <Row key={model.id} label={model.id} value={formatBytes(model.bytes)} />
          ))}
          <Row
            label="Modo menos CPU"
            value={analysisLowPower ? 'ligado' : 'desligado'}
            mono={false}
            last
          />
        </Panel>

        <Panel>
          <SectionLabel>Exportar</SectionLabel>
          <Text style={[styles.muted, { color: colors.textMuted }]}>
            Gera um JSON com o snapshot e o diagnóstico, sem texto, transcrição ou áudio.
          </Text>
          <ActionButton
            label={exporting ? 'Gerando...' : 'Exportar métricas em JSON'}
            variant="secondary"
            loading={exporting}
            disabled={exporting}
            onPress={() => void exportJson()}
          />
        </Panel>

        {loading && runs.length === 0 ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.textMuted} />
          </View>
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

  panel: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: designRadius.surface,
    paddingHorizontal: designSpace.s12,
    paddingVertical: designSpace.s12,
    gap: designSpace.s6,
  },
  sectionLabel: {
    fontFamily: designFont.regular,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
  },
  muted: {
    fontFamily: designFont.regular,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
    letterSpacing: designType.body.letterSpacing,
  },
  error: {
    fontFamily: designFont.regular,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
    letterSpacing: designType.body.letterSpacing,
  },
  health: {
    fontFamily: designFont.regular,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
    letterSpacing: designType.body.letterSpacing,
  },

  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: designSpace.s12,
    minHeight: designRow.dense,
  },
  switchText: { flex: 1, gap: designSpace.s2 },

  meterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designMeter.gap,
  },
  meterValue: {
    flexShrink: 0,
    fontFamily: designFont.monoStack,
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
    fontVariant: ['tabular-nums'],
  },

  metrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: designSpace.s8,
    marginTop: designSpace.s4,
  },
  metric: {
    flexBasis: '47%',
    flexGrow: 1,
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
    fontSize: designType.display.size,
    lineHeight: Math.round(designType.display.size * designType.display.lineHeight),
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
  rowValueText: {
    flexShrink: 1,
    fontFamily: designFont.regular,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
    letterSpacing: designType.body.letterSpacing,
    textAlign: 'right',
  },

  modelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s12,
    minHeight: designRow.touch,
    paddingVertical: designSpace.s6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modelMain: { flex: 1, gap: designSpace.s2 },
  modelName: {
    fontFamily: designFont.semibold,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
    letterSpacing: designType.body.letterSpacing,
  },
  modelMeta: {
    fontFamily: designFont.monoStack,
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  modelStats: { alignItems: 'flex-end', gap: designSpace.s2 },
  modelValue: {
    fontFamily: designFont.monoStack,
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  serverModels: { gap: designSpace.s4, marginTop: designSpace.s4 },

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
});
