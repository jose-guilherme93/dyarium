/**
 * Banner de atualizacao OTA.
 *
 * Aparece quando o bundle novo ja foi baixado e so falta reiniciar. Enquanto
 * baixa, mostra o progresso no mesmo lugar. Texto curto: o numero na frente, a
 * acao atras; nenhuma explicacao na tela.
 */

import { View } from 'react-native';

import { Text } from '@/components/AppText';
import { Press } from '@/components/Press';
import { backgroundPaused } from '@/services/noteVisibility';
import { useAppUpdate } from '@/state/useAppUpdate';
import { useRecording } from '@/state/RecordingContext';
import {
  designFont,
  designMeter,
  designRow,
  designSpace,
  designType,
} from '@/theme/design';
import { Icon } from '@/ui/icons';
import { useDesign } from '@/ui/useDesign';

export function UpdateBanner() {
  const colors = useDesign();
  const update = useAppUpdate();
  const recording = useRecording();

  const busy = Boolean(recording.active) || recording.starting;
  const percent =
    update.progress === null ? null : Math.round(Math.min(1, Math.max(0, update.progress)) * 100);

  if (!update.ready && !update.downloading) return null;

  const label = update.ready ? 'Atualização pronta' : `Baixando${percent === null ? '' : ` · ${percent}%`}`;

  const restart = () => {
    // Reiniciar no meio de uma nota ou de uma gravacao perde o que esta na tela.
    if (busy || backgroundPaused()) return;
    void update.restart();
  };

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: designSpace.s12,
        minHeight: designRow.touch,
        paddingLeft: designSpace.s16,
        paddingRight: designSpace.s8,
        backgroundColor: colors.surfaceAlt,
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
      }}
      accessibilityRole="alert"
      accessibilityLabel={label}
    >
      <Icon name="sync" size={14} color={update.ready ? colors.primary : colors.textMuted} />
      <Text
        style={{
          flex: 1,
          color: update.ready ? colors.text : colors.textMuted,
          fontSize: designType.body.size,
        }}
      >
        {label}
      </Text>

      {update.ready ? (
        <Press
          onPress={restart}
          disabled={busy}
          style={{
            paddingHorizontal: designSpace.s12,
            height: designRow.touch,
            justifyContent: 'center',
          }}
          accessibilityRole="button"
          accessibilityLabel="Reiniciar para atualizar"
          accessibilityState={{ disabled: busy }}
        >
          <Text
            style={{
              color: busy ? colors.textMuted : colors.primary,
              fontFamily: designFont.semibold,
              fontSize: designType.label.size,
              textTransform: 'uppercase',
              letterSpacing: designType.label.letterSpacing,
            }}
          >
            Reiniciar
          </Text>
        </Press>
      ) : null}

      {update.ready ? (
        <Press
          onPress={update.dismiss}
          style={{
            width: designRow.touch,
            height: designRow.touch,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          accessibilityRole="button"
          accessibilityLabel="Depois"
        >
          <Icon name="close" size={14} color={colors.textMuted} />
        </Press>
      ) : null}

      {update.downloading ? (
        <View
          style={{
            position: 'absolute',
            left: 0,
            bottom: 0,
            height: designMeter.height,
            width: `${percent ?? 0}%`,
            backgroundColor: colors.primary,
          }}
        />
      ) : null}
    </View>
  );
}
