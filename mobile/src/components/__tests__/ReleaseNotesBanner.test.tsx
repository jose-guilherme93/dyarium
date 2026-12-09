import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { CURRENT_RELEASE, RELEASE_SEEN_KEY } from '@/core/releaseNotes';
import { getAppFlag, setAppFlag } from '@/services/db';

import { ReleaseNotesBanner } from '../ReleaseNotesBanner';

jest.mock('@/services/db', () => ({
  getAppFlag: jest.fn(async () => null),
  setAppFlag: jest.fn(async () => undefined),
}));

const mockGet = getAppFlag as jest.Mock;
const mockSet = setAppFlag as jest.Mock;

describe('ReleaseNotesBanner', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGet.mockResolvedValue(null);
  });

  it('mostra as novidades uma vez e grava a versao vista', async () => {
    render(<ReleaseNotesBanner />);

    const banner = await screen.findByText(`Novidades ${CURRENT_RELEASE.version}`);
    expect(banner).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Ver novidades'));
    expect(screen.getByText(CURRENT_RELEASE.title)).toBeTruthy();
    expect(screen.getByText(CURRENT_RELEASE.items[0])).toBeTruthy();

    fireEvent.press(screen.getByText('Entendi'));
    await waitFor(() => {
      expect(mockSet).toHaveBeenCalledWith(RELEASE_SEEN_KEY, CURRENT_RELEASE.version);
    });
  });

  it('nao aparece quando a versao ja foi vista', async () => {
    mockGet.mockResolvedValue(CURRENT_RELEASE.version);
    render(<ReleaseNotesBanner />);

    await waitFor(() => expect(mockGet).toHaveBeenCalled());
    expect(screen.queryByText(`Novidades ${CURRENT_RELEASE.version}`)).toBeNull();
  });
});
