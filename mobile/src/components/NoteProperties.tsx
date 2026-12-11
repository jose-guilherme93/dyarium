/**
 * Ficha de propriedades da nota no app, na mesma ordem do web.
 *
 * Analise, Organizacao, Detalhes recolhidos e Historico. Compartilhar e
 * tipografia continuam no menu ... da nota: aqui so mora o que descreve a nota.
 */
import { Ionicons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Press } from '@/components/Press';
import type { NoteEdit } from '@/core/noteHistory';
import { designChip, designRadius, designRow, designSpace, designType } from '@/theme/design';
import { useDesign } from '@/ui/useDesign';
import { useTheme } from '@/theme/ThemeContext';

export interface NotePropertiesAnalysis {
  reading?: string;
  summary?: string;
  sentimentLabel?: string;
  comprehension?: number | null;
}

interface NotePropertiesProps {
  visible: boolean;
  title: string;
  dateText: string;
  words: number | null;
  minutes: number | null;
  analysis?: NotePropertiesAnalysis | null;
  notebookName: string;
  authorLabel: string;
  tags: string[];
  details: { label: string; value: string }[];
  history: NoteEdit[];
  historyLoading: boolean;
  historyError?: string;
  onClose(): void;
  onOpenNotebook?(): void;
  onOpenTags?(): void;
}

export function NoteProperties({
  visible,
  title,
  dateText,
  words,
  minutes,
  analysis,
  notebookName,
  authorLabel,
  tags,
  details,
  history,
  historyLoading,
  historyError,
  onClose,
  onOpenNotebook,
  onOpenTags,
}: NotePropertiesProps) {
  const colors = useDesign();
  const { name: themeName } = useTheme();
  const insets = useSafeAreaInsets();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [historyAll, setHistoryAll] = useState(false);

  const meta = [
    dateText,
    words === null ? '...' : `${words} palavras`,
    minutes === null ? '...' : `${minutes} min`,
  ].join(' · ');

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.screen, { backgroundColor: colors.surface }]}>
        <View
          style={[
            styles.header,
            { borderBottomColor: colors.line, paddingTop: insets.top + designSpace.s4 },
          ]}
        >
          <Press style={styles.icon} onPress={onClose} accessibilityLabel="Fechar propriedades">
            <Ionicons name="chevron-back" size={22} color={colors.text} />
          </Press>
          <View style={styles.headerText}>
            <Text style={[styles.headerTitle, { color: colors.text, fontSize: designType.title.size }]}>
              Propriedades
            </Text>
            <Text
              style={[styles.headerSubtitle, { color: colors.textMuted }]}
              numberOfLines={1}
            >
              {title}
            </Text>
          </View>
          <View style={styles.icon} />
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <Text style={[styles.mono, { color: colors.textMuted }]}>{meta}</Text>

          <Section title="Análise" colors={colors}>
            {analysis ? (
              <>
                {analysis.reading || analysis.summary ? (
                  <Text style={[styles.summary, { color: colors.text }]}>
                    {analysis.reading || analysis.summary}
                  </Text>
                ) : null}
                <View style={styles.rowInline}>
                  {analysis.sentimentLabel ? (
                    <View style={[styles.chip, { borderColor: colors.line }]}>
                      <Text style={[styles.chipText, { color: colors.textMuted }]}>
                        {analysis.sentimentLabel}
                      </Text>
                    </View>
                  ) : null}
                </View>
                {typeof analysis.comprehension === 'number' ? (
                  <View style={styles.meter}>
                    <View style={styles.meterCaption}>
                      <Text style={[styles.muted11, { color: colors.textMuted }]}>compreensão</Text>
                      <Text style={[styles.mono, { color: colors.textMuted }]}>
                        {analysis.comprehension}/100
                      </Text>
                    </View>
                    <View style={[styles.track, { backgroundColor: colors.line }]}>
                      <View
                        style={[
                          styles.fill,
                          {
                            backgroundColor: colors.primary,
                            width: `${Math.max(0, Math.min(100, analysis.comprehension))}%`,
                          },
                        ]}
                      />
                    </View>
                  </View>
                ) : null}
              </>
            ) : (
              <Text style={[styles.muted11, { color: colors.textMuted }]}>sem análise</Text>
            )}
          </Section>

          <Section title="Organização" colors={colors}>
            <Row
              label="Caderno"
              value={notebookName}
              chevron
              onPress={onOpenNotebook}
              colors={colors}
            />
            <Row label="Autor" value={authorLabel} colors={colors} />
            <Press
              style={styles.tagsRow}
              onPress={onOpenTags}
              accessibilityLabel="Tags da nota"
            >
              <Text style={[styles.label11, { color: colors.textMuted }]}>Tags</Text>
              <View style={styles.tags}>
                {tags.length === 0 ? (
                  <Text style={[styles.muted11, { color: colors.textMuted }]}>sem tags</Text>
                ) : (
                  tags.map((tag) => (
                    <View key={tag} style={[styles.chip, { borderColor: colors.line }]}>
                      <Text style={[styles.chipText, { color: colors.textMuted }]}>{tag}</Text>
                    </View>
                  ))
                )}
              </View>
            </Press>
          </Section>

          <Section
            title="Detalhes"
            colors={colors}
            action={
              <Press
                onPress={() => setDetailsOpen((open) => !open)}
                accessibilityLabel={detailsOpen ? 'Ocultar detalhes' : 'Mostrar detalhes'}
                accessibilityRole="button"
                accessibilityState={{ expanded: detailsOpen }}
              >
                <Ionicons
                  name={detailsOpen ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color={colors.textMuted}
                />
              </Press>
            }
          >
            {detailsOpen ? (
              <View style={styles.kv}>
                {details.map((item) => (
                  <View key={item.label} style={styles.kvRow}>
                    <Text style={[styles.label11, { color: colors.textMuted }]}>{item.label}</Text>
                    <Text style={[styles.kvValue, { color: colors.text }]}>{item.value}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Section>

          <Section
            title="Histórico"
            colors={colors}
            action={
              history.length > 3 ? (
                <Press
                  onPress={() => setHistoryAll((all) => !all)}
                  accessibilityLabel={historyAll ? 'Ver menos' : 'Ver tudo'}
                >
                  <Text style={[styles.link, { color: colors.textMuted }]}>
                    {historyAll ? 'ver menos' : 'ver tudo'}
                  </Text>
                </Press>
              ) : null
            }
          >
            {historyLoading ? (
              <Text style={[styles.muted11, { color: colors.textMuted }]}>carregando</Text>
            ) : historyError ? (
              <Text style={[styles.muted11, { color: colors.danger }]}>{historyError}</Text>
            ) : history.length === 0 ? (
              <Text style={[styles.muted11, { color: colors.textMuted }]}>
                sem alterações registradas
              </Text>
            ) : (
              <View style={styles.timeline}>
                {(historyAll ? history : history.slice(0, 3)).map((edit) => (
                  <View key={`${edit.at}-${edit.added.join('-')}`} style={styles.edit}>
                    <View style={[styles.editRail, { backgroundColor: colors.line }]} />
                    <View
                      style={[
                        styles.editDot,
                        { backgroundColor: edit.added.length > 0 ? colors.primary : colors.line },
                      ]}
                    />
                    <View style={styles.editBody}>
                      <View style={styles.editTop}>
                        <Text style={[styles.mono, { color: colors.textMuted }]}>
                          {when(edit.at)}
                        </Text>
                        <View style={styles.counts}>
                          {edit.added.length > 0 ? (
                            <Text style={[styles.count, { color: colors.success }]}>
                              +{edit.added.length}
                            </Text>
                          ) : null}
                          {edit.removed.length > 0 ? (
                            <Text style={[styles.count, { color: colors.danger }]}>
                              −{edit.removed.length}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      {edit.created ? (
                        <Text style={[styles.muted11, { color: colors.textMuted }]}>criada</Text>
                      ) : edit.added.length === 0 && edit.removed.length === 0 ? (
                        <Text style={[styles.muted11, { color: colors.textMuted }]}>
                          reorganizada
                        </Text>
                      ) : (
                        <Text style={styles.diff} numberOfLines={2}>
                          {edit.removed.map((word) => (
                            <Text key={`r-${word}`} style={[styles.del, { color: colors.danger }]}>
                              {word}{' '}
                            </Text>
                          ))}
                          {edit.added.map((word) => (
                            <Text key={`a-${word}`} style={[styles.add, { color: colors.success }]}>
                              {word}{' '}
                            </Text>
                          ))}
                        </Text>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </Section>
        </ScrollView>
      </View>
    </Modal>
  );
}

function Section({
  title,
  colors,
  action,
  children,
}: {
  title: string;
  colors: ReturnType<typeof useDesign>;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={[styles.section, { backgroundColor: colors.surfaceAlt, borderColor: colors.line }]}>
      <View style={styles.sectionHead}>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{title}</Text>
        {action}
      </View>
      {children}
    </View>
  );
}

function Row({
  label,
  value,
  chevron,
  onPress,
  colors,
}: {
  label: string;
  value: string;
  chevron?: boolean;
  onPress?: () => void;
  colors: ReturnType<typeof useDesign>;
}) {
  const body = (
    <>
      <Text style={[styles.label11, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: colors.text }]} numberOfLines={1}>
        {value}
      </Text>
      {chevron ? (
        <Ionicons name="chevron-forward" size={13} color={colors.textMuted} />
      ) : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{body}</View>;
  return (
    <Press style={styles.row} onPress={onPress} accessibilityLabel={label}>
      {body}
    </Press>
  );
}

function when(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return sameDay ? `hoje ${time}` : `${day}/${month} ${time}`;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s8,
    paddingHorizontal: designSpace.s12,
    paddingVertical: designSpace.s8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1 },
  headerTitle: { fontWeight: '600', letterSpacing: -0.1 },
  headerSubtitle: { fontSize: 11, marginTop: 1 },
  scroll: { flex: 1 },
  content: { padding: designSpace.s16, gap: designSpace.s12, paddingBottom: designSpace.s32 },
  section: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: designRadius.surface,
    padding: designSpace.s12,
    gap: designSpace.s8,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionLabel: {
    fontSize: designType.label.size,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    fontWeight: '500',
  },
  summary: { fontSize: 12.5, lineHeight: 18 },
  rowInline: { flexDirection: 'row', gap: 4 },
  chip: {
    height: designChip.small,
    paddingHorizontal: designSpace.s8,
    borderRadius: designChip.radius,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  chipText: { fontSize: 10.5 },
  meter: { gap: 4 },
  meterCaption: { flexDirection: 'row', justifyContent: 'space-between' },
  track: { height: 2, borderRadius: 1, overflow: 'hidden' },
  fill: { height: '100%' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s8,
    minHeight: designRow.touch,
    width: '100%',
  },
  label11: { fontSize: 11, width: 74 },
  rowValue: { flex: 1, fontSize: 13 },
  tagsRow: { minHeight: designRow.touch, gap: 6, justifyContent: 'center' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  kv: { gap: 4 },
  kvRow: { flexDirection: 'row', alignItems: 'baseline', gap: designSpace.s8 },
  kvValue: { flex: 1, textAlign: 'right', fontSize: 11.5, fontVariant: ['tabular-nums'] },
  timeline: { gap: 0 },
  edit: { flexDirection: 'row', gap: 8, paddingVertical: 6 },
  editRail: { position: 'absolute', left: 2, top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
  editDot: { width: 5, height: 5, borderRadius: 3, marginTop: 6 },
  editBody: { flex: 1, gap: 3 },
  editTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  counts: { flexDirection: 'row', gap: 8 },
  count: { fontSize: 10.5, fontVariant: ['tabular-nums'] },
  diff: { fontSize: 11, lineHeight: 16 },
  del: { textDecorationLine: 'line-through' },
  add: {},
  link: { fontSize: 10 },
  mono: { fontSize: 11.5, fontVariant: ['tabular-nums'] },
  muted11: { fontSize: 11 },
});
