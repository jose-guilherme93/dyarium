/**
 * Ficha de propriedades da nota no app, na direcao B do prototipo aprovado.
 *
 * E a tela do "..." do cabecalho: aqui ficam as informacoes da nota
 * (organizacao, detalhes e historico), a analise e os ajustes de letra. O web
 * tambem concentra tudo no menu de tres pontos; a analise deixou de ter botao
 * proprio no cabecalho. Compartilhar vive no cabecalho; cada decisao de letra
 * tem uma linha de toque com o controle a direita, e a amostra do texto real
 * fecha o cartao.
 */
import { Ionicons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Press } from '@/components/Press';
import type { NoteEdit } from '@/core/noteHistory';
import {
  clampFontSize,
  fontFamilyNative,
  noteLineHeight,
  type NoteFontFamily,
  type NoteFontWeight,
  type NoteTypography,
} from '@/core/typography';
import type { AuthorRole, SummaryDetail } from '@/core/types';
import {
  designChip,
  designControl,
  designIcon,
  designRadius,
  designRow,
  designSpace,
  designState,
  designType,
  type DesignColors,
} from '@/theme/design';
import { useDesign } from '@/ui/useDesign';

export interface NoteProperty {
  label: string;
  value: string;
}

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
  tags: string[];
  details: { label: string; value: string }[];
  history: NoteEdit[];
  historyLoading: boolean;
  historyError?: string;
  author?: AuthorRole;
  authorExplicit?: boolean;
  authorHint?: string;
  onChangeAuthor?(author: AuthorRole): void;
  typography: NoteTypography;
  onChangeTypography(next: NoteTypography): void;
  /** Trecho do texto real da nota; vazio esconde a amostra da letra. */
  sampleText?: string;
  mcp?: boolean;
  summaryDetail?: SummaryDetail;
  initialSummaryDetail?: SummaryDetail;
  onChangeSummaryDetail?(detail: SummaryDetail): void;
  onClose(): void;
  onOpenNotebook?(): void;
  onOpenTags?(): void;
  onOpenAnalysis?(): void;
  onShare?(): void;
}

const AUTHOR_OPTIONS: { value: AuthorRole; label: string }[] = [
  { value: 'self', label: 'Eu' },
  { value: 'other', label: 'Outros' },
  { value: 'mixed', label: 'Eu e outros' },
];

const FAMILY_OPTIONS: {
  value: NoteFontFamily;
  label: string;
  fontFamily?: string;
}[] = [
  { value: 'system', label: 'Inter' },
  { value: 'serif', label: 'Serifada', fontFamily: 'serif' },
  { value: 'mono', label: 'Mono', fontFamily: 'monospace' },
];

const WEIGHT_OPTIONS: {
  value: NoteFontWeight;
  label: string;
  fontWeight: '300' | '500' | '600';
}[] = [
  { value: 'light', label: 'Leve', fontWeight: '300' },
  { value: 'regular', label: 'Normal', fontWeight: '500' },
  { value: 'bold', label: 'Forte', fontWeight: '600' },
];

const SUMMARY_DETAIL_OPTIONS: { value: SummaryDetail; label: string }[] = [
  { value: 'concise', label: 'Enxuto' },
  { value: 'full', label: 'Completo' },
];

export function NoteProperties({
  visible,
  title,
  dateText,
  words,
  minutes,
  analysis,
  notebookName,
  tags,
  details,
  history,
  historyLoading,
  historyError,
  author,
  authorExplicit = false,
  authorHint = '',
  onChangeAuthor,
  typography,
  onChangeTypography,
  sampleText,
  mcp = false,
  summaryDetail,
  initialSummaryDetail = 'concise',
  onChangeSummaryDetail,
  onClose,
  onOpenNotebook,
  onOpenTags,
  onOpenAnalysis,
  onShare,
}: NotePropertiesProps) {
  const colors = useDesign();
  const insets = useSafeAreaInsets();
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [historyAll, setHistoryAll] = useState(false);

  const meta = [
    dateText,
    words === null ? '...' : `${words} palavras`,
    minutes === null ? '...' : `${minutes} min`,
  ].join(' · ');

  const sample = sampleText?.trim() ?? '';

  // Grade de duas colunas: cada linha do Detalhes carrega ate dois pares.
  const detailRows: NoteProperty[][] = [];
  for (let i = 0; i < details.length; i += 2) {
    detailRows.push(details.slice(i, i + 2));
  }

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
          {onShare ? (
            <Press
              style={styles.headerAction}
              onPress={onShare}
              accessibilityRole="button"
              accessibilityLabel="Compartilhar nota"
            >
              <Ionicons name="share-outline" size={designIcon.md} color={colors.text} />
              <Text style={[styles.headerActionText, { color: colors.text }]}>Compartilhar</Text>
            </Press>
          ) : (
            <View style={styles.icon} />
          )}
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + designSpace.s24 }]}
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
                <View style={styles.stateRow}>
                  {analysis.sentimentLabel ? (
                    <View style={[styles.chip, { borderColor: colors.line }]}>
                      <Text style={[styles.chipText, { color: colors.textMuted }]}>
                        {analysis.sentimentLabel}
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.spacer} />
                  {typeof analysis.comprehension === 'number' ? (
                    <Text style={[styles.mono, { color: colors.textMuted }]}>
                      {analysis.comprehension}/100
                    </Text>
                  ) : null}
                </View>
                {typeof analysis.comprehension === 'number' ? (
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
                ) : null}
              </>
            ) : (
              <Text style={[styles.muted11, { color: colors.textMuted }]}>sem análise</Text>
            )}
            {onOpenAnalysis ? (
              <Press
                style={[styles.sectionAction, { borderTopColor: colors.line }]}
                onPress={onOpenAnalysis}
                accessibilityRole="button"
                accessibilityLabel={analysis ? 'Ver análise completa' : 'Analisar nota'}
              >
                <Text style={[styles.sectionActionText, { color: colors.textMuted }]}>
                  {analysis ? 'ver análise completa' : 'analisar'}
                </Text>
                <Ionicons name="chevron-forward" size={designIcon.md} color={colors.textMuted} />
              </Press>
            ) : null}
          </Section>

          <Section title="Organização" colors={colors}>
            <Row
              label="Caderno"
              value={notebookName}
              chevron
              onPress={onOpenNotebook}
              colors={colors}
            />
            {onChangeAuthor ? (
              <View style={styles.authorBlock}>
                <Text style={[styles.label11, { color: colors.textMuted }]}>Autor</Text>
                <View style={styles.tags}>
                  {AUTHOR_OPTIONS.map((option) => {
                    const active = option.value === (author ?? '');
                    return (
                      <Press
                        key={option.value}
                        style={[
                          styles.authorChip,
                          active
                            ? { backgroundColor: colors.primarySoft, borderColor: colors.primarySoft }
                            : { borderColor: colors.line },
                        ]}
                        onPress={() => onChangeAuthor(option.value)}
                        hitSlop={{ top: 9, bottom: 9 }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={option.label}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: active ? colors.primary : colors.textMuted },
                          ]}
                        >
                          {option.label}
                        </Text>
                      </Press>
                    );
                  })}
                </View>
                <View style={styles.hintRow}>
                  <Text style={[styles.muted11, { color: colors.textMuted }]} numberOfLines={1}>
                    {authorHint}
                  </Text>
                  {authorExplicit ? (
                    <Press
                      onPress={() => onChangeAuthor('')}
                      accessibilityLabel="Usar o padrão de autor"
                    >
                      <Text style={[styles.link, { color: colors.primary }]}>usar padrão</Text>
                    </Press>
                  ) : null}
                </View>
              </View>
            ) : null}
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

          <Section title="Letra" colors={colors}>
            <View style={styles.typeRows}>
              <View style={[styles.typeRow, styles.typeRowFirst, { borderTopColor: colors.line }]}>
                <Text style={[styles.label11, { color: colors.textMuted }]}>Fonte</Text>
                <Segment
                  compact
                  value={typography.family}
                  options={FAMILY_OPTIONS}
                  onChange={(family) => onChangeTypography({ ...typography, family })}
                  colors={colors}
                />
              </View>
              <View style={[styles.typeRow, { borderTopColor: colors.line }]}>
                <Text style={[styles.label11, { color: colors.textMuted }]}>Tamanho</Text>
                <View style={[styles.stepper, { borderColor: colors.line }]}>
                  <Press
                    style={[styles.stepButton, { backgroundColor: colors.surface }]}
                    onPress={() =>
                      onChangeTypography({
                        ...typography,
                        size: clampFontSize(typography.size - 1),
                      })
                    }
                    accessibilityLabel="Diminuir fonte"
                  >
                    <Text style={[styles.stepText, { color: colors.text }]}>A-</Text>
                  </Press>
                  <Text style={[styles.stepValue, { color: colors.text }]}>{typography.size}</Text>
                  <Press
                    style={[styles.stepButton, { backgroundColor: colors.surface }]}
                    onPress={() =>
                      onChangeTypography({
                        ...typography,
                        size: clampFontSize(typography.size + 1),
                      })
                    }
                    accessibilityLabel="Aumentar fonte"
                  >
                    <Text style={[styles.stepText, { color: colors.text }]}>A+</Text>
                  </Press>
                </View>
              </View>
              <View style={[styles.typeRow, { borderTopColor: colors.line }]}>
                <Text style={[styles.label11, { color: colors.textMuted }]}>Peso</Text>
                <Segment
                  compact
                  value={typography.weight}
                  options={WEIGHT_OPTIONS}
                  onChange={(weight) => onChangeTypography({ ...typography, weight })}
                  colors={colors}
                />
              </View>
            </View>
            {sample ? (
              <View style={[styles.sampleBox, { borderColor: colors.line }]}>
                <View
                  style={[
                    styles.sampleHead,
                    { backgroundColor: colors.surfaceRaised, borderBottomColor: colors.line },
                  ]}
                >
                  <Text style={[styles.sampleTag, { color: colors.textMuted }]}>amostra</Text>
                  <Text style={[styles.mono, { color: colors.textMuted }]}>{dateText}</Text>
                </View>
                <Text
                  numberOfLines={3}
                  style={[
                    styles.sampleText,
                    {
                      color: colors.text,
                      fontFamily: fontFamilyNative(typography.family, typography.weight),
                      fontSize: typography.size,
                      lineHeight: noteLineHeight(typography.size),
                    },
                  ]}
                >
                  {sample}
                </Text>
              </View>
            ) : null}
          </Section>

          {mcp ? (
            <Section title="Resumo" colors={colors}>
              <Segment
                value={summaryDetail ?? initialSummaryDetail}
                options={SUMMARY_DETAIL_OPTIONS}
                onChange={(detail) => onChangeSummaryDetail?.(detail)}
                colors={colors}
              />
            </Section>
          ) : null}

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
              <View style={styles.grid}>
                {detailRows.map((pair, index) => (
                  <View
                    key={pair[0].label}
                    style={[
                      styles.gridRow,
                      index > 0 && styles.gridRowLine,
                      { borderTopColor: colors.line },
                    ]}
                  >
                    {pair.map((item) => (
                      <View key={item.label} style={styles.gridCell}>
                        <Text style={[styles.gridLabel, { color: colors.textMuted }]}>
                          {item.label}
                        </Text>
                        <Text style={[styles.gridValue, { color: colors.text }]}>{item.value}</Text>
                      </View>
                    ))}
                    {pair.length === 1 ? <View style={styles.gridCell} /> : null}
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
              <View style={styles.log}>
                {(historyAll ? history : history.slice(0, 3)).map((edit, index) => (
                  <View
                    key={`${edit.at}-${edit.added.join('-')}`}
                    style={[
                      styles.logRow,
                      index > 0 && styles.logRowLine,
                      { borderTopColor: colors.line },
                    ]}
                  >
                    <View style={styles.logTop}>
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
                      <Text
                        style={[styles.diff, { borderTopColor: colors.line }]}
                        numberOfLines={2}
                      >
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
  colors: DesignColors;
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
  colors: DesignColors;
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

function Segment<T extends string>({
  value,
  options,
  onChange,
  colors,
  compact,
}: {
  value: T;
  options: { value: T; label: string; fontFamily?: string; fontWeight?: '300' | '500' | '600' }[];
  onChange: (next: T) => void;
  colors: DesignColors;
  compact?: boolean;
}) {
  return (
    <View style={[compact ? styles.segmentCompact : styles.segment, { borderColor: colors.line }]}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Press
            key={option.value}
            style={[
              compact ? styles.segmentItemCompact : styles.segmentItem,
              active && { backgroundColor: colors.surface },
            ]}
            onPress={() => onChange(option.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={option.label}
          >
            {active ? (
              <View style={[styles.segmentBar, { backgroundColor: colors.primary }]} />
            ) : null}
            <Text
              style={[
                compact ? styles.segmentTextCompact : styles.segmentText,
                { color: active ? colors.text : colors.textMuted },
                option.fontFamily ? { fontFamily: option.fontFamily } : null,
                option.fontWeight ? { fontWeight: option.fontWeight } : null,
              ]}
              numberOfLines={1}
            >
              {option.label}
            </Text>
          </Press>
        );
      })}
    </View>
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
  headerAction: {
    height: designRow.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s6,
    paddingHorizontal: designSpace.s4,
  },
  headerActionText: {
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
  },
  headerText: { flex: 1 },
  headerTitle: { fontWeight: '600', letterSpacing: -0.1 },
  headerSubtitle: { fontSize: 11, marginTop: 1 },
  scroll: { flex: 1 },
  content: { padding: designSpace.s16, gap: designSpace.s12 },
  section: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: designRadius.surface,
    padding: designSpace.s12,
    gap: designSpace.s8,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionLabel: {
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
    fontWeight: '500',
  },
  sectionAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s6,
    minHeight: designRow.touch,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: designSpace.s4,
  },
  sectionActionText: {
    flex: 1,
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
  },
  summary: { fontSize: 12.5, lineHeight: 18 },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: designSpace.s6 },
  spacer: { flex: 1 },
  chip: {
    height: designChip.small,
    paddingHorizontal: designSpace.s8,
    borderRadius: designChip.radius,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  authorChip: {
    height: designControl.md,
    paddingHorizontal: designSpace.s12,
    borderRadius: designChip.radius,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  chipText: { fontSize: 10.5 },
  track: { height: 2, borderRadius: 1, overflow: 'hidden' },
  fill: { height: '100%' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s8,
    minHeight: designRow.touch,
    width: '100%',
  },
  label11: {
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
    width: 74,
  },
  rowValue: { flex: 1, fontSize: designType.body.size },
  tagsRow: { minHeight: designRow.touch, gap: designSpace.s6, justifyContent: 'center' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: designSpace.s4 },
  authorBlock: { gap: designSpace.s4 },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: designSpace.s8 },
  typeRows: { gap: 0 },
  typeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: designSpace.s8,
    minHeight: designRow.touch,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  typeRowFirst: { borderTopWidth: 0 },
  segment: {
    flexDirection: 'row',
    gap: designSpace.s2,
    padding: designSpace.s2,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: designRadius.control,
  },
  segmentCompact: {
    flexDirection: 'row',
    flexShrink: 1,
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
  segmentItemCompact: {
    height: designControl.md,
    flexShrink: 1,
    paddingHorizontal: designSpace.s8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: designRadius.control,
    overflow: 'hidden',
  },
  segmentBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: designState.bar },
  segmentText: { fontSize: designType.body.size },
  segmentTextCompact: {
    fontSize: designType.mono.size,
    letterSpacing: designType.mono.letterSpacing,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s2,
    padding: designSpace.s2,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: designRadius.control,
  },
  stepButton: {
    minWidth: designControl.lg,
    height: designControl.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: designRadius.control,
    paddingHorizontal: designSpace.s6,
  },
  stepText: {
    fontSize: designType.mono.size,
    letterSpacing: designType.mono.letterSpacing,
  },
  stepValue: {
    minWidth: designControl.lg,
    textAlign: 'center',
    fontSize: designType.mono.size,
    fontVariant: ['tabular-nums'],
  },
  sampleBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: designRadius.control,
    overflow: 'hidden',
    marginTop: designSpace.s4,
  },
  sampleHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: designSpace.s12,
    paddingVertical: designSpace.s6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sampleTag: {
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
    fontWeight: '500',
  },
  sampleText: {
    paddingHorizontal: designSpace.s12,
    paddingVertical: designSpace.s12,
  },
  grid: { gap: 0 },
  gridRow: { flexDirection: 'row', gap: designSpace.s12 },
  gridRowLine: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: designSpace.s6,
    paddingTop: designSpace.s6,
  },
  gridCell: { flex: 1, gap: designSpace.s2, paddingVertical: designSpace.s6 },
  gridLabel: {
    fontSize: designType.label.size,
    lineHeight: Math.round(designType.label.size * designType.label.lineHeight),
    letterSpacing: 0.12,
    textTransform: 'uppercase',
    fontWeight: '500',
  },
  gridValue: {
    fontSize: 12.5,
    lineHeight: 17,
    fontVariant: ['tabular-nums'],
  },
  log: { gap: 0 },
  logRow: {
    paddingVertical: designSpace.s6,
    gap: designSpace.s2,
  },
  logRowLine: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  logTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  counts: { flexDirection: 'row', gap: designSpace.s8 },
  count: { fontSize: 10.5, fontVariant: ['tabular-nums'] },
  diff: {
    fontSize: 11,
    lineHeight: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: designSpace.s2,
    paddingTop: designSpace.s4,
  },
  del: { textDecorationLine: 'line-through' },
  add: {},
  link: {
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
  },
  mono: {
    fontSize: designType.mono.size,
    lineHeight: Math.ceil(designType.mono.size * 1.3),
    letterSpacing: designType.mono.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  muted11: { fontSize: designType.mono.size, lineHeight: Math.ceil(designType.mono.size * 1.3) },
});
