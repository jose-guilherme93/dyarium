import { act, renderHook } from '@testing-library/react-native';
import * as Updates from 'expo-updates';

import { resetUpdateThrottleForTests, useAppUpdate } from '../useAppUpdate';

const updates = Updates as unknown as {
  __setEnabled(enabled: boolean): void;
  __reset(): void;
  __publish(patch: Record<string, unknown>): void;
  checkForUpdateAsync: jest.Mock;
  fetchUpdateAsync: jest.Mock;
  reloadAsync: jest.Mock;
};

const MANIFEST = { id: 'update-1' } as never;

function publishReady(updateId = 'abc12345-0000-0000-0000-000000000000') {
  updates.__publish({
    isUpdatePending: true,
    downloadedUpdate: { type: 'new', updateId, createdAt: new Date(), manifest: MANIFEST },
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  updates.__reset();
  resetUpdateThrottleForTests();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useAppUpdate', () => {
  it('nao procura nada quando o OTA esta desligado', async () => {
    updates.__setEnabled(false);
    renderHook(() => useAppUpdate());

    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });

    expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });

  it('baixa depois do primeiro frame e marca pronto', async () => {
    updates.__setEnabled(true);
    updates.checkForUpdateAsync.mockResolvedValueOnce({
      isAvailable: true,
      isRollBackToEmbedded: false,
      manifest: MANIFEST,
    });
    updates.fetchUpdateAsync.mockImplementationOnce(async () => {
      publishReady();
      return { isNew: true, isRollBackToEmbedded: false, manifest: MANIFEST };
    });

    const { result } = renderHook(() => useAppUpdate());
    await act(async () => {
      jest.advanceTimersByTime(3_000);
    });

    expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
    expect(updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
    expect(result.current.ready).toBe(true);
  });

  it('nao baixa quando nao ha nada novo', async () => {
    updates.__setEnabled(true);
    const { result } = renderHook(() => useAppUpdate());

    await act(async () => {
      jest.advanceTimersByTime(3_000);
    });

    expect(updates.fetchUpdateAsync).not.toHaveBeenCalled();
    expect(result.current.ready).toBe(false);
  });

  it('erro de rede nao quebra nem mostra banner', async () => {
    updates.__setEnabled(true);
    updates.checkForUpdateAsync.mockRejectedValueOnce(new Error('offline'));

    const { result } = renderHook(() => useAppUpdate());
    await act(async () => {
      jest.advanceTimersByTime(3_000);
    });

    expect(result.current.ready).toBe(false);
    expect(result.current.downloading).toBe(false);
  });

  it('uma procura por janela, mesmo com a tela remontando', async () => {
    updates.__setEnabled(true);

    const first = renderHook(() => useAppUpdate());
    await act(async () => {
      jest.advanceTimersByTime(3_000);
    });
    first.unmount();

    renderHook(() => useAppUpdate());
    await act(async () => {
      jest.advanceTimersByTime(3_000);
    });

    expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
  });

  it('"depois" esconde o banner ate reiniciar', async () => {
    updates.__setEnabled(true);
    updates.checkForUpdateAsync.mockResolvedValueOnce({
      isAvailable: true,
      isRollBackToEmbedded: false,
      manifest: MANIFEST,
    });
    updates.fetchUpdateAsync.mockImplementationOnce(async () => {
      publishReady();
      return { isNew: true, isRollBackToEmbedded: false, manifest: MANIFEST };
    });

    const { result } = renderHook(() => useAppUpdate());
    await act(async () => {
      jest.advanceTimersByTime(3_000);
    });
    expect(result.current.ready).toBe(true);

    act(() => {
      result.current.dismiss();
    });
    expect(result.current.ready).toBe(false);
  });

  it('reiniciar chama o reload do expo-updates', async () => {
    updates.__setEnabled(true);
    const { result } = renderHook(() => useAppUpdate());

    await act(async () => {
      await result.current.restart();
    });

    expect(updates.reloadAsync).toHaveBeenCalledTimes(1);
  });
});
