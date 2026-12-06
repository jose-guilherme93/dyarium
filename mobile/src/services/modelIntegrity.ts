/**
 * Integridade dos modelos baixados (whisper e analise).
 *
 * O hash SHA-256 e conferido depois do download e fica ao lado do arquivo:
 * reler centenas de megabytes a cada abertura seria caro, mas um arquivo
 * corrompido nao pode chegar ao motor nativo. Arquivos antigos sem a marca
 * continuam validos pelo tamanho exato; a marca aparece no proximo download.
 */

import { Directory, File } from 'expo-file-system';

import { fileSha256 } from './hash';

/** Nome do arquivo que guarda o hash conferido do modelo. */
export function digestFileName(fileName: string): string {
  return `${fileName}.sha256`;
}

/** Hash ja conferido, ou null quando o modelo ainda nao tem marca. */
export function readDigest(dir: Directory, fileName: string): string | null {
  try {
    const sidecar = new File(dir, digestFileName(fileName));
    if (!sidecar.exists) return null;
    return sidecar.textSync().trim().toLowerCase();
  } catch {
    return null;
  }
}

/** Grava a marca depois de um download (ou de uma verificacao) bem-sucedida. */
export function writeDigest(dir: Directory, fileName: string, digest: string): void {
  const sidecar = new File(dir, digestFileName(fileName));
  if (!sidecar.exists) sidecar.create({ intermediates: true, overwrite: true });
  sidecar.write(digest.toLowerCase());
}

/** Confere o SHA-256 de um arquivo; falha de leitura conta como corrompido. */
export async function verifyDigest(uri: string, expected: string): Promise<boolean> {
  try {
    return (await fileSha256(uri)) === expected.toLowerCase();
  } catch {
    return false;
  }
}

/** Apaga o modelo e a marca quando a integridade falha. */
export function deleteUnverified(dir: Directory, fileName: string): void {
  try {
    const file = new File(dir, fileName);
    if (file.exists) file.delete();
  } catch {
    // sem permissao para limpar agora: a proxima checagem cobre
  }
  try {
    const sidecar = new File(dir, digestFileName(fileName));
    if (sidecar.exists) sidecar.delete();
  } catch {
    // marca orfa e inofensiva
  }
}
