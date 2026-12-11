const mockFiles = new Set<string>();
const mockList = jest.fn();
const mockDownloads: string[] = [];
const mockFetch = jest.fn();

jest.mock('expo-file-system', () => {
  class MockFile {
    uri: string;

    constructor(base: string | { uri: string }, name?: string) {
      const dir = typeof base === 'string' ? base : base.uri;
      this.uri = name ? `${dir}/${name}` : dir;
    }

    get exists(): boolean {
      return mockFiles.has(this.uri);
    }

    get size(): number {
      return 100;
    }

    delete(): void {
      mockFiles.delete(this.uri);
    }

    static async downloadFileAsync(
      _url: string,
      destination: { uri: string },
    ): Promise<MockFile> {
      mockDownloads.push(destination.uri);
      mockFiles.add(destination.uri);
      return new MockFile(destination.uri);
    }
  }

  class MockDirectory {
    uri: string;

    constructor(base: string | { uri: string }, name?: string) {
      const dir = typeof base === 'string' ? base : base.uri;
      this.uri = name ? `${dir}/${name}` : dir;
    }

    get exists(): boolean {
      return true;
    }

    create(): void {
      // diretorio sempre existe no teste
    }

    list(): unknown[] {
      mockList();
      return [];
    }
  }

  return {
    File: MockFile,
    Directory: MockDirectory,
    FileMode: { Append: 1, ReadOnly: 2 },
    Paths: { cache: 'file:///cache', document: 'file:///docs' },
  };
});

jest.mock('../files', () => ({
  sessionDirectory: () => ({ uri: 'file:///docs/nota' }),
}));

jest.mock('../secure', () => ({
  loadServerConfig: jest.fn(),
  loadServers: async () => [{ baseUrl: 'https://srv.test', token: 't' }],
}));

type AttachmentsModule = typeof import('../attachments');
let attachments: AttachmentsModule;

describe('attachments', () => {
  beforeEach(() => {
    mockFiles.clear();
    mockList.mockClear();
    mockDownloads.length = 0;
    mockFetch.mockReset();
    globalThis.fetch = mockFetch as unknown as typeof fetch;
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'content-type' ? 'application/octet-stream' : null,
      },
    });
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    attachments = require('../attachments') as AttachmentsModule;
  });

  it('acha o anexo pelo caminho direto, sem listar a pasta inteira', () => {
    mockFiles.add('file:///cache/attachments/abc.jpg');

    expect(attachments.cachedAttachmentUri('abc')).toBe('file:///cache/attachments/abc.jpg');
    expect(attachments.cachedAttachmentUri('abc')).toBe('file:///cache/attachments/abc.jpg');
    expect(mockList).not.toHaveBeenCalled();
  });

  it('procura as extensoes conhecidas e devolve null sem listar', () => {
    mockFiles.add('file:///cache/attachments/def.webp');

    expect(attachments.cachedAttachmentUri('def')).toBe('file:///cache/attachments/def.webp');
    expect(attachments.cachedAttachmentUri('nao-existe')).toBeNull();
    expect(mockList).not.toHaveBeenCalled();
  });

  it('invalida o cache quando um arquivo novo chega', () => {
    expect(attachments.cachedAttachmentUri('ghi')).toBeNull();

    mockFiles.add('file:///cache/attachments/ghi.png');
    attachments.invalidateAttachmentIndex();

    expect(attachments.cachedAttachmentUri('ghi')).toBe('file:///cache/attachments/ghi.png');
    expect(mockList).not.toHaveBeenCalled();
  });

  it('acha audio no cache pela extensao', () => {
    mockFiles.add('file:///cache/attachments/audio1.aac');

    expect(attachments.cachedAttachmentUri('audio1')).toBe(
      'file:///cache/attachments/audio1.aac',
    );
    expect(mockList).not.toHaveBeenCalled();
  });

  it('baixa tipos desconhecidos como .bin e reusa o cache', async () => {
    const first = await attachments.attachmentUri('bin1');

    expect(first).toBe('file:///cache/attachments/bin1.bin');
    expect(mockDownloads).toEqual(['file:///cache/attachments/bin1.bin']);
    expect(mockFetch).toHaveBeenCalledTimes(1); // so o HEAD; o corpo e nativo
    expect(mockFetch).toHaveBeenCalledWith(
      'https://srv.test/api/v1/attachments/bin1',
      expect.objectContaining({ method: 'HEAD' }),
    );

    const second = await attachments.attachmentUri('bin1');
    expect(second).toBe(first);
    expect(mockDownloads).toHaveLength(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('estima o Content-Type do audio pela extensao', () => {
    expect(attachments.audioMimeFromName('a.aac')).toBe('audio/aac');
    expect(attachments.audioMimeFromName('a.m4a')).toBe('audio/mp4');
    expect(attachments.audioMimeFromName('a.mp3')).toBe('audio/mpeg');
    expect(attachments.audioMimeFromName('a.wav')).toBe('audio/wav');
    expect(attachments.audioMimeFromName('a.flac')).toBe('audio/flac');
    expect(attachments.audioMimeFromName('a.webm')).toBe('audio/webm');
    expect(attachments.audioMimeFromName('a.bin')).toBe('audio/aac');
  });

  it('resolve o arquivo local do audio da nota', async () => {
    mockFiles.add('file:///docs/nota/audio_1.aac');

    expect(attachments.localAudioUri('nota', 'audio_1.aac')).toBe(
      'file:///docs/nota/audio_1.aac',
    );
    await expect(
      attachments.resolveAudioSource('nota', 'local:audio_1.aac'),
    ).resolves.toBe('file:///docs/nota/audio_1.aac');
  });

  it('resolve o audio que ja esta no cache do servidor', async () => {
    mockFiles.add('file:///cache/attachments/at_audio.mp3');

    await expect(
      attachments.resolveAudioSource('nota', 'attachment:at_audio'),
    ).resolves.toBe('file:///cache/attachments/at_audio.mp3');
  });

  it('usa o arquivo local quando o anexo veio do proprio aparelho', async () => {
    mockFiles.add('file:///docs/nota/audio_1.aac');

    await expect(
      attachments.resolveAudioSource('nota', 'attachment:at_1', {
        'audio_1.aac': 'at_1',
      }),
    ).resolves.toBe('file:///docs/nota/audio_1.aac');
  });

  it('decide a fonte local do audio sem tocar na rede', () => {
    mockFiles.add('file:///cache/attachments/at_audio.mp3');

    expect(attachments.localAudioSource('nota', 'attachment:at_audio')).toBe(
      'file:///cache/attachments/at_audio.mp3',
    );
    // Sem arquivo no aparelho o player sabe que precisa buscar o anexo.
    expect(attachments.localAudioSource('nota', 'attachment:at_ausente')).toBeNull();
    expect(mockList).not.toHaveBeenCalled();
  });
});
