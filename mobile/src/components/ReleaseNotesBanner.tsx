/**
 * Banner de novidades da versao, uma vez por atualizacao.
 *
 * O bundle novo chega por OTA; na primeira abertura depois dele este banner
 * aparece com o resumo do que mudou. "Ver" abre a lista completa; fechar ou
 * tocar em "Entendi" grava a versao vista no banco do aparelho.
 */

import { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Text } from '@/components/AppText';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/Button';
import { Press } from '@/components/Press';
import { CURRENT_RELEASE, RELEASE_SEEN_KEY } from '@/core/releaseNotes';
import { getAppFlag, setAppFlag } from '@/services/db';
import {
  designRow,
  designSpace,
  designType,
} from '@/theme/design';
import { Icon } from '@/ui/icons';
import { useDesign } from '@/ui/useDesign';
import { useThemedStyles } from '@/theme/ThemeContext';
import { defineStyles } from '@/theme/themedStyles';
import { baseColors, radius } from '@/theme/tokens';

export function ReleaseNotesBanner() {
  const colors = useDesign();
  const styles = useThemedStyles(baseStyles);
  const [visible, setVisible] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    getAppFlag(RELEASE_SEEN_KEY)
      .then((seen) => {
        if (alive) setVisible(seen !== CURRENT_RELEASE.version);
      })
      .catch(() => {
        // Sem banco ainda: mostra; o pior caso e ver as novidades de novo.
        if (alive) setVisible(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const acknowledge = useCallback(() => {
    setOpen(false);
    setVisible(false);
    void setAppFlag(RELEASE_SEEN_KEY, CURRENT_RELEASE.version).catch(() => undefined);
  }, []);

  if (!visible) return null;

  return (
    <>
      <View style={styles.banner} accessibilityRole="alert">
        <Icon name="bell" size={14} color={colors.primary} />
        <Text style={styles.bannerText} numberOfLines={1}>
          Novidades {CURRENT_RELEASE.version}
        </Text>
        <Press
          onPress={() => setOpen(true)}
          style={styles.action}
          accessibilityRole="button"
          accessibilityLabel="Ver novidades"
        >
          <Text style={styles.actionText}>Ver</Text>
        </Press>
        <Press
          onPress={acknowledge}
          style={styles.close}
          accessibilityRole="button"
          accessibilityLabel="Dispensar novidades"
        >
          <Icon name="close" size={14} color={colors.textMuted} />
        </Press>
      </View>

      <BottomSheet
        visible={open}
        onClose={acknowledge}
        cardStyle={styles.sheet}
        accessibilityLabel="Fechar novidades"
      >
        <Text style={styles.sheetTitle}>{CURRENT_RELEASE.title}</Text>
        <Text style={styles.sheetVersion}>Versão {CURRENT_RELEASE.version}</Text>
        <ScrollView
          style={styles.list}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        >
          {CURRENT_RELEASE.items.map((item) => (
            <View key={item} style={styles.item}>
              <View style={styles.bullet} />
              <Text style={styles.itemText}>{item}</Text>
            </View>
          ))}
        </ScrollView>
        <Button label="Entendi" onPress={acknowledge} />
      </BottomSheet>
    </>
  );
}

const baseStyles = defineStyles({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s12,
    minHeight: designRow.touch,
    paddingLeft: designSpace.s16,
    paddingRight: designSpace.s8,
    backgroundColor: baseColors.surfaceElevated,
    borderBottomWidth: 1,
    borderBottomColor: baseColors.border,
  },
  bannerText: { flex: 1, color: baseColors.text, fontSize: designType.body.size },
  action: {
    paddingHorizontal: designSpace.s12,
    height: designRow.touch,
    justifyContent: 'center',
  },
  actionText: {
    color: baseColors.accent,
    fontSize: designType.label.size,
    fontWeight: '700',
    letterSpacing: designType.label.letterSpacing,
    textTransform: 'uppercase',
  },
  close: {
    width: designRow.touch,
    height: designRow.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheet: {
    maxHeight: '82%',
    gap: designSpace.s12,
    paddingHorizontal: designSpace.s16,
    paddingTop: designSpace.s16,
    paddingBottom: designSpace.s24,
  },
  sheetTitle: { color: baseColors.text, fontSize: designType.title.size, fontWeight: '700' },
  sheetVersion: { color: baseColors.textSecondary, fontSize: designType.mono.size },
  list: { flexGrow: 0 },
  listContent: { gap: designSpace.s12, paddingBottom: designSpace.s8 },
  item: { flexDirection: 'row', gap: designSpace.s8 },
  bullet: {
    width: 5,
    height: 5,
    borderRadius: radius.md,
    marginTop: 7,
    backgroundColor: baseColors.accent,
  },
  itemText: {
    flex: 1,
    color: baseColors.text,
    fontSize: designType.body.size,
    lineHeight: designType.body.size * designType.body.lineHeight,
  },
});
