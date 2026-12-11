import type { NativeUpdate } from '@/core/nativeUpdate';

const mockFiles = new Map<string, number>();
const mockHashes = new Map<string, string>();
const mockInspect = jest.fn();
const mockInstall = jest.fn();
const mockCanInstall = jest.fn();
const mockCurrentVersionCode = jest.fn();
const mockOpenSettings = jest.fn();
let mockDownloadCount = 0;

jest.mock('../../../modules/apk-installer', () => ({
  __esModule: true,
  default: {
    inspect: (uri: string) => mockInspect(uri),
    install: (uri: string) => mockInstall(uri),
    canInstall: () => mockCanInstall(),
    currentVersionCode: () => mockCurrentVersionCode(),
    openInstallSettings: () => mockOpenSettings(),
  },
}));

jest.mock('../hash', () => ({
  fileSha256: async (uri: string) => mockHashes.get(uri) ?? '',
}));

jest.mock('expo-file-system', () => {
  class MockFile {
    uri: string;

    constructor(base: { uri: string } | string, name?: string) {
      this.uri = typeof base === 'string' ? base : `${base.uri}/${name ?? ''}`;
    }

    get name(): string {
      return this.uri.split('/').pop() ?? '';
    }

    get exists(): boolean {
      return mockFiles.has(this.uri);
    }

    get size(): number {
      return mockFiles.get(this.uri) ?? 0;
    }

    delete(): void {
      mockFiles.delete(this.uri);
      mockHashes.delete(this.uri);
    }

    static async downloadFileAsync(
      _url: string,
      destination: MockFile,
      options: { onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void },
    ): Promise<MockFile> {
      mockDownloadCount += 1;
      const size = mockFiles.get('__next-size') ?? 0;
      mockFiles.delete('__next-size');
      mockFiles.set(destination.uri, size);
      options.onProgress?.({ bytesWritten: size, totalBytes: size });
      return destination;
    }
  }

  return {
    Directory: class {
      uri: string;
      exists = true;
      constructor(base: { uri: string } | string, name: string) {
        this.uri = typeof base === 'string' ? `${base}/${name}` : `${base.uri}/${name}`;
      }
      create() {}
      list() {
        return [...mockFiles.keys()]
          .filter((uri) => uri.endsWith('.apk'))
          .map((uri) => ({ name: uri.split('/').pop() ?? '', uri }));
      }
    },
    File: MockFile,
    Paths: { cache: '/cache', document: '/doc' },
  };
});

import {
  apkFileFor,
  downloadNativeApk,
  fetchNativeUpdate,
  inspectDownloadedApk,
  installDownloadedApk,
} from '../nativeUpdate';

const update: NativeUpdate = {
  version: '0.15.0',
  versionCode: 31,
  runtimeVersion: 'native-3',
  apkUrl: 'https://github.com/jose-guilherme93/dyarium/releases/download/mobile-latest/dyarium.apk',
  sha256: 'a'.repeat(64),
  size: 1000,
};

function response(text: string, ok = true): Response {
  return {
    ok,
    status: ok ? 200 : 404,
    text: async () => text,
  } as unknown as Response;
}

beforeEach(() => {
  mockFiles.clear();
  mockHashes.clear();
  mockDownloadCount = 0;
  mockInspect.mockReset();
  mockInstall.mockReset();
  mockCanInstall.mockReset();
  mockCurrentVersionCode.mockReset();
  mockOpenSettings.mockReset();
  mockCurrentVersionCode.mockResolvedValue(30);
  globalThis.fetch = jest.fn(async () => response(JSON.stringify(update))) as unknown as typeof fetch;
});

describe('fetchNativeUpdate', () => {
  it('devolve o manifesto quando o versionCode e maior', async () => {
    await expect(fetchNativeUpdate()).resolves.toEqual(update);
  });

  it('ignora versao igual ou manifesto invalido', async () => {
    mockCurrentVersionCode.mockResolvedValue(31);
    await expect(fetchNativeUpdate()).resolves.toBeNull();

    mockCurrentVersionCode.mockResolvedValue(30);
    globalThis.fetch = jest.fn(async () => response('{')) as unknown as typeof fetch;
    await expect(fetchNativeUpdate()).resolves.toBeNull();
  });

  it('ignora resposta de erro', async () => {
    globalThis.fetch = jest.fn(async () => response('', false)) as unknown as typeof fetch;
    await expect(fetchNativeUpdate()).resolves.toBeNull();
  });
});

describe('downloadNativeApk', () => {
  it('baixa e confere o tamanho (sem hash de 180 MB no JS)', async () => {
    const uri = apkFileFor(update.versionCode).uri;
    mockFiles.set('__next-size', update.size!);

    await expect(downloadNativeApk(update)).resolves.toBe(uri);
    expect(mockFiles.get(uri)).toBe(update.size);
    // O hash e responsabilidade do nativo (assinatura/pacote); recalcular no
    // JS travava o banner em 100% por minutos no celular.
    expect(mockHashes.has(uri)).toBe(false);
  });

  it('apaga o arquivo e falha quando o tamanho nao confere', async () => {
    const uri = apkFileFor(update.versionCode).uri;
    mockFiles.set('__next-size', update.size! - 1);

    await expect(downloadNativeApk(update)).rejects.toThrow('APK corrompido');
    expect(mockFiles.has(uri)).toBe(false);
  });

  it('reaproveita o arquivo baixado quando o tamanho bate', async () => {
    const uri = apkFileFor(update.versionCode).uri;
    mockFiles.set(uri, update.size!);

    await expect(downloadNativeApk(update)).resolves.toBe(uri);
    expect(mockDownloadCount).toBe(0);
  });
});

describe('inspectDownloadedApk', () => {
  const info = {
    packageName: 'com.dyarium.app',
    versionCode: 31,
    versionName: '0.15.0',
    currentVersionCode: 30,
    samePackage: true,
    sameSigner: true,
  };

  it('aceita APK do mesmo pacote, assinatura e versao', async () => {
    mockInspect.mockResolvedValue(info);
    await expect(inspectDownloadedApk('file:///cache/apk.apk', update)).resolves.toEqual(info);
  });

  it('recusa pacote, assinatura ou versao diferentes', async () => {
    mockInspect.mockResolvedValue({ ...info, sameSigner: false });
    await expect(inspectDownloadedApk('file:///cache/apk.apk', update)).rejects.toThrow('assinatura');

    mockInspect.mockResolvedValue({ ...info, versionCode: 30 });
    await expect(inspectDownloadedApk('file:///cache/apk.apk', update)).rejects.toThrow('versao');

    mockInspect.mockResolvedValue({ ...info, currentVersionCode: 31 });
    await expect(inspectDownloadedApk('file:///cache/apk.apk', update)).rejects.toThrow('mais novo');
  });
});

describe('installDownloadedApk', () => {
  it('devolve permission quando o Android ainda nao liberou a origem', async () => {
    mockInstall.mockResolvedValue(false);
    await expect(installDownloadedApk('file:///cache/apk.apk')).resolves.toBe('permission');
  });

  it('devolve started quando o instalador abriu', async () => {
    mockInstall.mockResolvedValue(true);
    await expect(installDownloadedApk('file:///cache/apk.apk')).resolves.toBe('started');
  });
});
