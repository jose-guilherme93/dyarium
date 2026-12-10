import {
  ApiError,
  ConflictError,
  DyariumApi,
  setClientOrigin,
  type FetchLike,
  type HttpResponse,
} from '../api';

function resp(status: number, body: unknown): HttpResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}

/** Resposta com cabecalhos, para ETag/304. */
function respWithHeaders(
  status: number,
  body: unknown,
  headers: Record<string, string>,
): HttpResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    headers: {
      get: (name: string) => headers[name.toLowerCase()] ?? null,
    },
  };
}

/** Resposta cujo corpo so pode ser lido uma vez, como uma Response real. */
function respOnce(status: number, body: unknown): HttpResponse {
  let read = false;
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => {
      if (read) throw new Error('Body is unusable: Body has already been read');
      read = true;
      return JSON.stringify(body);
    },
  };
}

interface Call {
  url: string;
  init?: { method?: string; headers?: Record<string, string>; body?: unknown };
}

function makeApi(handler: (call: Call) => HttpResponse) {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const call: Call = { url, init };
    calls.push(call);
    return handler(call);
  };
  const api = new DyariumApi({ baseUrl: 'http://host:8080/', token: 'tok' }, fetchImpl);
  return { api, calls };
}

describe('DyariumApi', () => {
  it('normaliza a baseUrl e envia o token Bearer', async () => {
    const { api, calls } = makeApi(() => resp(200, { version: '1.0', commit: 'x', built_at: 'y' }));
    await api.version();
    expect(calls[0].url).toBe('http://host:8080/api/v1/version');
    expect(calls[0].init?.headers?.Authorization).toBe('Bearer tok');
  });

  it('envia a origem do aparelho nas requisicoes autenticadas', async () => {
    setClientOrigin('dev_01J');
    const { api, calls } = makeApi(() => resp(200, { version: '1.0', commit: 'x', built_at: 'y' }));
    await api.version();
    expect(calls[0].init?.headers?.['X-Origin-Instance']).toBe('dev_01J');
    setClientOrigin('');
  });

  it('healthz nao envia autenticacao', async () => {
    const { api, calls } = makeApi(() => resp(200, { status: 'ok', version: '1.0' }));
    const out = await api.healthz();
    expect(out.status).toBe('ok');
    expect(calls[0].init?.headers).toBeUndefined();
  });

  it('createUpload envia JSON com client_key', async () => {
    const { api, calls } = makeApi(() => resp(201, { id: 'up1', offset: 0, expires_at: 'z' }));
    await api.createUpload({
      client_key: 'ck_1',
      filename: 'nota.aac',
      content_type: 'audio/aac',
      size_bytes: 10,
    });
    expect(calls[0].init?.method).toBe('POST');
    expect(calls[0].init?.headers?.['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(calls[0].init?.body)).client_key).toBe('ck_1');
  });

  it('putChunk envia X-Upload-Offset e o corpo binario', async () => {
    const { api, calls } = makeApi(() => resp(200, { id: 'up1', offset: 4, received_bytes: 4 }));
    const bytes = Uint8Array.from([1, 2, 3, 4]);
    const out = await api.putChunk('up1', 0, bytes);
    expect(calls[0].init?.headers?.['X-Upload-Offset']).toBe('0');
    expect(calls[0].init?.body).toBe(bytes);
    expect(out.offset).toBe(4);
  });

  it('fala o contrato do mapa e das entidades', async () => {
    const entity = {
      kind: 'person',
      name: 'José Guilherme',
      icon: 'heart',
      entries: 1,
      mentions: 2,
      sentiment: 0.4,
      last_seen: null,
    };
    const { api, calls } = makeApi((call) => {
      if (call.url.includes('/graph')) {
        return resp(200, {
          center: { id: 'user', kind: 'user', label: 'joseti', mentions: 0, notes: 0 },
          nodes: [
            {
              id: 'person:1',
              kind: 'person',
              label: 'José Guilherme',
              icon: 'heart',
              mentions: 2,
              notes: 1,
            },
          ],
          edges: [],
          total_nodes: 1,
          total_edges: 0,
          truncated: false,
        });
      }
      if (call.url.endsWith('/self')) return resp(200, { status: 'ok', owner: 'joseti' });
      return resp(200, entity);
    });

    const graph = await api.getGraph({ focus: 'person:1' });
    expect(graph.nodes[0].icon).toBe('heart');
    expect(calls[0].url).toContain('focus=person%3A1');

    await api.renameEntity('person', 'José Guilherme', 'Marianna');
    expect(calls[1].url).toBe(
      'http://host:8080/api/v1/entities/person/Jos%C3%A9%20Guilherme',
    );
    expect(calls[1].init?.method).toBe('PATCH');
    expect(JSON.parse(String(calls[1].init?.body)).name).toBe('Marianna');

    await api.claimSelf('José Guilherme');
    expect(calls[2].init?.method).toBe('POST');
    expect(calls[2].url).toBe(
      'http://host:8080/api/v1/entities/person/Jos%C3%A9%20Guilherme/self',
    );

    await api.setEntityIcon('person', 'José Guilherme', 'heart');
    expect(calls[3].init?.method).toBe('PUT');
    expect(calls[3].url).toBe(
      'http://host:8080/api/v1/entities/person/Jos%C3%A9%20Guilherme/icon',
    );
    expect(JSON.parse(String(calls[3].init?.body)).icon).toBe('heart');
  });

  it('fala o contrato de curadoria: rotulo, tipo, exclusao e rejeicoes', async () => {
    const entity = {
      kind: 'person',
      name: 'Paulo Ramos',
      label: 'gata',
      icon: '',
      entries: 1,
      mentions: 1,
      sentiment: 0,
      last_seen: null,
      updated_at: '2026-11-09T10:00:00Z',
    };
    const rejection = {
      kind: 'person',
      name: 'Paulo Ramos',
      name_key: 'paulo ramos',
      updated_at: '2026-11-09T10:00:00Z',
    };
    const { api, calls } = makeApi((call) => {
      if (call.url.endsWith('/api/v1/entities')) {
        return resp(200, {
          entities: [entity],
          owner_aliases: [],
          rejections: [rejection],
        });
      }
      if (call.url.endsWith('/entity-rejections')) {
        return resp(200, { status: 'ok', rejection });
      }
      if (call.init?.method === 'DELETE') {
        return resp(200, { status: 'ok', rejection });
      }
      return resp(200, entity);
    });

    const catalog = await api.getEntityCatalog();
    expect(catalog.rejections).toEqual([
      {
        kind: 'person',
        name: 'Paulo Ramos',
        nameKey: 'paulo ramos',
        updatedAt: '2026-11-09T10:00:00Z',
      },
    ]);

    await api.setEntityLabel('person', 'Paulo Ramos', 'gata');
    expect(calls[1].init?.method).toBe('PUT');
    expect(calls[1].url).toBe(
      'http://host:8080/api/v1/entities/person/Paulo%20Ramos/label',
    );
    expect(JSON.parse(String(calls[1].init?.body)).label).toBe('gata');

    await api.changeEntityKind('person', 'Paulo Ramos', 'place');
    expect(calls[2].init?.method).toBe('POST');
    expect(calls[2].url).toBe(
      'http://host:8080/api/v1/entities/person/Paulo%20Ramos/kind',
    );
    expect(JSON.parse(String(calls[2].init?.body)).kind).toBe('place');

    const deleted = await api.deleteEntity('person', 'Paulo Ramos');
    expect(calls[3].init?.method).toBe('DELETE');
    expect(calls[3].url).toBe(
      'http://host:8080/api/v1/entities/person/Paulo%20Ramos',
    );
    expect(deleted.rejection?.nameKey).toBe('paulo ramos');

    await api.addEntityRejection('person', 'Paulo Ramos');
    expect(calls[4].init?.method).toBe('POST');
    expect(calls[4].url).toBe('http://host:8080/api/v1/entity-rejections');
    expect(JSON.parse(String(calls[4].init?.body))).toEqual({
      kind: 'person',
      name: 'Paulo Ramos',
    });

    await api.removeEntityRejection('person', 'Paulo Ramos');
    expect(calls[5].init?.method).toBe('DELETE');
    expect(calls[5].url).toBe(
      'http://host:8080/api/v1/entity-rejections/person/Paulo%20Ramos',
    );
  });

  it('updateNotebook envia os metadados do livro e omite os ausentes', async () => {
    const { api, calls } = makeApi(() => resp(200, { id: 'nb_livro' }));

    await api.updateNotebook('nb_livro', {
      name: 'O nome do vento',
      author: 'Ana',
      goal_words: 90000,
      page_size: '14x21',
      daily_goal_words: 500,
    });

    expect(calls[0].init?.method).toBe('PATCH');
    expect(calls[0].url).toBe('http://host:8080/api/v1/notebooks/nb_livro');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      name: 'O nome do vento',
      author: 'Ana',
      goal_words: 90000,
      page_size: '14x21',
      daily_goal_words: 500,
    });
  });

  it('createNotebook leva kind e metadados sem enviar campos indefinidos', async () => {
    const { api, calls } = makeApi(() => resp(201, { id: 'nb_livro' }));

    await api.createNotebook({
      id: 'nb_livro',
      name: 'O nome do vento',
      color: '',
      kind: 'book',
      goal_words: 90000,
      subtitle: undefined,
    });

    expect(calls[0].init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      id: 'nb_livro',
      name: 'O nome do vento',
      color: '',
      kind: 'book',
      goal_words: 90000,
    });
  });

  it('mapeia erro do servidor para ApiError com codigo', async () => {
    const { api } = makeApi(() =>
      resp(401, { error: { code: 'unauthorized', message: 'token invalido' } }),
    );
    await expect(api.version()).rejects.toMatchObject({
      status: 401,
      code: 'unauthorized',
      message: 'token invalido',
    });
  });

  it('extrai o offset de um 409', async () => {
    const { api } = makeApi(() =>
      resp(409, { error: { code: 'offset_mismatch', message: 'x' }, offset: 8 }),
    );
    const err = await api.putChunk('up1', 0, Uint8Array.from([1])).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(409);
    expect((err as ApiError).offset).toBe(8);
  });

  it('createTextEntry envia POST /entries com id, titulo e data', async () => {
    const { api, calls } = makeApi(() => resp(201, { id: 'en1', status: 'ready' }));
    const out = await api.createTextEntry({
      id: 'note_1',
      title: 'Minha nota',
      recorded_at: '2026-10-10T21:00:00.000Z',
      created_at: '2026-10-10T22:00:00.000Z',
    });
    expect(calls[0].url).toBe('http://host:8080/api/v1/entries');
    expect(calls[0].init?.method).toBe('POST');
    expect(calls[0].init?.headers?.['Content-Type']).toBe('application/json');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body).toEqual({
      id: 'note_1',
      title: 'Minha nota',
      recorded_at: '2026-10-10T21:00:00.000Z',
      created_at: '2026-10-10T22:00:00.000Z',
    });
    expect(out.id).toBe('en1');
  });

  it('409 de conflito traz campos e versoes lendo o corpo uma vez', async () => {
    const { api } = makeApi(() =>
      respOnce(409, {
        error: { code: 'conflict', message: 'a nota mudou no outro lugar' },
        conflict: ['title', 'recorded_at'],
        versions: { title: 'v2-titulo', recorded_at: 'v2-data' },
      }),
    );

    const err = await api
      .updateEntry('en1', { title: 'meu', versions: { title: 'v1', recorded_at: 'v1' } })
      .catch((error) => error);

    expect(err).toBeInstanceOf(ConflictError);
    expect((err as ConflictError).fields).toEqual(['title', 'recorded_at']);
    expect((err as ConflictError).versions).toEqual({
      title: 'v2-titulo',
      recorded_at: 'v2-data',
    });
  });

  it('pagina a lista de entradas com cursor e devolve next_cursor', async () => {
    const { api, calls } = makeApi(() =>
      resp(200, {
        entries: [{ id: 'en1' }],
        next_cursor: '500',
      }),
    );

    const page = await api.listEntriesPage(500);

    expect(calls[0].url).toBe('http://host:8080/api/v1/entries?limit=500');
    expect(page.entries).toHaveLength(1);
    expect(page.next_cursor).toBe('500');

    await api.listEntriesPage(500, '500');
    expect(calls[1].url).toBe('http://host:8080/api/v1/entries?limit=500&cursor=500');
  });

  it('revalida a lista de entradas por ETag e aceita 304', async () => {
    let round = 0;
    const { api, calls } = makeApi(() => {
      round += 1;
      if (round === 1) {
        return respWithHeaders(200, { entries: [{ id: 'en1' }] }, { etag: '"abc"' });
      }
      return { ok: false, status: 304, text: async () => '' };
    });

    const first = await api.listEntriesPage(500);
    expect(first.entries).toHaveLength(1);
    expect(first.etag).toBe('"abc"');

    const second = await api.listEntriesPage(500, undefined, first.etag);
    expect(calls[1].init?.headers?.['If-None-Match']).toBe('"abc"');
    expect(second).toEqual({ entries: [], notModified: true, etag: '"abc"' });
  });

  it('uploadAttachment envia X-Content-Sha256 e X-Attachment-Id quando sha256 informado', async () => {
    const { api, calls } = makeApi(() => resp(201, { id: 'at_1' }));
    const bytes = new Uint8Array([72, 101, 108, 108, 111]); // "Hello"
    const sha = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';
    const out = await api.uploadAttachment('e1', bytes, 'image/jpeg', 'at_1', sha);

    expect(calls[0].url).toBe('http://host:8080/api/v1/entries/e1/attachments');
    expect(calls[0].init?.method).toBe('POST');
    expect(calls[0].init?.headers?.['X-Attachment-Id']).toBe('at_1');
    expect(calls[0].init?.headers?.['X-Content-Sha256']).toBe(sha);
    expect(calls[0].init?.body).toBe(bytes);
    expect(out.id).toBe('at_1');
  });

  it('uploadAttachment nao envia X-Content-Sha256 sem o quinto argumento', async () => {
    const { api, calls } = makeApi(() => resp(201, { id: 'at_1' }));
    const bytes = new Uint8Array([1, 2, 3]);
    await api.uploadAttachment('e1', bytes, 'image/jpeg');

    expect(calls[0].init?.headers?.['X-Content-Sha256']).toBeUndefined();
    expect(calls[0].init?.headers?.['X-Attachment-Id']).toBeUndefined();
  });
});
