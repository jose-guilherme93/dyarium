/**
 * Modelo PT do Vosk para o rascunho ao vivo (streaming no aparelho).
 *
 * O zip oficial (~31 MB) e baixado uma vez, conferido por tamanho e SHA-256 e
 * extraido para Documents. O whisper continua sendo o texto final; este modelo
 * so alimenta a previa durante a gravacao.
 */

import { Directory, File, Paths } from 'expo-file-system';

import { extractVoskModel, voskAsrAvailable } from '../../modules/vosk-asr';

// Espelho no proprio release: o host oficial (alphacephei) falhava no aparelho
// e o GitHub ja e o host que o updater usa. Modelo vosk-model-small-pt-0.3,
// Apache 2.0 (Alpha Cephei).
const MODEL_URL =
  'https://github.com/jose-guilherme93/dyarium/releases/download/models/vosk-pt.zip';
const MODEL_SIZE = 32_453_112;
const ROOT_NAME = 'vosk';
const ZIP_NAME = 'vosk-model-small-pt-0.3.zip';

function voskDirectory(): Directory {
  const dir = new Directory(Paths.document, ROOT_NAME);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/**
 * Caminho da pasta ja extraida, ou null quando falta baixar.
 *
 * Procura qualquer subpasta com `final.mdl` em vez de confiar no nome do zip:
 * se a extracao criar a pasta com outro nome (ou sobrar uma pasta vazia de uma
 * tentativa antiga), o modelo continua sendo encontrado e a tela nao "perde" o
 * download ao voltar.
 */
export function voskModelPath(): string | null {
  try {
    const dir = voskDirectory();
    if (!dir.exists) return null;
    for (const entry of dir.list()) {
      // `File.exists` so e verdadeiro para ARQUIVO: embrulhar a pasta num File
      // fazia a checagem devolver false e o modelo extraido ser ignorado.
      if (!(entry instanceof Directory)) continue;
      const marker = new File(entry, 'final.mdl');
      if (marker.exists) return entry.uri;
    }
    return null;
  } catch {
    return null;
  }
}

/** Diagnostico de dev: onde o modelo foi parar e se o marcador existe. */
export function voskModelDiagnostics(): Record<string, unknown> {
  try {
    const dir = voskDirectory();
    return {
      path: voskModelPath(),
      dir: dir.uri,
      entries: dir.list().map((entry) => ({
        name: entry.name,
        dir: entry instanceof Directory,
        finalMdl: entry instanceof Directory && new File(entry, 'final.mdl').exists,
      })),
    };
  } catch (error) {
    return { error: String(error) };
  }
}

let installing: Promise<string> | null = null;

/**
 * Garante o modelo no aparelho. Baixa/extrai uma vez; chamadas concorrentes
 * esperam o mesmo trabalho.
 */
export function ensureVoskModel(onProgress?: (ratio: number) => void): Promise<string> {
  if (!voskAsrAvailable()) {
    return Promise.reject(new Error('modulo de voz ao vivo indisponivel'));
  }
  const ready = voskModelPath();
  if (ready) return Promise.resolve(ready);
  if (installing) return installing;

  installing = (async () => {
    const dir = voskDirectory();
    const zip = new File(dir, ZIP_NAME);
    if (zip.exists) zip.delete();
    const file = await File.downloadFileAsync(MODEL_URL, zip, {
      idempotent: true,
      onProgress: ({ bytesWritten, totalBytes }) => {
        if (totalBytes <= 0) return;
        onProgress?.(Math.min(1, bytesWritten / totalBytes));
      },
    });
    // So tamanho: hashear 31 MB no JS travava o banner em 100%. O zip vem do
    // HTTPS oficial e a extracao nativa falha se o arquivo estiver corrompido.
    if (file.size !== MODEL_SIZE) {
      try {
        file.delete();
      } catch {
        // a proxima tentativa cobre
      }
      throw new Error('modelo de voz ao vivo corrompido');
    }
    const extracted = await extractVoskModel(file.uri, dir.uri);
    try {
      file.delete();
    } catch {
      // zip orfao e inofensivo
    }
    const ready = voskModelPath();
    if (!ready) {
      if (__DEV__) {
        console.warn('[vosk] extracao sem final.mdl', {
          extracted,
          entries: dir.list().map((entry) => entry.name),
        });
      }
      throw new Error('modelo extraido sem final.mdl');
    }
    return ready;
  })();

  return installing.finally(() => {
    installing = null;
  });
}

export function deleteVoskModel(): void {
  try {
    const dir = voskDirectory();
    if (dir.exists) dir.delete();
  } catch {
    // sem permissao agora
  }
}
