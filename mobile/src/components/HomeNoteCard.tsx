import { memo, useMemo } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { Text } from '@/components/AppText';
import { Press } from '@/components/Press';
import { TagChip } from '@/components/TagChip';
import { formatDuration, formatStamp, noteDateIso } from '@/core/format';
import { markdownPreview } from '@/core/richText';
import { displayTitle } from '@/core/title';
import type { Recording } from '@/core/types';
import { designFont, designRadius, designSpace } from '@/theme/design';

import { useDesign } from '@/ui/useDesign';

export interface HomeNoteBusy {
  kind: 'transcription' | 'analysis';
  percent?: number;
  queued?: boolean;
  remote?: boolean;
}

interface HomeNoteCardProps {
  recording: Recording;
  /** Nome do caderno quando a lista e global; com escopo, o cabecalho ja diz. */
  notebookLabel?: string;
  busy?: HomeNoteBusy | null;
  selectedTag?: string | null;
  onToggleTag?(tag: string): void;
  onOpen(id: string): void;
  onLongPress(item: Recording, anchor: { x: number; y: number }): void;
}

/**
 * Cartao da lista de notas: sem marca a esquerda, o titulo e a primeira linha
 * ocupam a largura toda. A data fica no canto superior direito e as tags no
 * canto inferior direito, onde tambem funcionam como filtro da lista.
 *
 * A tag que repete o nome do caderno nao aparece: o caderno ja esta na meta e
 * repetir a mesma palavra no canto era ruido.
 */
export const HomeNoteCard = memo(function HomeNoteCard({
  recording,
  notebookLabel,
  busy = null,
  selectedTag = null,
  onToggleTag,
  onOpen,
  onLongPress,
}: HomeNoteCardProps) {
  const colors = useDesign();
  const hasAudio = Boolean(recording.filePath);
  const preview = useMemo(
    () => markdownPreview(hasAudio ? recording.transcript : recording.text),
    [hasAudio, recording.transcript, recording.text],
  );
  const tags = useMemo(() => {
    const all = recording.tags ?? [];
    if (!notebookLabel) return all;
    const book = notebookLabel.toLowerCase();
    return all.filter((tag) => tag.toLowerCase() !== book);
  }, [recording.tags, notebookLabel]);

  const date = formatStamp(noteDateIso(recording));
  const duration = recording.durationMs ? formatDuration(recording.durationMs) : null;
  const meta = [duration, notebookLabel, recording.archived ? 'arquivada' : null]
    .filter(Boolean)
    .join(' · ');
  const busyText = busy
    ? busy.remote
      ? 'servidor'
      : busy.queued
        ? 'fila'
        : busy.percent !== undefined
          ? `${Math.round(busy.percent)}%`
          : '…'
    : '';
  const busyColor =
    busy?.remote || busy?.queued
      ? colors.textMuted
      : busy?.kind === 'analysis'
        ? colors.info
        : colors.primary;

  const open = () => onOpen(recording.id);
  const longPress = (event: GestureResponderEvent) =>
    onLongPress(recording, { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY });

  return (
    <View style={[styles.card, { borderColor: colors.line, backgroundColor: colors.surfaceAlt }]}>
      <Press style={styles.body} onPress={open} onLongPress={longPress} delayLongPress={350}>
        <View style={styles.top}>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            {displayTitle(recording)}
          </Text>
          {date ? <Text style={[styles.date, { color: colors.textMuted }]}>{date}</Text> : null}
        </View>
        {preview ? (
          <Text style={[styles.preview, { color: colors.text }]} numberOfLines={1}>
            {preview}
          </Text>
        ) : null}
      </Press>

      <View style={styles.footer}>
        <Press
          style={styles.metaPress}
          onPress={open}
          onLongPress={longPress}
          delayLongPress={350}
        >
          {meta ? (
            <Text style={[styles.meta, { color: colors.textMuted }]} numberOfLines={1}>
              {meta}
            </Text>
          ) : null}
          {busy ? <Text style={[styles.busy, { color: busyColor }]}>{busyText}</Text> : null}
        </Press>

        {tags.length > 0 ? (
          <View style={styles.tags}>
            {tags.map((tag) => (
              <TagChip
                key={tag.toLowerCase()}
                name={tag}
                size="xs"
                selected={selectedTag?.toLowerCase() === tag.toLowerCase()}
                onPress={() => onToggleTag?.(tag)}
              />
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: designRadius.surface,
    overflow: 'hidden',
  },
  body: {
    padding: designSpace.s8,
    gap: designSpace.s2,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: designSpace.s8,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontFamily: designFont.semibold,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: 'normal',
  },
  date: {
    flexShrink: 0,
    fontFamily: designFont.monoStack,
    fontSize: 9,
    lineHeight: 12,
    letterSpacing: 0.02,
    fontVariant: ['tabular-nums'],
  },
  preview: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 15,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: designSpace.s6,
    paddingHorizontal: designSpace.s8,
    paddingBottom: designSpace.s8,
  },
  metaPress: {
    flexShrink: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s4,
  },
  meta: {
    flexShrink: 1,
    fontFamily: designFont.monoStack,
    fontSize: 9,
    lineHeight: 10,
    letterSpacing: 0.02,
    fontVariant: ['tabular-nums'],
  },
  busy: {
    fontFamily: designFont.monoStack,
    fontSize: 9,
    lineHeight: 10,
    fontVariant: ['tabular-nums'],
  },
  tags: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 3,
  },
});
