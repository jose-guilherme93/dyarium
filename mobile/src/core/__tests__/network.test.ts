import { isPrivateHost, normalizeServerUrl } from '../network';

describe('isPrivateHost', () => {
  it('aceita loopback, LAN, tailnet e nome de maquina', () => {
    for (const host of [
      'localhost',
      '127.0.0.1',
      '10.0.2.2',
      '192.168.0.10',
      '172.20.1.2',
      '100.101.102.103',
      'minha-vps',
      'nas.local',
      'maquina.tailnet.ts.net',
      '::1',
      '[fd7a:115c:a1e0::1]',
    ]) {
      expect(isPrivateHost(host)).toBe(true);
    }
  });

  it('recusa host publico', () => {
    for (const host of ['dyarium.app', '8.8.8.8', '172.32.0.1', '1.1.1.1']) {
      expect(isPrivateHost(host)).toBe(false);
    }
  });
});

describe('normalizeServerUrl', () => {
  it('completa o esquema e remove a barra final', () => {
    expect(normalizeServerUrl('192.168.0.10:8080/')).toBe('http://192.168.0.10:8080');
    expect(normalizeServerUrl(' https://dyarium.app/ ')).toBe('https://dyarium.app');
  });

  it('nao deixa host publico usar http em claro', () => {
    expect(() => normalizeServerUrl('dyarium.app')).toThrow('host publico exige https');
    expect(() => normalizeServerUrl('http://8.8.8.8:8080')).toThrow('host publico exige https');
    expect(normalizeServerUrl('https://dyarium.app')).toBe('https://dyarium.app');
  });

  it('recusa esquema que nao seja http ou https', () => {
    expect(() => normalizeServerUrl('ftp://192.168.0.1')).toThrow('endereco invalido');
  });
});
