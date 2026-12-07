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

const mockNative = {
  supported: true,
  phase: 'idle' as
    | 'idle'
    | 'available'
    | 'downloading'
    | 'verifying'
    | 'ready'
    | 'permission'
    | 'error',
  version: '0.15.0' as string | null,
  progress: null as number | null,
  update: jest.fn(async () => undefined),
  install: jest.fn(async () => undefined),
  openSettings: jest.fn(async () => undefined),
  dismiss: jest.fn(),
  checkNow: jest.fn(async () => undefined),
};

const mockRecording = { active: false, starting: false };

jest.mock('@/state/useAppUpdate', () => ({
  useAppUpdate: () => mockUpdate,
}));

jest.mock('@/state/useNativeUpdate', () => ({
  useNativeUpdate: () => mockNative,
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
  mockNative.phase = 'idle';
  mockNative.version = '0.15.0';
  mockNative.progress = null;
  mockNative.update.mockClear();
  mockNative.install.mockClear();
  mockNative.openSettings.mockClear();
  mockNative.dismiss.mockClear();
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

  it('oferece a atualizacao nativa antes do OTA', () => {
    mockNative.phase = 'available';
    render(<UpdateBanner />);

    expect(screen.getByText('Atualização 0.15.0')).toBeTruthy();
    expect(screen.queryByText('Atualização pronta')).toBeNull();
    fireEvent.press(screen.getByLabelText('Baixar atualização'));
    expect(mockNative.update).toHaveBeenCalledTimes(1);
  });

  it('instala o APK ja baixado com um toque', () => {
    mockNative.phase = 'ready';
    render(<UpdateBanner />);

    expect(screen.getByText('Atualização 0.15.0 pronta')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Instalar atualização'));
    expect(mockNative.install).toHaveBeenCalledTimes(1);
  });

  it('pede para liberar a instalacao quando o Android bloqueia', () => {
    mockNative.phase = 'permission';
    render(<UpdateBanner />);

    expect(screen.getByText('Permita instalar apps')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Permitir instalação'));
    expect(mockNative.openSettings).toHaveBeenCalledTimes(1);
  });

  it('nao instala com gravacao em andamento', () => {
    mockNative.phase = 'ready';
    mockRecording.active = true;
    render(<UpdateBanner />);

    fireEvent.press(screen.getByLabelText('Instalar atualização'));
    expect(mockNative.install).not.toHaveBeenCalled();
  });
});
