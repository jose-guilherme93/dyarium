import { act, renderHook } from '@testing-library/react-native';

import type { NativeUpdate } from '@/core/nativeUpdate';
import { resetNativeUpdateThrottleForTests, useNativeUpdate } from '../useNativeUpdate';

const mockFetchNativeUpdate = jest.fn();
const mockDownloadNativeApk = jest.fn();
const mockInspectDownloadedApk = jest.fn();
const mockInstallDownloadedApk = jest.fn();
const mockCanInstallApk = jest.fn();
const mockOpenInstallSettings = jest.fn();

jest.mock('@/services/nativeUpdate', () => ({
  nativeUpdateSupported: () => true,
  fetchNativeUpdate: () => mockFetchNativeUpdate(),
  downloadNativeApk: (...args: unknown[]) => mockDownloadNativeApk(...args),
  inspectDownloadedApk: (...args: unknown[]) => mockInspectDownloadedApk(...args),
  installDownloadedApk: (...args: unknown[]) => mockInstallDownloadedApk(...args),
  canInstallApk: () => mockCanInstallApk(),
  openInstallSettings: () => mockOpenInstallSettings(),
}));

jest.mock('@/services/updates', () => ({
  FIRST_CHECK_DELAY_MS: 60_000,
  UPDATE_CHECK_INTERVAL_MS: 60_000,
}));

const update: NativeUpdate = {
  version: '0.15.0',
  versionCode: 31,
  apkUrl: 'https://github.com/x/dyarium.apk',
  sha256: 'a'.repeat(64),
};

beforeEach(() => {
  resetNativeUpdateThrottleForTests();
  mockFetchNativeUpdate.mockReset();
  mockDownloadNativeApk.mockReset();
  mockInspectDownloadedApk.mockReset();
  mockInstallDownloadedApk.mockReset();
  mockCanInstallApk.mockReset();
  mockOpenInstallSettings.mockReset();
  mockFetchNativeUpdate.mockResolvedValue(update);
  mockDownloadNativeApk.mockResolvedValue('file:///cache/apk.apk');
  mockInspectDownloadedApk.mockResolvedValue({ versionCode: 31, currentVersionCode: 30 });
  mockInstallDownloadedApk.mockResolvedValue('started');
  mockCanInstallApk.mockResolvedValue(false);
});

describe('useNativeUpdate', () => {
  it('descobre a versao e so baixa quando o usuario pede', async () => {
    const { result } = renderHook(() => useNativeUpdate());

    await act(async () => {
      await result.current.checkNow();
    });
    expect(result.current.phase).toBe('available');
    expect(result.current.version).toBe('0.15.0');
    expect(mockDownloadNativeApk).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.update();
    });
    expect(mockDownloadNativeApk).toHaveBeenCalledWith(update, expect.any(Function));
    expect(mockInspectDownloadedApk).toHaveBeenCalledWith('file:///cache/apk.apk', update);
    expect(mockInstallDownloadedApk).toHaveBeenCalledWith('file:///cache/apk.apk');
    expect(result.current.phase).toBe('ready');
  });

  it('mostra a permissao quando o Android bloqueia a instalacao', async () => {
    mockInstallDownloadedApk.mockResolvedValue('permission');
    const { result } = renderHook(() => useNativeUpdate());

    await act(async () => {
      await result.current.checkNow();
    });
    await act(async () => {
      await result.current.update();
    });

    expect(result.current.phase).toBe('permission');

    await act(async () => {
      await result.current.openSettings();
    });
    expect(mockOpenInstallSettings).toHaveBeenCalled();
  });

  it('marca erro quando o download ou a conferencia falham', async () => {
    mockDownloadNativeApk.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useNativeUpdate());

    await act(async () => {
      await result.current.checkNow();
    });
    await act(async () => {
      await result.current.update();
    });

    expect(result.current.phase).toBe('error');
  });

  it('depois esconde a versao ate reabrir o app', async () => {
    const { result } = renderHook(() => useNativeUpdate());
    await act(async () => {
      await result.current.checkNow();
    });

    act(() => result.current.dismiss());
    expect(result.current.phase).toBe('idle');
  });
});
