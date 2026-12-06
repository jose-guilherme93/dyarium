import { ANALYSIS_MODELS } from '@/core/analysisModels';
import {
  downloadAnalysisModel,
  installedAnalysisModels,
} from '../analysisModels';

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
        return [...mockFiles.keys()].map((name) => ({ name, uri: `/doc/analysis-models/${name}` }));
      }
    },
    File: MockFile,
    Paths: { document: '/doc', cache: '/cache', availableDiskSpace: 10 ** 12 },
  };
});

const model = ANALYSIS_MODELS[0];

beforeEach(() => {
  mockFiles.clear();
  mockSidecars.clear();
  mockDownloadedSize = 0;
  mockHash = async (uri: string) => mockSidecars.get(`${uri.split('/').pop()}.sha256`) ?? '';
});

describe('modelos de analise', () => {
  it('aceita o arquivo com tamanho exato e marca compativel', () => {
    mockFiles.set(model.fileName, model.sizeBytes);
    mockSidecars.set(`${model.fileName}.sha256`, model.sha256);
    expect(installedAnalysisModels().map((item) => item.id)).toEqual([model.id]);
  });

  it('recusa e apaga quando a marca SHA-256 diverge', () => {
    mockFiles.set(model.fileName, model.sizeBytes);
    mockSidecars.set(`${model.fileName}.sha256`, 'deadbeef');

    expect(installedAnalysisModels()).toEqual([]);
    expect(mockFiles.has(model.fileName)).toBe(false);
  });

  it('confere o SHA-256 depois do download e grava a marca', async () => {
    mockDownloadedSize = model.sizeBytes;
    mockHash = async () => model.sha256;

    await downloadAnalysisModel(model.id);

    expect(mockSidecars.get(`${model.fileName}.sha256`)).toBe(model.sha256);
  });

  it('apaga o arquivo e falha quando o download vem corrompido', async () => {
    mockDownloadedSize = model.sizeBytes;
    mockHash = async () => 'corrompido';

    await expect(downloadAnalysisModel(model.id)).rejects.toThrow('modelo corrompido');

    expect(mockFiles.has(model.fileName)).toBe(false);
    expect(mockSidecars.has(`${model.fileName}.sha256`)).toBe(false);
  });
});
