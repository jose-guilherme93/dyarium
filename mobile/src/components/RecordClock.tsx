/**
 * Data e hora de agora, na tela de gravacao.
 *
 * O relogio vive em um componente proprio: ele muda a cada segundo e nao pode
 * re-renderizar a tela inteira (waveform, controles) junto. Aqui ele e so a
 * referencia pequena em mono abaixo do cronometro da gravacao, que e outra
 * coisa e fica no `RecordTimer`.
 */

import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
import { formatClock } from '@/core/format';
import { fontFamilyNative } from '@/core/typography';
import { designSpace, designType } from '@/theme/design';

import { useDesign } from '@/ui/useDesign';

export function RecordClock() {
  const colors = useDesign();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const { date, time } = formatClock(now);

  return (
    <View style={styles.row}>
      <Text
        testID="record-clock-date"
        style={[styles.text, { color: colors.textMuted }]}
      >
        {date}
      </Text>
      <Text
        testID="record-clock-time"
        style={[styles.text, { color: colors.textMuted }]}
      >
        {time}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: designSpace.s6,
  },
  text: {
    fontSize: designType.mono.size,
    fontWeight: '500',
    letterSpacing: designType.mono.letterSpacing,
    fontVariant: ['tabular-nums'],
    fontFamily: fontFamilyNative('mono'),
  },
});
