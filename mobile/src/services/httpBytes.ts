/**
 * Le o corpo de uma resposta de anexo com teto de memoria.
 *
 * Content-Length e conferido antes do `arrayBuffer`; quando o servidor nao
 * informa o tamanho, o teto e conferido depois da leitura. Nunca deixa um
 * arquivo grande derrubar o processo.
 */
export async function readLimitedResponse(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array> {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw new Error('limite de anexo invalido');
  }
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error('anexo grande demais');
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error('anexo grande demais');
  return bytes;
}
