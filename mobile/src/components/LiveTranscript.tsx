/**
 * Previa do texto gerado durante a gravacao.
 *
 * O componente assina os paragrafos ao vivo por conta propria: a tela de
 * gravacao (cronometro, onda, controles) nao re-renderiza a cada atualizacao
 * do servico. Sem paragrafo, nada e desenhado.
 *
 * O desenho e quieto de proposito: no maximo quatro linhas de texto, cor
 * secundaria, sem caixa, borda ou titulo. O texto quebra sozinho; o que nao
 * cabe sai pelo topo da faixa (sem reticencias), priorizando a fala recente. O
 * texto novo sobe do rodape e aparece devagar; o antigo sobe, apaga e sai. A
 * tela reserva a altura da faixa (`LIVE_TRANSCRIPT_HEIGHT`), entao o texto nao
 * empurra os controles nem cobre a onda quando comeca a chegar.
 */

import { useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { Text } from '@/components/AppText';
import { subscribeLiveTranscript } from '@/services/localTranscription';
import { designType } from '@/theme/design';
import { useDesign } from '@/ui/useDesign';

/** Quantos paragrafos a previa mostra; os mais antigos saem. */
export const MAX_LIVE_PARAGRAPHS = 3;

/**
 * Linhas visiveis da previa. O texto quebra sozinho e o excedente fica para
 * fora da faixa (cortado pelo topo), sem reticencias: o que interessa e a fala
 * mais recente, que fica embaixo.
 */
export const LIVE_TRANSCRIPT_LINES = 4;

const LIVE_FONT_SIZE = designType.title.size;
const LIVE_LINE_HEIGHT = LIVE_FONT_SIZE * designType.title.lineHeight;

/**
 * Altura fixa da faixa de texto. A tela de gravacao usa este valor para
 * reservar o espaco: nada pula quando o primeiro paragrafo chega.
 */
export const LIVE_TRANSCRIPT_HEIGHT = LIVE_LINE_HEIGHT * LIVE_TRANSCRIPT_LINES;

/** Movimento curto: o texto novo sobe 12 dp e o antigo sai pelo mesmo tanto. */
const RISE = 12;
const ENTER_MS = 520;
const EXIT_MS = 460;
const SHIFT_MS = 420;

type MotionModule = typeof import('react-native-reanimated');

let motionModule: MotionModule | null = null;

/**
 * O Reanimated so e carregado quando existe texto para animar. A tela de
 * gravacao e os testes dela nao pagam o runtime de worklets a toa, e uma
 * previa vazia nao precisa de animacao nenhuma.
 */
function motion(): MotionModule {
  if (!motionModule) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    motionModule = require('react-native-reanimated') as MotionModule;
  }
  return motionModule;
}

interface Line {
  key: string;
  text: string;
}

function toLines(paragraphs: readonly string[]): Line[] {
  return paragraphs
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .slice(-MAX_LIVE_PARAGRAPHS)
    // Chave pela posicao: o parcial do Vosk muda a cada ~1 s, e uma chave por
    // texto reanimava a faixa toda a cada palavra (parecia piscar). Texto muda
    // no lugar; a animacao fica so para quando um paragrafo entra ou sai.
    .map((text, index) => ({ key: String(index), text }));
}

function sameLines(current: readonly Line[], next: readonly Line[]): boolean {
  return (
    current.length === next.length &&
    current.every((line, index) => line.key === next[index].key && line.text === next[index].text)
  );
}

export function LiveTranscript({ recordingId }: { recordingId?: string | null }) {
  const [lines, setLines] = useState<Line[]>([]);

  useEffect(() => {
    if (!recordingId) return;
    return subscribeLiveTranscript(recordingId, (paragraphs) => {
      const next = toLines(paragraphs);
      setLines((current) => (sameLines(current, next) ? current : next));
    });
  }, [recordingId]);

  if (lines.length === 0) return null;

  return <TranscriptLines lines={lines} />;
}

function TranscriptLines({ lines }: { lines: readonly Line[] }) {
  const colors = useDesign();
  // Ambos vem do objeto do modulo: `useReducedMotion` e export nomeado, nao
  // propriedade do componente `Animated`.
  const { default: Animated, useReducedMotion } = motion();
  const reducedMotion = useReducedMotion();

  const animations = useMemo(() => {
    const { Easing, FadeInUp, FadeOutUp, LinearTransition } = motion();
    return {
      enter: FadeInUp.duration(ENTER_MS)
        .easing(Easing.out(Easing.cubic))
        .withInitialValues({ transform: [{ translateY: RISE }] }),
      exit: FadeOutUp.duration(EXIT_MS)
        .easing(Easing.in(Easing.cubic))
        .withTargetValues({ transform: [{ translateY: -RISE }] }),
      shift: LinearTransition.duration(SHIFT_MS).easing(Easing.inOut(Easing.cubic)),
    };
  }, []);

  return (
    <Animated.View
      testID="live-transcript"
      style={styles.list}
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      accessibilityLabel="Transcrição ao vivo"
    >
      {lines.map((line) => (
        <Animated.View
          key={line.key}
          testID="live-transcript-item"
          entering={reducedMotion ? undefined : animations.enter}
          exiting={reducedMotion ? undefined : animations.exit}
          layout={reducedMotion ? undefined : animations.shift}
          style={styles.line}
        >
          <Text
            testID="live-transcript-line"
            style={[styles.text, { color: colors.textMuted }]}
          >
            {line.text}
          </Text>
        </Animated.View>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  list: {
    width: '100%',
    height: LIVE_TRANSCRIPT_HEIGHT,
    // O texto cresce para baixo; com a faixa ancorada embaixo, a fala antiga
    // sai pelo topo em vez de sumir numa reticencia no fim.
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  line: { width: '100%' },
  text: {
    fontSize: LIVE_FONT_SIZE,
    fontWeight: designType.body.weight,
    lineHeight: LIVE_LINE_HEIGHT,
    letterSpacing: 0,
    textAlign: 'center',
  },
});
