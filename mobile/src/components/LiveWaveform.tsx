/**
 * Onda da gravacao.
 *
 * A onda nasce no centro e cresce para os lados, como o gravador do aparelho:
 * a amostra mais nova fica no meio e as antigas se afastam em distancia igual
 * para a esquerda e para a direita.
 *
 * O JS entrega o nivel do microfone numa fila compartilhada, a cada `SAMPLE_MS`;
 * nao ha `setState` por amostra nem render da tela. O desenho inteiro e um
 * unico `Path` SVG, redesenhado por `useAnimatedProps` na thread de UI. Sem
 * `useFrameCallback`: nenhum trabalho por quadro, so uma amostra de cada vez.
 */

import { useEffect, useRef, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedProps, useSharedValue } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import {
  BAR_GAP,
  MIN_LEVEL,
  SAMPLE_MS,
  growingWavePath,
} from '@/components/liveWaveAnimation';
import {
  createMeterTrack,
  levelFromTrack,
  METER_SILENCE_DB,
  smoothMetering,
  trackMeter,
  type MeterTrack,
} from '@/core/waveform';
import { useTheme } from '@/theme/ThemeContext';

/** Quantas amostras a fita guarda no meio caminho da tela. */
const DEFAULT_BARS = 48;

const AnimatedPath = Animated.createAnimatedComponent(Path);

interface LiveWaveformProps {
  /** Gravando (a onda amostra). Fora disso, as barras ficam no minimo. */
  active: boolean;
  /** Pausado: mantem as barras, mais discretas. */
  paused?: boolean;
  /**
   * Le o nivel do microfone em dB na hora da amostra. O componente amostra, no
   * ritmo dele, sem re-renderizar a tela.
   */
  sampleMetering?: () => number;
  bars?: number;
  height?: number;
  color?: string;
}

export function LiveWaveform({
  active,
  paused = false,
  sampleMetering,
  bars = DEFAULT_BARS,
  height = 120,
  color,
}: LiveWaveformProps) {
  const { colors } = useTheme();
  const barColor = color ?? colors.accent;

  const [width, setWidth] = useState(0);
  // A fita ocupa so a metade esquerda da area: a amostra nova fica no centro e
  // as antigas caminham para a esquerda.
  const step = width > 0 ? width / 2 / Math.max(1, bars) : 0;
  const barWidth = Math.max(1.5, step - BAR_GAP);
  const maxBarHeight = Math.max(6, height * 0.9);

  /**
   * Niveis da fita (mais antiga -> mais nova). Comeca vazia: a primeira
   * amostra nasce no centro e as seguintes crescem para os lados.
   */
  const levels = useSharedValue<number[]>([MIN_LEVEL]);
  const stepS = useSharedValue(0);
  /** Envelope em dB: ataque imediato e queda suave entre as amostras. */
  const envelopeDb = useRef(METER_SILENCE_DB);
  /**
   * Faixa observada (ruido -> pico). E o que da sensibilidade: a fala chega ao
   * topo mesmo num aparelho que mede baixo.
   */
  const track = useRef<MeterTrack | null>(null);

  useEffect(() => {
    stepS.value = step;
  }, [step, stepS]);

  // Gravacao nova (ou parada): fita no minimo e sem faixa acumulada.
  useEffect(() => {
    if (active) return;
    // Um unico traco no centro: a onda nasce dali quando a gravacao comeca.
    levels.value = [MIN_LEVEL];
    envelopeDb.current = METER_SILENCE_DB;
    track.current = null;
  }, [active, bars, levels]);

  // Amostragem no JS, sem estado: a amostra entra na fita compartilhada e o
  // `useAnimatedProps` redesenha o path na UI.
  useEffect(() => {
    if (!active || paused || !sampleMetering) return undefined;
    let last = Date.now();
    let tick = 0;
    let metering = METER_SILENCE_DB;
    envelopeDb.current = METER_SILENCE_DB;
    const timer = setInterval(() => {
      const now = Date.now();
      const delta = now - last;
      last = now;
      // `getStatus` e uma chamada JSI sincrona que faz IPC de permissao e le
      // maxAmplitude no thread de JS. Amostrar a 20 Hz saturava o JS e a onda
      // virava foto; a fita continua a 20 Hz, mas o medidor e lido a 5 Hz.
      if (tick % 4 === 0) metering = sampleMetering();
      tick += 1;
      envelopeDb.current = smoothMetering(envelopeDb.current, metering, delta);
      const previous = track.current;
      const next = previous
        ? trackMeter(previous, metering, delta)
        : createMeterTrack(metering);
      track.current = next;
      const level = Math.min(1, Math.max(MIN_LEVEL, levelFromTrack(next, envelopeDb.current)));
      // A amostra nova entra no fim (centro); a mais antiga sai quando a fita
      // enche.
      levels.value = [...levels.value, level].slice(-bars);
    }, SAMPLE_MS);
    return () => clearInterval(timer);
  }, [active, paused, sampleMetering, levels, bars]);

  /** O desenho so muda quando a fita muda (uma vez por amostra). */
  const pathProps = useAnimatedProps(() => ({
    d: growingWavePath(levels.value, stepS.value, height, maxBarHeight, width),
  }));

  const handleLayout = (event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  };

  return (
    <View
      testID="live-waveform"
      style={{ width: '100%', height, opacity: paused ? 0.45 : 1, overflow: 'hidden' }}
      onLayout={handleLayout}
      accessible={false}
    >
      <Svg width={width} height={height} testID="live-waveform-svg">
        <Defs>
          {/* A onda nasce nitida no centro e desbota ao se afastar para a
              esquerda, como uma fita que sai do meio. */}
          <LinearGradient id="live-wave-fade" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={barColor} stopOpacity="0.15" />
            <Stop offset="0.5" stopColor={barColor} stopOpacity="1" />
            <Stop offset="1" stopColor={barColor} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <AnimatedPath
          testID="wave-path"
          animatedProps={pathProps}
          stroke="url(#live-wave-fade)"
          strokeWidth={barWidth}
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
    </View>
  );
}
