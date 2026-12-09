/**
 * Onda do audio com a posicao: toque ou arraste em qualquer ponto para pular
 * para aquele trecho.
 *
 * As barras ja tocadas usam a cor de destaque e o resto fica no tom neutro,
 * como o Telegram desenha um audio. Enquanto o dedo esta na tela mostramos a
 * posicao dele; o seek real acontece ao soltar, para nao inundar o player de
 * comandos. A forma da onda vem so de `seed` e `bars` em `waveformBars`: ela e
 * estavel por audio e nao muda quando a transcricao (segmentos) chega. O
 * desenho inteiro e um SVG com dois `Path` (tocado e restante); um tick do
 * player recalcula dois `d`, nao ~88 views.
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type View as ViewType,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { formatDuration } from '@/core/format';
import { WAVE_BARS, waveformBars } from '@/core/waveform';
import type { TranscriptSegment } from '@/core/types';
import { useTheme, useThemedStyles } from '@/theme/ThemeContext';
import { defineStyles } from '@/theme/themedStyles';

const BAR_GAP = 1;
const MIN_BAR = 2.5;

/** Arredonda para uma casa: o `d` fica estavel entre renders. */
function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Posicao horizontal do toque dentro da onda, em dp.
 *
 * `locationX` vem relativo ao alvo do evento, que pode ser uma barra da onda e
 * nao a onda inteira: usar o `pageX` menos a origem medida da view e o que
 * garante que o toque caia onde o dedo encostou. Sem a origem (primeiro
 * layout), o `locationX` ainda serve.
 */
export function waveTouchX(
  pageX: number | undefined,
  locationX: number | undefined,
  originX: number | null,
): number | null {
  if (originX != null && Number.isFinite(pageX)) return (pageX as number) - originX;
  if (Number.isFinite(locationX)) return locationX as number;
  return null;
}

interface AudioWaveformProps {
  /** Semente estavel da onda: a referencia do audio. */
  seed: string;
  /** Posicao atual em segundos. */
  current: number;
  /** Duracao total em segundos (0 desabilita a interacao). */
  duration: number;
  /**
   * Mantido por compatibilidade da API. A forma da onda vem so de `seed` e
   * `bars`: os segmentos mudam com a transcricao e nao podem mexer no desenho.
   */
  segments?: readonly TranscriptSegment[];
  bars?: number;
  height?: number;
  /** Rotulo de acessibilidade; o valor lido completa a frase. */
  label?: string;
  onSeek: (seconds: number) => void;
  /** Posicao sob o dedo (null quando soltou): o texto do tempo acompanha. */
  onScrubChange?: (seconds: number | null) => void;
}

export function AudioWaveform({
  seed,
  current,
  duration,
  bars = WAVE_BARS,
  height = 48,
  label = 'Posição do áudio',
  onSeek,
  onScrubChange,
}: AudioWaveformProps) {
  const styles = useThemedStyles(baseStyles);
  const { colors } = useTheme();

  const [width, setWidth] = useState(0);
  const [scrub, setScrub] = useState<number | null>(null);
  const scrubRef = useRef<number | null>(null);
  const hitRef = useRef<ViewType>(null);
  /** Origem absoluta da onda, para converter `pageX` em posicao na barra. */
  const originX = useRef<number | null>(null);

  // A forma e estavel por audio: so a semente e a contagem de barras entram.
  // A transcricao (segmentos) e a duracao mudam depois da montagem e nao podem
  // redesenhar a onda.
  const levels = useMemo(() => waveformBars(seed, bars), [seed, bars]);

  const total = duration > 0 ? duration : 0;
  const position = Math.min(total, Math.max(0, scrub ?? current));
  const progress = total > 0 ? position / total : 0;
  const step = width > 0 ? width / bars : 0;
  // Um traco por barra, com o vao do desenho reservado dentro do passo.
  const strokeWidth = step > 0 ? Math.max(1, step - BAR_GAP) : 1;
  const barHeight = Math.max(MIN_BAR, height - 6);

  // Duas partes so: as barras ja tocadas (accent) e o resto (borderStrong).
  // Um `Path` por parte troca o custo de ~88 views por tick do player por dois
  // `d` recalculados.
  const { playedPath, restPath } = useMemo(() => {
    const middle = height / 2;
    let played = '';
    let rest = '';
    if (step > 0) {
      for (let index = 0; index < levels.length; index += 1) {
        const x = step / 2 + index * step;
        const bar = Math.max(MIN_BAR, levels[index] * barHeight);
        const half = bar / 2;
        const segment = `M${round(x)} ${round(middle - half)}V${round(middle + half)}`;
        const isPlayed = total > 0 && (index + 0.5) / levels.length <= progress;
        if (isPlayed) played += segment;
        else rest += segment;
      }
    }
    return { playedPath: played, restPath: rest };
  }, [levels, progress, step, height, barHeight, total]);

  const measureOrigin = useCallback(() => {
    hitRef.current?.measureInWindow((x) => {
      originX.current = Number.isFinite(x) ? x : null;
    });
  }, []);

  const update = (event: GestureResponderEvent) => {
    const { pageX, locationX } = event.nativeEvent;
    const x = waveTouchX(pageX, locationX, originX.current);
    if (x === null || width <= 0 || duration <= 0) return;
    const ratio = Math.min(1, Math.max(0, x / width));
    const value = ratio * duration;
    scrubRef.current = value;
    setScrub(value);
    onScrubChange?.(value);
  };

  const release = () => {
    const value = scrubRef.current;
    scrubRef.current = null;
    setScrub(null);
    onScrubChange?.(null);
    if (__DEV__ && value !== null) {
      console.log(
        `[audio] onda soltou ${value.toFixed(1)}s (largura ${width.toFixed(0)} origem ${originX.current ?? 'n/d'})`,
      );
    }
    if (value !== null) onSeek(value);
  };

  const handleLayout = (event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
    measureOrigin();
  };

  /** TalkBack nao arrasta a onda: incrementar/decrementar anda 10 s. */
  const nudge = (delta: number) => {
    if (total <= 0) return;
    onSeek(Math.min(total, Math.max(0, position + delta)));
  };

  return (
    <View
      ref={hitRef}
      style={[styles.hit, { height }]}
      onLayout={handleLayout}
      onStartShouldSetResponder={() => duration > 0}
      onMoveShouldSetResponder={() => duration > 0}
      onResponderGrant={update}
      onResponderMove={update}
      onResponderRelease={release}
      onResponderTerminate={release}
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{
        min: 0,
        max: Math.round(total),
        now: Math.round(position),
        text: formatDuration(position * 1000),
      }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => {
        nudge(event.nativeEvent.actionName === 'increment' ? 10 : -10);
      }}
    >
      <Svg testID="wave-bars" width={width} height={height} pointerEvents="none">
        <Path
          testID="wave-bars-rest"
          d={restPath}
          stroke={colors.borderStrong}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          fill="none"
        />
        <Path
          testID="wave-bars-played"
          d={playedPath}
          stroke={colors.accent}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
    </View>
  );
}

const baseStyles = defineStyles({
  hit: { justifyContent: 'center' },
});
