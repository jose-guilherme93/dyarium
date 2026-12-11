import { act, render, screen } from '@testing-library/react-native';

import { subscribeLiveTranscript } from '@/services/localTranscription';
import { designColors, designType } from '@/theme/design';

import { LIVE_TRANSCRIPT_HEIGHT, LiveTranscript } from '../LiveTranscript';

// O Reanimated real nao inicializa no Jest. Os builders devolvem objetos vazios
// e o `Animated.View` vira uma View comum: o teste olha o texto, a assinatura e
// a acessibilidade, nao o quadro.
let mockReducedMotion = false;

jest.mock('react-native-reanimated', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  // Cada metodo devolve o proprio encadeavel, como no modulo real.
  const chain: Record<string, unknown> = {};
  chain.easing = () => chain;
  chain.withInitialValues = () => chain;
  chain.withTargetValues = () => chain;
  const builder = { duration: () => chain };
  return {
    __esModule: true,
    default: { View },
    // Export nomeado, como no modulo real: o componente le daqui, nunca do
    // objeto `Animated`.
    useReducedMotion: () => mockReducedMotion,
    Easing: {
      cubic: (value: number) => value,
      in: (easing: unknown) => easing,
      inOut: (easing: unknown) => easing,
      out: (easing: unknown) => easing,
    },
    FadeInUp: builder,
    FadeOutUp: builder,
    LinearTransition: builder,
  };
});

jest.mock('@/services/localTranscription', () => ({
  subscribeLiveTranscript: jest.fn(),
}));

const subscribe = subscribeLiveTranscript as jest.MockedFunction<typeof subscribeLiveTranscript>;

let send: ((paragraphs: string[]) => void) | null = null;
let unsubscribe: jest.Mock;

beforeEach(() => {
  mockReducedMotion = false;
  send = null;
  unsubscribe = jest.fn();
  subscribe.mockReset();
  // O servico real chama o ouvinte na hora, com os paragrafos atuais.
  subscribe.mockImplementation((_id, listener) => {
    send = listener;
    listener([]);
    return unsubscribe;
  });
});

function lines(): string[] {
  return screen
    .getAllByTestId('live-transcript-line')
    .map((node) => String(node.props.children));
}

describe('LiveTranscript', () => {
  it('nao desenha nada antes de existir texto', () => {
    render(<LiveTranscript recordingId="rec_1" />);

    expect(subscribe).toHaveBeenCalledWith('rec_1', expect.any(Function));
    expect(screen.queryByTestId('live-transcript')).toBeNull();
  });

  it('nao assina sem gravacao ativa', () => {
    render(<LiveTranscript recordingId={null} />);

    expect(subscribe).not.toHaveBeenCalled();
    expect(screen.queryByTestId('live-transcript')).toBeNull();
  });

  it('mostra os tres ultimos paragrafos, do mais antigo ao mais novo', () => {
    render(<LiveTranscript recordingId="rec_1" />);

    act(() => send?.(["um", "dois", "três", "quatro"]));

    expect(screen.getByTestId('live-transcript')).toBeTruthy();
    expect(lines()).toEqual(["dois", "três", "quatro"]);
    expect(screen.queryByText("um")).toBeNull();
  });

  it('usa o texto secundario do design, maior, sem caixa nem titulo', () => {
    render(<LiveTranscript recordingId="rec_1" />);

    act(() => send?.(['bom dia']));

    expect(screen.getByTestId('live-transcript-line')).toHaveStyle({
      color: designColors.amoled.textMuted,
      fontSize: designType.title.size,
    });
  });

  it('quebra a linha em vez de cortar com reticencias', () => {
    render(<LiveTranscript recordingId="rec_1" />);

    act(() => send?.(['uma frase bem longa que ocupa mais de uma linha na tela']));

    // Sem `numberOfLines`: o texto quebra e o excedente sai pelo topo da faixa.
    expect(screen.getByTestId('live-transcript-line').props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('live-transcript')).toHaveStyle({
      height: LIVE_TRANSCRIPT_HEIGHT,
      overflow: 'hidden',
      justifyContent: 'flex-end',
    });
  });

  it('troca os paragrafos quando chega texto novo', () => {
    render(<LiveTranscript recordingId="rec_1" />);

    act(() => send?.(["primeiro"]));
    act(() => send?.(["segundo"]));

    expect(lines()).toEqual(["segundo"]);
  });

  it('para de ouvir ao desmontar', () => {
    const { unmount } = render(<LiveTranscript recordingId="rec_1" />);

    unmount();

    expect(unsubscribe).toHaveBeenCalled();
  });

  it('assina a gravacao nova e limpa o texto antigo quando o id muda', () => {
    const { rerender } = render(<LiveTranscript recordingId="rec_1" />);
    act(() => send?.(["antigo"]));
    expect(lines()).toEqual(["antigo"]);

    rerender(<LiveTranscript recordingId="rec_2" />);

    expect(unsubscribe).toHaveBeenCalled();
    expect(subscribe).toHaveBeenLastCalledWith("rec_2", expect.any(Function));
    expect(screen.queryByTestId('live-transcript')).toBeNull();
  });

  it('anuncia o texto ao vivo e nao prende o toque', () => {
    render(<LiveTranscript recordingId="rec_1" />);

    act(() => send?.(["bom dia"]));

    const band = screen.getByTestId('live-transcript');
    expect(band).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(band).toHaveProp('accessibilityLabel', 'Transcrição ao vivo');
    expect(band).toHaveProp('pointerEvents', 'none');
  });

  it('entrega a animacao normal quando o movimento reduzido esta desligado', () => {
    render(<LiveTranscript recordingId="rec_1" />);

    act(() => send?.(["bom dia"]));

    const item = screen.getAllByTestId('live-transcript-item')[0];
    expect(item.props.entering).toBeDefined();
    expect(item.props.exiting).toBeDefined();
    expect(item.props.layout).toBeDefined();
  });

  it('desliga a animacao quando o aparelho pede menos movimento', () => {
    mockReducedMotion = true;

    render(<LiveTranscript recordingId="rec_1" />);
    act(() => send?.(["bom dia"]));

    const item = screen.getAllByTestId('live-transcript-item')[0];
    expect(item.props.entering).toBeUndefined();
    expect(item.props.exiting).toBeUndefined();
    expect(item.props.layout).toBeUndefined();
  });
});
