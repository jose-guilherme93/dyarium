import { TRANSCRIPTION_MODELS } from '@/core/transcription';
import {
  downloadModel,
  installedModels,
  resolveTranscriptionModel,
} from '../transcriptionModels';

const mockFiles = new Map<string, number>();
const mockSidecars = new Map<string, string>();
let mockDownloadedSize = 0;
let mockHash: (uri: string) => Promise<string> = async () => '';

jest.mock('../hash', () => ({
  fileSha256: (uri: string) => mockHash(uri),
}));

jest.mock('../activity', () => ({
  startActivity: jest.fn(),
  updateActivity: jest.fn(),
  finishActivity: jest.fn(),
  failActivity: jest.fn(),
  cancelActivity: jest.fn(),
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
      return mockFiles.has(this.name) || mockSidecars.has(this.name);
    }

    get size(): number {
      return mockFiles.get(this.name) ?? 0;
    }

    textSync(): string {
      const value = mockSidecars.get(this.name);
      if (value === undefined) throw new Error('arquivo ausente');
      return value;
    }

    write(content: string): void {
      mockSidecars.set(this.name, content);
    }

    create(): void {}

    delete(): void {
      mockFiles.delete(this.name);
      mockSidecars.delete(this.name);
    }

    static async downloadFileAsync(
      _url: string,
      destination: MockFile,
    ): Promise<MockFile> {
      mockFiles.set(destination.name, mockDownloadedSize);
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
        return [...mockFiles.keys()].map((name) => ({ name, uri: `/doc/whisper-models/${name}` }));
      }
    },
    File: MockFile,
    Paths: { document: '/doc', cache: '/cache' },
  };
});

const tiny = TRANSCRIPTION_MODELS.find((model) => model.id === 'tiny')!;
const base = TRANSCRIPTION_MODELS.find((model) => model.id === 'base')!;

beforeEach(() => {
  mockFiles.clear();
  mockSidecars.clear();
  mockDownloadedSize = 0;
  mockHash = async (uri: string) => mockSidecars.get(`${uri.split('/').pop()}.sha256`) ?? '';
});

describe('modelos instalados', () => {
  it('aceita o arquivo com o tamanho exato do catalogo', () => {
    mockFiles.set(tiny.fileName, tiny.sizeBytes);
    expect(installedModels().map((model) => model.id)).toEqual(['tiny']);
  });

  it('nao conta um parcial cortado como modelo', () => {
    mockFiles.set(base.fileName, Math.floor(base.sizeBytes / 2));
    expect(installedModels()).toEqual([]);
  });

  it('recusa e apaga o modelo quando a marca SHA-256 nao bate', () => {
    mockFiles.set(tiny.fileName, tiny.sizeBytes);
    mockSidecars.set(`${tiny.fileName}.sha256`, 'deadbeef');

    expect(installedModels()).toEqual([]);
    expect(mockFiles.has(tiny.fileName)).toBe(false);
    expect(mockSidecars.has(`${tiny.fileName}.sha256`)).toBe(false);
  });

  it('preferencia apontando para modelo ausente cai no instalado', () => {
    mockFiles.set(tiny.fileName, tiny.sizeBytes);
    expect(resolveTranscriptionModel('large')?.id).toBe('tiny');
  });
});

describe('download do modelo', () => {
  it('confere o SHA-256 e grava a marca de integridade', async () => {
    mockDownloadedSize = base.sizeBytes;
    mockHash = async () => base.sha256;

    await downloadModel('base');

    expect(mockSidecars.get(`${base.fileName}.sha256`)).toBe(base.sha256);
    expect(installedModels().map((model) => model.id)).toEqual(['base']);
  });

  it('apaga o arquivo e falha quando o hash nao corresponde', async () => {
    mockDownloadedSize = base.sizeBytes;
    mockHash = async () => 'corrompido';

    await expect(downloadModel('base')).rejects.toThrow('modelo corrompido');

    expect(mockFiles.has(base.fileName)).toBe(false);
    expect(mockSidecars.has(`${base.fileName}.sha256`)).toBe(false);
  });
});
