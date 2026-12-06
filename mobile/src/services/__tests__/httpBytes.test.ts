import { readLimitedResponse } from '../httpBytes';

function response(options: {
  length?: string | null;
  bytes?: Uint8Array;
}): Response {
  const { length = null, bytes = new Uint8Array([1, 2, 3]) } = options;
  return {
    headers: {
      get(name: string) {
        return name.toLowerCase() === 'content-length' ? length : null;
      },
    },
    arrayBuffer: async () => bytes.buffer,
  } as unknown as Response;
}

describe('leitura de resposta com teto', () => {
  it('recusa pelo Content-Length antes de carregar o corpo', async () => {
    const body = response({ length: '101', bytes: new Uint8Array(200) });
    await expect(readLimitedResponse(body, 100)).rejects.toThrow('anexo grande demais');
  });

  it('recusa quando o corpo ultrapassa o teto mesmo sem Content-Length', async () => {
    const body = response({ bytes: new Uint8Array(101) });
    await expect(readLimitedResponse(body, 100)).rejects.toThrow('anexo grande demais');
  });

  it('devolve os bytes quando cabem no teto', async () => {
    const body = response({ length: '3' });
    await expect(readLimitedResponse(body, 100)).resolves.toEqual(
      new Uint8Array([1, 2, 3]),
    );
  });
});
