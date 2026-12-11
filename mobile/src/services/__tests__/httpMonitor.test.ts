/**
 * Vigia de requisicoes: caminho sem id e rajada por janela de um segundo.
 */

import {
  createHttpBurstCollector,
  normalizeRequestPath,
  type HttpBurstReport,
  type HttpSample,
} from '../httpMonitor';

function sample(overrides: Partial<HttpSample> = {}): HttpSample {
  return {
    method: 'GET',
    path: '/api/v1/entries',
    status: 200,
    bytes: 100,
    ms: 5,
    ...overrides,
  };
}

describe('normalizeRequestPath', () => {
  it('troca id hex, ULID de nota e de gravacao por :id', () => {
    expect(normalizeRequestPath('https://api.local/api/v1/entries/968c8ea98fc7f91444784cc84d156cc9')).toBe(
      '/api/v1/entries/:id',
    );
    expect(normalizeRequestPath('https://api.local/api/v1/entries/note_01M9E0KXKSAMMCDA3RYM55HKCW')).toBe(
      '/api/v1/entries/:id',
    );
    expect(normalizeRequestPath('https://api.local/api/v1/entries/rec_01M9E0KYGJZGQVBK8QYTCF8ZSH')).toBe(
      '/api/v1/entries/:id',
    );
    expect(normalizeRequestPath('https://api.local/api/v1/attachments/968c8ea98fc7f91444784cc84d156cc9')).toBe(
      '/api/v1/attachments/:id',
    );
  });

  it('descarta a query e preserva o caminho fixo', () => {
    expect(
      normalizeRequestPath('https://api.local/api/v1/entries?limit=500&cursor=500&q=segredo'),
    ).toBe('/api/v1/entries');
  });
});

describe('createHttpBurstCollector', () => {
  it('avisa quando muitas requisicoes caem na mesma janela', () => {
    const reports: HttpBurstReport[] = [];
    let now = 0;
    const collector = createHttpBurstCollector((report) => reports.push(report), () => now);

    for (let index = 0; index < 10; index += 1) {
      collector.record(sample({ path: index % 2 ? '/api/v1/entries/:id' : '/api/v1/entries' }));
    }

    expect(reports).toHaveLength(1);
    expect(reports[0].count).toBe(10);
    expect(reports[0].bytes).toBe(1_000);
    expect(reports[0].paths.map((item) => item.path)).toEqual([
      '/api/v1/entries',
      '/api/v1/entries/:id',
    ]);
    // Nada mais dispara dentro do cooldown.
    now += 5_000;
    collector.record(sample());
    expect(reports).toHaveLength(1);
  });

  it('avisa com uma unica resposta grande (o caso da nota de 5 KB)', () => {
    const reports: HttpBurstReport[] = [];
    const collector = createHttpBurstCollector((report) => reports.push(report), () => 0);

    collector.record(sample({ path: '/api/v1/entries/:id', bytes: 1_500_000 }));

    expect(reports).toHaveLength(1);
    expect(reports[0].bytes).toBe(1_500_000);
    expect(reports[0].count).toBe(1);
    expect(reports[0].paths[0]).toEqual({
      path: '/api/v1/entries/:id',
      count: 1,
      bytes: 1_500_000,
    });
  });

  it('nao avisa para poucas requisicoes pequenas', () => {
    const reports: HttpBurstReport[] = [];
    let now = 0;
    const collector = createHttpBurstCollector((report) => reports.push(report), () => now);

    collector.record(sample({ bytes: 500 }));
    now += 400;
    collector.record(sample({ bytes: 500 }));
    now += 700;
    collector.record(sample({ bytes: 500 }));

    expect(reports).toHaveLength(0);
  });
});
