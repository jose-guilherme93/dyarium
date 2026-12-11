/**
 * O modelo do Vosk vem dentro de um zip cuja raiz e a pasta do modelo:
 * `vosk-model-small-pt-0.3/final.mdl`. A checagem de "ja baixado" precisa achar
 * esse marcador dentro da subpasta, e o `File` do expo-file-system so responde
 * `exists` para ARQUIVO (pasta da false). Este teste reproduz essa semantica:
 * com a versao anterior (pasta embrulhada num File) o caminho vinha null e a
 * tela pedia para baixar de novo um modelo que ja estava no disco.
 */
import * as mockFileSystem from 'expo-file-system';

import { voskModelDiagnostics, voskModelPath } from '../voskModel';

const mockDirs = new Set<string>();
const mockFiles = new Set<string>();

jest.mock('expo-file-system', () => {
  const normalize = (uri: string) => uri.replace(/\/+$/, '');
  const join = (base: { uri: string } | string, names: string[]) => {
    const root = normalize(typeof base === 'string' ? base : base.uri);
    return normalize([root, ...names.filter(Boolean)].join('/'));
  };

  class Directory {
    uri: string;

    constructor(base: { uri: string } | string, ...names: string[]) {
      this.uri = join(base, names);
    }

    get name(): string {
      return this.uri.split('/').pop() ?? '';
    }

    get exists(): boolean {
      return mockDirs.has(this.uri);
    }

    create(): void {
      mockDirs.add(this.uri);
    }

    delete(): void {
      mockDirs.delete(this.uri);
    }

    list(): Directory[] {
      const prefix = `${this.uri}/`;
      return [...mockDirs]
        .filter((dir) => dir.startsWith(prefix) && !dir.slice(prefix.length).includes('/'))
        .map((dir) => new Directory(dir));
    }
  }

  class File {
    uri: string;

    constructor(base: { uri: string } | string, ...names: string[]) {
      this.uri = join(base, names);
    }

    get name(): string {
      return this.uri.split('/').pop() ?? '';
    }

    // Mesma semantica do nativo: `exists` e `isFile()`; pasta nao conta.
    get exists(): boolean {
      return mockFiles.has(this.uri);
    }

    get size(): number {
      return 0;
    }
  }

  return {
    Directory,
    File,
    Paths: { document: 'file:///data/user/0/app/files' },
    __reset: () => {
      mockDirs.clear();
      mockFiles.clear();
    },
    __addDir: (uri: string) => mockDirs.add(uri),
    __addFile: (uri: string) => mockFiles.add(uri),
  };
});

jest.mock('../../../modules/vosk-asr', () => ({
  voskAsrAvailable: () => true,
  extractVoskModel: jest.fn(),
}));

const fs = mockFileSystem as unknown as {
  __reset: () => void;
  __addDir: (uri: string) => void;
  __addFile: (uri: string) => void;
};

const ROOT = 'file:///data/user/0/app/files/vosk';
const MODEL = `${ROOT}/vosk-model-small-pt-0.3`;

describe('voskModelPath', () => {
  beforeEach(() => {
    fs.__reset();
    fs.__addDir(ROOT);
  });

  it('encontra o modelo na subpasta que tem final.mdl', () => {
    fs.__addDir(MODEL);
    fs.__addFile(`${MODEL}/final.mdl`);

    expect(voskModelPath()).toBe(MODEL);
  });

  it('ignora pasta sem final.mdl e acha a pasta valida', () => {
    fs.__addDir(`${ROOT}/tentativa-antiga`);
    fs.__addDir(MODEL);
    fs.__addFile(`${MODEL}/final.mdl`);

    expect(voskModelPath()).toBe(MODEL);
  });

  it('devolve null quando nenhuma pasta tem o marcador', () => {
    fs.__addDir(MODEL);

    expect(voskModelPath()).toBeNull();
  });

  it('mostra no diagnostico se o marcador existe na pasta', () => {
    fs.__addDir(MODEL);
    fs.__addFile(`${MODEL}/final.mdl`);

    expect(voskModelDiagnostics()).toMatchObject({
      path: MODEL,
      entries: [{ name: 'vosk-model-small-pt-0.3', dir: true, finalMdl: true }],
    });
  });
});
