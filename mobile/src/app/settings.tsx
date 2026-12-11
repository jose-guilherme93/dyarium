import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { back, push } from '@/services/appNavigation';
import { useCallback, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/AppText';
import { Press } from '@/components/Press';
import { Screen } from '@/components/Screen';
import { placeLabel } from '@/core/processing';
import { countTrashedRecordings } from '@/services/db';
import { useLibrary } from '@/state/LibraryContext';
import { useSettings } from '@/state/SettingsContext';
import { useDrive } from '@/state/useDrive';
import { formatBytes } from '@/core/format';
import { THEME_OPTIONS } from '@/theme/tokens';
import {
  designChip,
  designControl,
  designFocus,
  designFont,
  designIcon,
  designMark,
  designRadius,
  designRow,
  designSpace,
  designState,
  designType,
  type DesignColors,
} from '@/theme/design';
import { useDesign } from '@/ui/useDesign';

type StatusTone = 'success' | 'warning' | 'danger';

function toneColor(colors: DesignColors, tone: StatusTone): string {
  if (tone === 'success') return colors.success;
  if (tone === 'warning') return colors.warning;
  return colors.danger;
}

/** Chip de estado: altura 20, raio 999, contorno; so a cor do estado entra. */
function StatusChip({ label, tone }: { label: string; tone: StatusTone }) {
  const colors = useDesign();
  const color = toneColor(colors, tone);
  return (
    <View style={[styles.chip, { borderColor: color }]}>
      <Text style={[styles.chipLabel, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/**
 * Item do segmentado: trilho em `surface-alt` e o escolhido em `surface` com a
 * barra de 2px de primaria na borda de ataque. Sem pilula, sem cor decorativa.
 */
function SegmentItem({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const colors = useDesign();
  return (
    <Press
      onPress={onPress}
      hitSlop={designSpace.s8}
      style={[styles.segmentItem, selected && { backgroundColor: colors.surface }]}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
    >
      {selected ? (
        <View style={[styles.segmentBar, { backgroundColor: colors.primary }]} />
      ) : null}
      <Text
        style={[styles.segmentLabel, { color: selected ? colors.text : colors.textMuted }]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Press>
  );
}

export default function SettingsScreen() {
  const colors = useDesign();

  const {
    config,
    ready: settingsReady,
    swipeAction,
    setSwipeAction,
    theme,
    setTheme,
    transcriptionPlace,
    analysisPlace,
  } = useSettings();  const { ready, recordings } = useLibrary();
  const drive = useDrive();
  const archived = recordings.filter((r) => r.archived).length;
  const themeLabel = THEME_OPTIONS.find((option) => option.name === theme)?.label ?? 'Preto';
  const [trashCount, setTrashCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void countTrashedRecordings()
        .then((total) => {
          if (alive) setTrashCount(total);
        })
        .catch(() => undefined);
      return () => {
        alive = false;
      };
    }, []),
  );

  const renderRow = (
    icon: ComponentProps<typeof Ionicons>['name'],
    label: string,
    trailing: ReactNode,
    onPress?: () => void,
    last?: boolean,
  ) => {
    const content = (
      <View
        style={[styles.row, { borderBottomColor: colors.line }, last && styles.rowLast]}
      >
        <Ionicons name={icon} size={designIcon.md} color={colors.textMuted} />
        <Text style={[styles.rowLabel, { color: colors.textMuted }]} numberOfLines={1}>
          {label}
        </Text>
        <View style={styles.trailing}>{trailing}</View>
      </View>
    );
    if (onPress) {
      return (
        <Press
          key={label}
          onPress={onPress}
          style={styles.rowLine}
          accessibilityRole="button"
          accessibilityLabel={label}
        >
          {content}
          <Ionicons
            name="chevron-forward"
            size={designIcon.md}
            color={colors.textMuted}
            style={styles.chevron}
          />
        </Press>
      );
    }
    return (
      <View key={label} style={styles.rowLine}>
        {content}
      </View>
    );
  };

  return (
    <Screen>
      <View style={[styles.header, { borderBottomColor: colors.line }]}>
        <Press
          onPress={() => back()}
          style={styles.iconButton}
          accessibilityLabel="Voltar"
        >
          <Ionicons name="chevron-back" size={designIcon.lg} color={colors.text} />
        </Press>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Opções</Text>
        <View style={styles.spacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {!ready || !settingsReady ? (
          <ActivityIndicator size="large" color={colors.textMuted} />
        ) : (
          <>
            <Text style={[styles.sectionLabel, styles.sectionFirst, { color: colors.textMuted }]}>
              Notas
            </Text>
            {renderRow(
              'file-tray-full-outline',
              'Arquivadas',
              <Text style={[styles.rowNumber, { color: colors.text }]}>{archived}</Text>,
              () => push('/archived'),
            )}
            {renderRow(
              'trash-outline',
              'Lixeira',
              <Text style={[styles.rowNumber, { color: colors.text }]}>{trashCount}</Text>,
              () => push('/trash'),
              true,
            )}

            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Preferências</Text>
            <View style={[styles.block, { borderBottomColor: colors.line }]}>
              <View style={styles.blockHead}>
                <Ionicons name="color-palette-outline" size={designIcon.md} color={colors.textMuted} />
                <Text style={[styles.rowLabel, { color: colors.textMuted }]}>Tema</Text>
                <Text style={[styles.rowValue, { color: colors.text }]}>{themeLabel}</Text>
              </View>
              <View
                style={[
                  styles.segment,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
                ]}
              >
                {THEME_OPTIONS.map((option) => (
                  <SegmentItem
                    key={option.name}
                    label={option.label}
                    selected={theme === option.name}
                    onPress={() => void setTheme(option.name)}
                  />
                ))}
              </View>
            </View>
            <View style={[styles.block, { borderBottomColor: colors.line }]}>
              <View style={styles.blockHead}>
                <Ionicons name="swap-horizontal-outline" size={designIcon.md} color={colors.textMuted} />
                <Text style={[styles.rowLabel, { color: colors.textMuted }]}>
                  Arrastar para o lado
                </Text>
                <Text style={[styles.rowValue, { color: colors.text }]}>
                  {swipeAction === 'archive' ? 'Arquivar' : 'Apagar'}
                </Text>
              </View>
              <View
                style={[
                  styles.segment,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
                ]}
              >
                <SegmentItem
                  label="Apagar"
                  selected={swipeAction === 'delete'}
                  onPress={() => void setSwipeAction('delete')}
                />
                <SegmentItem
                  label="Arquivar"
                  selected={swipeAction === 'archive'}
                  onPress={() => void setSwipeAction('archive')}
                />
              </View>
            </View>

            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Processamento</Text>
            {renderRow(
              'mic-outline',
              'Transcrição',
              <Text style={[styles.rowValue, { color: colors.text }]}>
                {placeLabel(transcriptionPlace)}
              </Text>,
              () => push('/processing'),
            )}
            {renderRow(
              'sparkles-outline',
              'Análise',
              <Text style={[styles.rowValue, { color: colors.text }]}>
                {placeLabel(analysisPlace)}
              </Text>,
              () => push('/processing'),
              true,
            )}

            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Sistema</Text>
            {renderRow(
              'cloud-outline',
              'Servidor',
              <StatusChip
                label={config ? 'Conectado' : 'Não configurado'}
                tone={config ? 'success' : 'warning'}
              />,
              () => push('/server'),
            )}
            {renderRow(
              'save-outline',
              'Armazenamento',
              null,
              () => push('/storage'),
            )}
            {renderRow(
              'cloud-download-outline',
              'Backup local',
              null,
              () => push('/backup'),
            )}
            {renderRow(
              'logo-google',
              'Google Drive',
              drive.status === 'connected' ? (
                <View style={styles.driveState}>
                  <View style={[styles.stateDot, { backgroundColor: colors.success }]} />
                  <Text style={[styles.rowValue, { color: colors.text }]}>
                    {drive.summary && drive.summary.notes > 0
                      ? `${drive.summary.notes} notas`
                      : drive.summary
                        ? formatBytes(drive.summary.bytes)
                        : 'Conectado'}
                  </Text>
                </View>
              ) : drive.status === 'expired' ? (
                <StatusChip label="Sessão vencida" tone="danger" />
              ) : drive.configured && drive.status !== 'unsupported' ? (
                <Text style={[styles.rowValueMuted, { color: colors.textMuted }]}>
                  Não conectado
                </Text>
              ) : (
                <Text style={[styles.rowValueMuted, { color: colors.textMuted }]}>
                  Indisponível
                </Text>
              ),
              () => push('/drive'),
            )}
            {renderRow(
              'mic-circle-outline',
              'Modelos no aparelho',
              null,
              () => push('/transcription'),
            )}
            {renderRow(
              'stats-chart-outline',
              'Painel',
              null,
              () => push('/dashboard'),
              true,
            )}

            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Avançado</Text>
            {renderRow(
              'pulse-outline',
              'Diagnóstico',
              null,
              () => push('/diagnostics'),
              true,
            )}
          </>
        )}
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
    marginStart: -designSpace.s12,
  },
  spacer: { width: designRow.touch, height: designRow.touch },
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
    flexGrow: 1,
    paddingHorizontal: designSpace.s16,
    paddingBottom: designSpace.s16,
  },
  sectionLabel: {
    marginTop: designSpace.s24,
    marginBottom: designSpace.s6,
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    fontWeight: '500',
    textTransform: 'uppercase',
  },
  sectionFirst: { marginTop: designSpace.s8 },
  rowLine: { flexDirection: 'row', alignItems: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s8,
    minHeight: designRow.touch,
    paddingVertical: designSpace.s6,
    flex: 1,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLast: { borderBottomWidth: 0 },
  rowLabel: {
    flex: 1,
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.body.letterSpacing,
  },
  rowValue: {
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
    letterSpacing: designType.body.letterSpacing,
    flexShrink: 1,
    textAlign: 'right',
  },
  rowValueMuted: {
    fontSize: designType.body.size,
    lineHeight: Math.round(designType.body.size * designType.body.lineHeight),
    letterSpacing: designType.body.letterSpacing,
    flexShrink: 1,
    textAlign: 'right',
  },
  rowNumber: {
    fontFamily: designFont.monoStack,
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: designSpace.s6 },
  chevron: { marginLeft: designSpace.s4 },
  block: {
    gap: designSpace.s6,
    paddingBottom: designSpace.s8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  blockHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s8,
    minHeight: designRow.touch,
  },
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
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: designRadius.control,
    overflow: 'hidden',
  },
  segmentBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: designState.bar,
  },
  segmentLabel: {
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    fontWeight: '500',
    textTransform: 'uppercase',
  },
  chip: {
    height: designChip.height,
    borderRadius: designChip.radius,
    borderWidth: designFocus.width,
    paddingHorizontal: designSpace.s8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipLabel: {
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    fontWeight: '500',
    textTransform: 'uppercase',
  },
  driveState: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s6,
  },
  stateDot: {
    width: designMark.size,
    height: designMark.size,
    borderRadius: designMark.size / 2,
  },
});
