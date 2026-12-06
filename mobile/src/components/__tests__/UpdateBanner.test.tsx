import { fireEvent, render, screen } from '@testing-library/react-native';

import { UpdateBanner } from '../UpdateBanner';

const mockUpdate = {
  enabled: true,
  ready: true,
  downloading: false,
  progress: null as number | null,
  restart: jest.fn(async () => undefined),
  dismiss: jest.fn(),
  checkNow: jest.fn(async () => undefined),
};

const mockRecording = { active: false, starting: false };

jest.mock('@/state/useAppUpdate', () => ({
  useAppUpdate: () => mockUpdate,
}));

jest.mock('@/state/RecordingContext', () => ({
  useRecording: () => mockRecording,
}));

beforeEach(() => {
  mockUpdate.ready = true;
  mockUpdate.downloading = false;
  mockUpdate.progress = null;
  mockUpdate.restart.mockClear();
  mockUpdate.dismiss.mockClear();
  mockRecording.active = false;
  mockRecording.starting = false;
});

describe('UpdateBanner', () => {
  it('nao desenha nada sem update pronto', () => {
    mockUpdate.ready = false;
    const { toJSON } = render(<UpdateBanner />);
    expect(toJSON()).toBeNull();
  });

  it('mostra a versao pronta e reinicia ao tocar', () => {
    render(<UpdateBanner />);
    expect(screen.getByText('Atualização pronta')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Reiniciar para atualizar'));
    expect(mockUpdate.restart).toHaveBeenCalledTimes(1);
  });

  it('nao reinicia com gravacao em andamento', () => {
    mockRecording.active = true;
    render(<UpdateBanner />);

    fireEvent.press(screen.getByLabelText('Reiniciar para atualizar'));
    expect(mockUpdate.restart).not.toHaveBeenCalled();
  });

  it('mostra o progresso enquanto baixa', () => {
    mockUpdate.ready = false;
    mockUpdate.downloading = true;
    mockUpdate.progress = 0.42;

    render(<UpdateBanner />);
    expect(screen.getByText('Baixando · 42%')).toBeTruthy();
  });

  it('"depois" fecha o banner', () => {
    render(<UpdateBanner />);
    fireEvent.press(screen.getByLabelText('Depois'));
    expect(mockUpdate.dismiss).toHaveBeenCalledTimes(1);
  });
});
