/**
 * Banner de atualizacao.
 *
 * OTA: o bundle novo ja foi baixado e so falta reiniciar.
 * Nativo: o APK novo foi anunciado; o primeiro toque baixa e abre o instalador.
 * Texto curto: o numero na frente, a acao atras; nenhuma explicacao na tela.
 */

import { View } from 'react-native';

import { Text } from '@/components/AppText';
import { Press } from '@/components/Press';
import { backgroundPaused } from '@/services/noteVisibility';
import { useAppUpdate } from '@/state/useAppUpdate';
import { useNativeUpdate } from '@/state/useNativeUpdate';
import { useRecording } from '@/state/RecordingContext';
import {
  designFont,
  designMeter,
  designRow,
  designSpace,
  designType,
} from '@/theme/design';
import { Icon, type IconName } from '@/ui/icons';
import { useDesign } from '@/ui/useDesign';

interface BannerView {
  icon: IconName;
  label: string;
  action: string | null;
  actionLabel: string | null;
  onAction: (() => void) | null;
  onDismiss: () => void;
  highlighted: boolean;
}

export function UpdateBanner() {
  const colors = useDesign();
  const update = useAppUpdate();
  const native = useNativeUpdate();
  const recording = useRecording();

  const busy = Boolean(recording.active) || recording.starting || backgroundPaused();
  const nativeActive = native.phase !== 'idle';
  const percent =
    native.phase === 'downloading'
      ? Math.round(Math.min(1, Math.max(0, native.progress ?? 0)) * 100)
      : update.progress === null
        ? null
        : Math.round(Math.min(1, Math.max(0, update.progress)) * 100);

  if (!nativeActive && !update.ready && !update.downloading) return null;

  let view: BannerView;
  if (nativeActive) {
    view = nativeView(native, native.version, percent);
  } else {
    view = {
      icon: 'sync',
      label: update.ready
        ? 'Atualização pronta'
        : `Baixando${percent === null ? '' : ` · ${percent}%`}`,
      action: update.ready ? 'Reiniciar' : null,
      actionLabel: 'Reiniciar para atualizar',
      onAction: update.ready ? () => void update.restart() : null,
      onDismiss: update.dismiss,
      highlighted: update.ready,
    };
  }

  const run = () => {
    // Atualizar no meio de uma nota ou de uma gravacao perde o que esta na tela.
    if (busy) return;
    view.onAction?.();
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
      accessibilityLabel={view.label}
    >
      <Icon
        name={view.icon}
        size={14}
        color={view.highlighted ? colors.primary : colors.textMuted}
      />
      <Text
        style={{
          flex: 1,
          color: view.highlighted ? colors.text : colors.textMuted,
          fontSize: designType.body.size,
        }}
      >
        {view.label}
      </Text>

      {view.action ? (
        <Press
          onPress={run}
          disabled={busy}
          style={{
            paddingHorizontal: designSpace.s12,
            height: designRow.touch,
            justifyContent: 'center',
          }}
          accessibilityRole="button"
          accessibilityLabel={view.actionLabel ?? undefined}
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
            {view.action}
          </Text>
        </Press>
      ) : null}

      <Press
        onPress={view.onDismiss}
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

      {native.phase === 'downloading' || update.downloading ? (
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

function nativeView(
  native: ReturnType<typeof useNativeUpdate>,
  version: string | null,
  percent: number | null,
): BannerView {
  const name = version ? `Atualização ${version}` : 'Atualização do app';
  switch (native.phase) {
    case 'downloading':
      return {
        icon: 'cloud',
        label: `Baixando${percent === null ? '' : ` · ${percent}%`}`,
        action: null,
        actionLabel: null,
        onAction: null,
        onDismiss: native.dismiss,
        highlighted: false,
      };
    case 'verifying':
      return {
        icon: 'cloud',
        label: 'Verificando atualização',
        action: null,
        actionLabel: null,
        onAction: null,
        onDismiss: native.dismiss,
        highlighted: false,
      };
    case 'permission':
      return {
        icon: 'alert',
        label: 'Permita instalar apps',
        action: 'Permitir',
        actionLabel: 'Permitir instalação',
        onAction: () => void native.openSettings(),
        onDismiss: native.dismiss,
        highlighted: true,
      };
    case 'ready':
      return {
        icon: 'cloud',
        label: `${name} pronta`,
        action: 'Instalar',
        actionLabel: 'Instalar atualização',
        onAction: () => void native.install(),
        onDismiss: native.dismiss,
        highlighted: true,
      };
    case 'error':
      return {
        icon: 'alert',
        label: 'Falha ao atualizar',
        action: 'Tentar',
        actionLabel: 'Tentar atualizar de novo',
        onAction: () => void native.update(),
        onDismiss: native.dismiss,
        highlighted: true,
      };
    default:
      return {
        icon: 'cloud',
        label: name,
        action: 'Atualizar',
        actionLabel: 'Baixar atualização',
        onAction: () => void native.update(),
        onDismiss: native.dismiss,
        highlighted: true,
      };
  }
}
