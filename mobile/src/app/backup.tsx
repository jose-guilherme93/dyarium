import { Ionicons } from '@expo/vector-icons';
import { back } from '@/services/appNavigation';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/AppText';
import { Press } from '@/components/Press';

import { BottomSheet } from '@/components/BottomSheet';
import { Screen } from '@/components/Screen';
import { formatBytes, formatStamp } from '@/core/format';
import {
  backupFrequencyLabel,
  type BackupFrequency,
} from '@/core/backupSchedule';
import {
  cancelActivity,
  failActivity,
  finishActivity,
  startActivity,
  updateActivity,
} from '@/services/activity';
import {
  BackupError,
  pickBackupFolder,
  readManifestSummary,
  runBackup,
  runRestore,
  type BackupInfo,
  type BackupSummary,
} from '@/services/backup';
import { listRecordings } from '@/services/db';
import { reassertNotesOnServer } from '@/services/reassert';
import { useLibrary } from '@/state/LibraryContext';
import { useSettings } from '@/state/SettingsContext';
import {
  designChip,
  designControl,
  designFocus,
  designFont,
  designIcon,
  designRadius,
  designRow,
  designSpace,
  designState,
  designType,
  type DesignColors,
} from '@/theme/design';
import { Button } from '@/ui/Button';
import { Meter } from '@/ui/Meter';
import { useDesign } from '@/ui/useDesign';

const BACKUP_ACTIVITY = 'backup:local';
const RESTORE_ACTIVITY = 'restore:local';

type Tone = 'neutral' | 'success' | 'warning' | 'running';
type ErrorScope = 'folder' | 'backup' | 'restore';
type ActionVariant = 'primary' | 'secondary' | 'danger';

interface ScreenError {
  scope: ErrorScope;
  message: string;
}

interface RunProgress {
  done: number;
  total: number;
}

const CADENCE_OPTIONS = [
  { freq: 'daily', icon: 'sunny-outline', label: 'Diário' },
  { freq: 'weekly', icon: 'calendar-outline', label: 'Semanal' },
  { freq: 'monthly', icon: 'calendar-number-outline', label: 'Mensal' },
] as const;

const INFO_ROWS = [
  { icon: 'document-text-outline', label: 'Notas', included: true },
  { icon: 'mic-outline', label: 'Áudio', included: true },
  { icon: 'image-outline', label: 'Imagens', included: true },
  { icon: 'analytics-outline', label: 'Análises', included: true },
  { icon: 'cloud-outline', label: 'Entidades', included: true },
  { icon: 'options-outline', label: 'Preferências', included: true },
  { icon: 'close-circle-outline', label: 'Cache', included: false },
] as const;

/** Dias depois dos quais o backup da pasta conta como desatualizado. */
function staleAfterDays(frequency: BackupFrequency): number {
  switch (frequency) {
    case 'daily':
      return 2;
    case 'monthly':
      return 32;
    default:
      return 8;
  }
}

function backupIsStale(info: BackupInfo, frequency: BackupFrequency): boolean {
  const createdAt = Date.parse(info.createdAt);
  if (Number.isNaN(createdAt)) return false;
  return Date.now() - createdAt > staleAfterDays(frequency) * 24 * 60 * 60 * 1000;
}

function copyDetail(done: number, total: number): string {
  return total > 0 ? `Copiando notas · ${done} de ${total}` : 'Copiando notas';
}

function restoreDetail(done: number, total: number): string {
  return total > 0 ? `Restaurando notas · ${done} de ${total}` : 'Restaurando notas';
}

function ratio(done: number, total: number): number | null {
  return total > 0 ? (done / total) * 100 : null;
}

/** Mostra a parte final do caminho (o resto nao informa nada). */
function shortFolder(uri: string): string {
  const clean = decodeURIComponent(uri.replace(/^content:\/\//, '').replace(/^file:\/\//, ''));
  const parts = clean.split('/').filter(Boolean);
  const last = parts[parts.length - 1] ?? clean;
  // A arvore do SAF vem como "primary:Download": o que nomeia a pasta e o
  // que vem depois dos dois pontos.
  const name = last.includes(':') ? last.slice(last.indexOf(':') + 1) : last;
  return name || clean;
}

function summaryLine(summary: BackupSummary): string {
  const notes = `${summary.notes} nota${summary.notes === 1 ? '' : 's'}`;
  const files = `${summary.files} arquivo${summary.files === 1 ? '' : 's'}`;
  const analyses =
    summary.analyses && summary.analyses > 0
      ? `, ${summary.analyses} análise${summary.analyses === 1 ? '' : 's'}`
      : '';
  return `${notes}, ${files}${analyses} (${formatBytes(summary.bytes)})`;
}

function messageFor(error: unknown): string {
  const code = error instanceof BackupError ? error.code : undefined;
  switch (code) {
    case 'manifest_missing':
      return 'Não encontrei um backup nessa pasta.';
    case 'manifest_invalid':
      return 'O backup nessa pasta é inválido ou de outra versão.';
    case 'corrupt':
      return 'O backup está corrompido ou incompleto; a restauração foi interrompida.';
    case 'hash_failed':
      return 'Não foi possível conferir um arquivo do backup.';
    default:
      return 'Não foi possível concluir. Confira se a pasta ainda está acessível.';
  }
}

function toneColor(colors: DesignColors, tone: Tone): string {
  if (tone === 'success') return colors.success;
  if (tone === 'warning') return colors.warning;
  if (tone === 'running') return colors.primary;
  return colors.textMuted;
}

/** Estado em chip de contorno: altura 20, raio 999; so a cor do estado entra. */
function StatusChip({ tone }: { tone: Tone }) {
  const colors = useDesign();
  const color = toneColor(colors, tone);
  const icon =
    tone === 'success'
      ? 'checkmark-circle-outline'
      : tone === 'warning'
        ? 'alert-circle-outline'
        : tone === 'running'
          ? 'sync-outline'
          : 'folder-outline';

  return (
    <View style={[styles.chip, { borderColor: color }]}>
      <Ionicons name={icon} size={designIcon.sm} color={color} accessible={false} />
    </View>
  );
}

/** Botao da casa: primaria preenchida, secundaria hairline, danger so no destrutivo. */
function ActionButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  accessibilityLabel,
  icon,
}: {
  label: string;
  onPress: () => void;
  variant?: ActionVariant;
  disabled?: boolean;
  accessibilityLabel?: string;
  icon?: ComponentProps<typeof Ionicons>['name'];
}) {
  const colors = useDesign();

  const background = disabled
    ? variant === 'primary'
      ? colors.primarySoft
      : 'transparent'
    : variant === 'primary'
      ? colors.primary
      : 'transparent';
  const border = disabled
    ? colors.line
    : variant === 'primary'
      ? colors.primary
      : variant === 'danger'
        ? colors.danger
        : colors.line;
  const text = disabled
    ? colors.textMuted
    : variant === 'primary'
      ? colors.onPrimary
      : variant === 'danger'
        ? colors.danger
        : colors.text;

  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      hitSlop={designSpace.s8}
      style={[styles.button, { backgroundColor: background, borderColor: border }]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
    >
      {icon ? <Ionicons name={icon} size={designIcon.sm} color={text} accessible={false} /> : null}
      <Text style={[styles.buttonLabel, { color: text }]} numberOfLines={1}>
        {label}
      </Text>
    </Press>
  );
}

/**
 * Item do segmentado: trilho em `surface` e o escolhido em `surface-raised` com
 * a barra de 2px de primaria na borda de ataque. Sem pilula, sem cor decorativa.
 */
function SegmentItem({
  label,
  icon,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const colors = useDesign();

  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      hitSlop={designSpace.s6}
      style={[
        styles.segmentItem,
        selected && { backgroundColor: colors.surfaceRaised },
        disabled && styles.segmentOff,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
    >
      {selected ? <View style={[styles.segmentBar, { backgroundColor: colors.primary }]} /> : null}
      <Ionicons
        name={icon}
        size={designIcon.sm}
        color={selected ? colors.text : colors.textMuted}
        accessible={false}
      />
      <Text
        style={[styles.segmentLabel, { color: selected ? colors.text : colors.textMuted }]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Press>
  );
}

export default function BackupScreen() {
  const colors = useDesign();

  const { backupFolder, setBackupFolder, backupFrequency, setBackupFrequency } = useSettings();
  const { refresh } = useLibrary();
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);
  const [progress, setProgress] = useState<RunProgress | null>(null);
  const [error, setError] = useState<ScreenError | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [loaded, setLoaded] = useState<{ folder: string; info: BackupInfo | null } | null>(null);
  const [reload, setReload] = useState(0);
  // Pedido de parada do centro de atividade. O produtor confere entre notas.
  const stopRequested = useRef(false);
  // Ultima rotina diferente de "off", para o interruptor voltar a ela.
  const lastActiveFrequency = useRef<BackupFrequency>(
    backupFrequency === 'off' ? 'weekly' : backupFrequency,
  );

  useEffect(() => {
    if (backupFrequency !== 'off') lastActiveFrequency.current = backupFrequency;
  }, [backupFrequency]);

  useEffect(() => {
    if (!backupFolder) return undefined;
    let alive = true;
    readManifestSummary(backupFolder)
      .then((value) => {
        if (alive) setLoaded({ folder: backupFolder, info: value });
      })
      .catch(() => {
        if (alive) setLoaded({ folder: backupFolder, info: null });
      });
    return () => {
      alive = false;
    };
  }, [backupFolder, reload]);

  // So vale para a pasta atual (evita mostrar o resumo de uma pasta antiga).
  const info = loaded && loaded.folder === backupFolder ? loaded.info : null;

  const handlePick = async () => {
    setError(null);
    try {
      const uri = await pickBackupFolder(backupFolder);
      if (uri) await setBackupFolder(uri);
    } catch {
      setError({ scope: 'folder', message: 'Não foi possível abrir a pasta.' });
    }
  };

  const handleBackup = async () => {
    if (!backupFolder || busy) return;
    setBusy('backup');
    setError(null);
    setProgress(null);
    stopRequested.current = false;
    startActivity({
      id: BACKUP_ACTIVITY,
      kind: 'backup',
      title: 'Backup local',
      detail: 'Preparando cópia',
      progress: 0,
      action: { label: 'Tentar de novo', run: () => handleBackup() },
      stop: {
        label: 'Parar',
        run: () => {
          stopRequested.current = true;
          updateActivity(BACKUP_ACTIVITY, { detail: 'Parando após a nota atual' });
        },
      },
    });
    try {
      const summary = await runBackup(
        backupFolder,
        (done, total) => {
          setProgress({ done, total });
          updateActivity(BACKUP_ACTIVITY, {
            detail: copyDetail(done, total),
            progress: ratio(done, total),
          });
        },
        { shouldStop: () => stopRequested.current },
      );
      finishActivity(BACKUP_ACTIVITY, summaryLine(summary));
      setReload((n) => n + 1);
    } catch (err) {
      if (stopRequested.current) {
        cancelActivity(BACKUP_ACTIVITY, 'Backup interrompido');
      } else {
        failActivity(BACKUP_ACTIVITY, 'Não foi possível concluir o backup');
        setError({ scope: 'backup', message: messageFor(err) });
      }
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const handleRestore = () => {
    if (!backupFolder || !info || busy) return;
    Alert.alert(
      'Restaurar backup',
      'Traz as notas da pasta escolhida para este aparelho, com áudio, imagens, transcrição, análises e mapa. Cada arquivo é conferido antes de entrar. Notas com o mesmo identificador são atualizadas; as demais são mantidas. Se uma nota tinha sido apagada, ela volta também no servidor.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Restaurar',
          style: 'destructive',
          onPress: () => {
            setBusy('restore');
            setError(null);
            setProgress(null);
            stopRequested.current = false;
            startActivity({
              id: RESTORE_ACTIVITY,
              kind: 'restore',
              title: 'Restauração',
              detail: 'Conferindo backup',
              progress: 0,
              action: { label: 'Tentar de novo', run: () => handleRestore() },
              stop: {
                label: 'Parar',
                run: () => {
                  stopRequested.current = true;
                  updateActivity(RESTORE_ACTIVITY, { detail: 'Parando após a nota atual' });
                },
              },
            });
            void runRestore(
              backupFolder,
              (done, total) => {
                setProgress({ done, total });
                updateActivity(RESTORE_ACTIVITY, {
                  detail: restoreDetail(done, total),
                  progress: ratio(done, total),
                });
              },
              { shouldStop: () => stopRequested.current },
            )
              .then(async (summary) => {
                // Reafirma as notas no servidor ANTES de sincronizar: uma nota
                // apagada e trazida de volta pelo backup nao pode ser apagada de
                // novo pelo servidor.
                setProgress(null);
                updateActivity(RESTORE_ACTIVITY, {
                  detail: 'Sincronizando notas restauradas',
                  progress: 100,
                });
                const restoredNotes = await listRecordings();
                await reassertNotesOnServer(restoredNotes).catch(() => null);
                finishActivity(RESTORE_ACTIVITY, summaryLine(summary));
                await refresh();
              })
              .catch((err) => {
                if (stopRequested.current) {
                  cancelActivity(RESTORE_ACTIVITY, 'Restauração interrompida');
                } else {
                  failActivity(RESTORE_ACTIVITY, 'Não foi possível restaurar o backup');
                  setError({ scope: 'restore', message: messageFor(err) });
                }
              })
              .finally(() => {
                setBusy(null);
                setProgress(null);
              });
          },
        },
      ],
    );
  };

  const toggleAutomatic = () => {
    if (backupFrequency === 'off') {
      void setBackupFrequency(lastActiveFrequency.current);
      return;
    }
    lastActiveFrequency.current = backupFrequency;
    void setBackupFrequency('off');
  };

  const chooseFrequency = (frequency: BackupFrequency) => {
    lastActiveFrequency.current = frequency;
    void setBackupFrequency(frequency);
  };

  const automatic = backupFrequency !== 'off';
  const stale = info ? backupIsStale(info, backupFrequency) : false;
  const tone: Tone = error
    ? 'warning'
    : busy
      ? 'running'
      : !backupFolder
        ? 'neutral'
        : info
          ? stale
            ? 'warning'
            : 'success'
          : 'neutral';

  const notesCount = info?.notes ?? 0;
  const progressPercent =
    progress && progress.total > 0
      ? Math.min(100, Math.max(0, Math.round((progress.done / progress.total) * 100)))
      : 0;
  const meterPercent =
    tone === 'running' ? Math.max(12, progressPercent) : tone === 'success' ? 100 : tone === 'warning' ? 40 : 0;

  let heroDetail = 'sem pasta';
  if (backupFolder) {
    const analyses =
      info && info.analyses && info.analyses > 0
        ? ` · ${info.analyses} análise${info.analyses === 1 ? '' : 's'}`
        : '';
    heroDetail = info
      ? `${formatStamp(info.createdAt)} · ${info.files} arquivo${info.files === 1 ? '' : 's'}${analyses} · ${formatBytes(info.bytes)}`
      : 'sem backup';
  }

  const canRestore = Boolean(backupFolder && info) && busy === null;

  return (
    <Screen>
      <View style={[styles.header, { borderBottomColor: colors.line }]}>
        <Press
          onPress={() => back()}
          style={[styles.iconButton, styles.backButton]}
          accessibilityLabel="Voltar"
        >
          <Ionicons name="chevron-back" size={designIcon.lg} color={colors.text} />
        </Press>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Backup</Text>
        <Press
          onPress={() => setHelpOpen(true)}
          style={[styles.iconButton, styles.infoButton]}
          accessibilityRole="button"
          accessibilityLabel="O que entra no backup"
        >
          <Ionicons
            name="information-circle-outline"
            size={designIcon.lg}
            color={colors.textMuted}
          />
        </Press>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
          ]}
        >
          <View style={styles.heroTop}>
            <Text style={[styles.display, { color: colors.text }]}>{notesCount}</Text>
            <Text style={[styles.heroUnit, { color: colors.textMuted }]}>notas</Text>
            <View style={styles.heroSpacer} />
            <StatusChip tone={tone} />
          </View>
          <View style={styles.heroSub}>
            <Ionicons
              name={info ? 'time-outline' : 'folder-outline'}
              size={designIcon.sm}
              color={colors.textMuted}
              accessible={false}
            />
            <Text style={[styles.mono, { color: colors.textMuted }]} numberOfLines={1}>
              {heroDetail}
            </Text>
          </View>
          <Meter value={meterPercent} showValue={false} />
        </View>

        <View style={styles.grid}>
          <View
            style={[
              styles.card,
              styles.cellFolder,
              { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
            ]}
          >
            <Text style={[styles.cap, { color: colors.textMuted }]}>Pasta</Text>
            <View style={styles.cellRow}>
              <Text style={[styles.value, { color: colors.text }]} numberOfLines={1}>
                {backupFolder ? shortFolder(backupFolder) : '—'}
              </Text>
              <Press
                onPress={() => void handlePick()}
                disabled={busy !== null}
                style={styles.cellButton}
                accessibilityRole="button"
                accessibilityLabel={backupFolder ? 'Trocar pasta' : 'Escolher pasta'}
              >
                <Ionicons name="pencil-outline" size={designIcon.md} color={colors.textMuted} />
              </Press>
            </View>
          </View>
          <View
            style={[
              styles.card,
              styles.cell,
              { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
            ]}
          >
            <Text style={[styles.cap, { color: colors.textMuted }]}>Rotina</Text>
            <View style={styles.cellRow}>
              <Text style={[styles.value, { color: colors.text }]} numberOfLines={1}>
                {backupFrequency === 'off' ? 'Desligada' : backupFrequencyLabel(backupFrequency)}
              </Text>
            </View>
          </View>
        </View>

        {error?.scope === 'folder' ? (
          <Text style={[styles.errorText, { color: colors.danger }]}>{error.message}</Text>
        ) : null}

        <View
          style={[
            styles.card,
            { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
          ]}
        >
          <Press
            style={styles.switchRow}
            onPress={toggleAutomatic}
            accessibilityRole="switch"
            accessibilityState={{ checked: automatic }}
            accessibilityLabel="Backup automático"
          >
            <Ionicons name="time-outline" size={designIcon.md} color={colors.textMuted} />
            <Text style={[styles.rowLabel, { color: colors.textMuted }]}>Backup automático</Text>
            <View
              style={[
                styles.track,
                {
                  backgroundColor: automatic ? colors.primary : 'transparent',
                  borderColor: automatic ? colors.primary : colors.line,
                },
              ]}
            >
              <View
                style={[
                  styles.knob,
                  { backgroundColor: automatic ? colors.onPrimary : colors.textMuted },
                  automatic && styles.knobOn,
                ]}
              />
            </View>
          </Press>

          <View
            style={[
              styles.segment,
              { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
          >
            {CADENCE_OPTIONS.map((option) => (
              <SegmentItem
                key={option.freq}
                label={option.label}
                icon={option.icon}
                selected={backupFrequency === option.freq}
                disabled={!automatic}
                onPress={() => chooseFrequency(option.freq)}
              />
            ))}
          </View>
        </View>

        <View style={styles.dock}>
          {busy === 'backup' ? (
            <View
              style={[
                styles.card,
                styles.progressBlock,
                { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
              ]}
            >
              <View style={styles.progressTop}>
                <Ionicons
                  name="sync-outline"
                  size={designIcon.sm}
                  color={colors.primary}
                  accessible={false}
                />
                <Text style={[styles.mono, styles.progressCount, { color: colors.text }]}>
                  {progress ? `${progress.done}/${progress.total}` : '—'}
                </Text>
                <Press
                  onPress={() => {
                    stopRequested.current = true;
                    updateActivity(BACKUP_ACTIVITY, { detail: 'Parando após a nota atual' });
                  }}
                  hitSlop={designSpace.s8}
                  style={[styles.stopButton, { borderColor: colors.line }]}
                  accessibilityRole="button"
                  accessibilityLabel="Parar backup"
                >
                  <Ionicons name="stop" size={designIcon.sm} color={colors.text} />
                  <Text style={[styles.buttonLabel, { color: colors.text }]}>Parar</Text>
                </Press>
              </View>
              <Meter value={progressPercent} showValue={false} />
            </View>
          ) : (
            <ActionButton
              label="Fazer backup agora"
              icon="play"
              onPress={() => void handleBackup()}
              disabled={!backupFolder || busy !== null}
              accessibilityLabel="Fazer backup agora"
            />
          )}

          {error?.scope === 'backup' ? (
            <Text style={[styles.errorText, { color: colors.danger }]}>{error.message}</Text>
          ) : null}

          {busy === 'restore' ? (
            <View
              style={[
                styles.card,
                styles.progressBlock,
                { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
              ]}
            >
              <View style={styles.progressTop}>
                <Ionicons
                  name="sync-outline"
                  size={designIcon.sm}
                  color={colors.primary}
                  accessible={false}
                />
                <Text style={[styles.mono, styles.progressCount, { color: colors.text }]}>
                  {progress ? `${progress.done}/${progress.total}` : '—'}
                </Text>
              </View>
              <Meter value={progressPercent} showValue={false} />
            </View>
          ) : (
            <ActionButton
              label="Restaurar backup"
              icon="arrow-undo-outline"
              variant="danger"
              onPress={handleRestore}
              disabled={!canRestore}
              accessibilityLabel="Restaurar backup"
            />
          )}

          {error?.scope === 'restore' ? (
            <Text style={[styles.errorText, { color: colors.danger }]}>{error.message}</Text>
          ) : null}
        </View>
      </ScrollView>

      <BottomSheet
        visible={helpOpen}
        onClose={() => setHelpOpen(false)}
        cardStyle={styles.helpSheet}
      >
        <Text style={[styles.sheetTitle, { color: colors.text }]}>No backup</Text>
        {INFO_ROWS.map((row) => (
          <View key={row.label} style={styles.infoRow}>
            <Ionicons
              name={row.icon}
              size={designIcon.md}
              color={colors.textMuted}
              accessible={false}
            />
            <Text
              style={[
                styles.infoLabel,
                { color: row.included ? colors.text : colors.textMuted },
              ]}
            >
              {row.label}
            </Text>
          </View>
        ))}
        <View style={styles.sheetButton}>
          <Button title="Fechar" variant="secondary" onPress={() => setHelpOpen(false)} />
        </View>
      </BottomSheet>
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
  infoButton: { marginEnd: -designSpace.s12 },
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
    paddingTop: designSpace.s8,
    paddingBottom: designSpace.s16,
    gap: designSpace.s8,
  },

  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: designRadius.surface,
    padding: designSpace.s8,
    gap: designSpace.s6,
  },

  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s6,
  },
  display: {
    fontFamily: designFont.semibold,
    fontSize: designType.display.size,
    lineHeight: Math.round(designType.display.size * designType.display.lineHeight),
    letterSpacing: designType.display.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  heroUnit: {
    fontFamily: designFont.regular,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    fontWeight: '500',
    textTransform: 'uppercase',
  },
  heroSpacer: { flex: 1 },
  heroSub: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s4,
  },
  mono: {
    fontFamily: designFont.monoStack,
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },

  chip: {
    height: designChip.height,
    minWidth: designChip.height + designSpace.s8,
    borderRadius: designChip.radius,
    borderWidth: designFocus.width,
    paddingHorizontal: designSpace.s6,
    alignItems: 'center',
    justifyContent: 'center',
  },

  grid: { flexDirection: 'row', gap: designSpace.s8 },
  cell: { flex: 1 },
  cellFolder: { flex: 1.6 },
  cellRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s4,
    minWidth: 0,
    minHeight: designRow.touch,
  },
  cellButton: {
    width: designRow.touch,
    height: designRow.touch,
    alignItems: 'center',
    justifyContent: 'center',
    marginEnd: -designSpace.s8,
  },
  cap: {
    fontFamily: designFont.regular,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    fontWeight: '500',
    textTransform: 'uppercase',
  },
  value: {
    flex: 1,
    fontFamily: designFont.regular,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
    letterSpacing: designType.body.letterSpacing,
  },

  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s8,
    minHeight: designRow.touch,
  },
  rowLabel: {
    flex: 1,
    fontFamily: designFont.monoStack,
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
  },
  track: {
    width: 40,
    height: 22,
    borderRadius: designChip.radius,
    borderWidth: designFocus.width,
    padding: 2,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  knob: { width: 16, height: 16, borderRadius: 8 },
  knobOn: { alignSelf: 'flex-end' },

  segment: {
    flexDirection: 'row',
    gap: designSpace.s2,
    padding: designSpace.s2,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: designRadius.control,
  },
  segmentItem: {
    flex: 1,
    height: designControl.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: designSpace.s4,
    borderRadius: designRadius.control,
    overflow: 'hidden',
  },
  segmentOff: { opacity: designState.disabled },
  segmentBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: designState.bar,
  },
  segmentLabel: {
    flexShrink: 1,
    fontFamily: designFont.regular,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    fontWeight: '500',
    textTransform: 'uppercase',
  },

  dock: { gap: designSpace.s8 },
  button: {
    height: designControl.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: designSpace.s4,
    paddingHorizontal: designControl.padLg,
    borderRadius: designRadius.control,
    borderWidth: designFocus.width,
  },
  buttonLabel: {
    flexShrink: 1,
    fontFamily: designFont.semibold,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
  },

  progressBlock: { gap: designSpace.s6 },
  progressTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s6,
  },
  progressCount: { flex: 1 },
  stopButton: {
    height: designControl.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s4,
    paddingHorizontal: designControl.padMd,
    borderRadius: designRadius.control,
    borderWidth: designFocus.width,
  },

  errorText: {
    paddingHorizontal: designSpace.s4,
    fontFamily: designFont.regular,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
  },

  helpSheet: {
    paddingHorizontal: designSpace.s16,
    paddingTop: designSpace.s16,
    paddingBottom: designSpace.s24,
    gap: designSpace.s2,
  },
  sheetTitle: {
    fontFamily: designFont.semibold,
    fontSize: designType.title.size,
    lineHeight: Math.round(designType.title.size * designType.title.lineHeight),
    letterSpacing: designType.title.letterSpacing,
    marginBottom: designSpace.s8,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s8,
    minHeight: designRow.touch,
  },
  infoLabel: {
    flex: 1,
    fontFamily: designFont.regular,
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
    letterSpacing: designType.body.letterSpacing,
  },
  sheetButton: { marginTop: designSpace.s12 },
});
