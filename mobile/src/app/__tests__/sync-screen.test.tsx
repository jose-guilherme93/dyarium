import { fireEvent, render, screen } from '@testing-library/react-native';

import SyncScreen from '../sync';

const mockPush = jest.fn();

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('@/services/appNavigation', () => ({
  back: jest.fn(),
  push: (...args: unknown[]) => mockPush(...args),
}));
jest.mock('@/state/LibraryContext', () => ({
  useLibrary: () => ({
    recordings: [],
    retry: jest.fn(),
    kick: jest.fn(),
  }),
}));
let mockConfig: unknown = null;
jest.mock('@/state/SettingsContext', () => ({
  useSettings: () => ({ config: mockConfig }),
}));

describe('tela de sincronizacao', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConfig = null;
  });

  it('sem servidor, nao mostra fila nenhuma e aponta para conectar', () => {
    render(<SyncScreen />);

    expect(screen.getByText('Disponível só com servidor próprio conectado.')).toBeTruthy();
    expect(screen.queryByText('Tudo sincronizado')).toBeNull();
    fireEvent.press(screen.getByText('Conectar servidor'));
    expect(mockPush).toHaveBeenCalledWith('/server');
  });
});
