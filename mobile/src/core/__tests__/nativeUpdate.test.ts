import {
  DEV_NATIVE_UPDATE_URL,
  isNewerNativeUpdate,
  nativeUpdateManifestUrl,
  parseNativeUpdate,
  NATIVE_UPDATE_URL,
} from '../nativeUpdate';

const valid = {
  version: '0.15.0',
  versionCode: 31,
  runtimeVersion: 'native-3',
  apkUrl: 'https://github.com/jose-guilherme93/dyarium/releases/download/mobile-latest/dyarium.apk',
  sha256: '34ac1777b395db5ca3aff6738c5a09dac0b028a22090f181aef03da744575fc1',
  size: 133_440_447,
};

describe('parseNativeUpdate', () => {
  it('aceita o manifesto completo', () => {
    expect(parseNativeUpdate(JSON.stringify(valid))).toEqual(valid);
  });

  it('recusa versao, codigo, url ou hash invalidos', () => {
    expect(() => parseNativeUpdate('{')).toThrow('manifesto');
    expect(() => parseNativeUpdate(JSON.stringify({ ...valid, version: '' }))).toThrow();
    expect(() => parseNativeUpdate(JSON.stringify({ ...valid, versionCode: 0 }))).toThrow();
    expect(() => parseNativeUpdate(JSON.stringify({ ...valid, versionCode: 1.5 }))).toThrow();
    expect(() => parseNativeUpdate(JSON.stringify({ ...valid, apkUrl: 'http://x/apk' }))).toThrow();
    expect(() => parseNativeUpdate(JSON.stringify({ ...valid, sha256: 'abc' }))).toThrow();
    expect(() => parseNativeUpdate(JSON.stringify({ ...valid, size: 0 }))).toThrow();
    expect(() => parseNativeUpdate(JSON.stringify({ ...valid, size: 400 * 1024 * 1024 }))).toThrow();
  });

  it('recusa manifesto grande demais', () => {
    expect(() => parseNativeUpdate('x'.repeat(65 * 1024))).toThrow();
  });
});

describe('isNewerNativeUpdate', () => {
  it('so aceita codigo maior', () => {
    expect(isNewerNativeUpdate({ versionCode: 31 }, 30)).toBe(true);
    expect(isNewerNativeUpdate({ versionCode: 30 }, 30)).toBe(false);
    expect(isNewerNativeUpdate({ versionCode: 29 }, 30)).toBe(false);
  });
});

describe('nativeUpdateManifestUrl', () => {
  it('usa o canal estavel em producao', () => {
    expect(nativeUpdateManifestUrl('', false)).toBe(NATIVE_UPDATE_URL);
    expect(nativeUpdateManifestUrl(undefined, false)).toBe(NATIVE_UPDATE_URL);
  });

  it('usa o canal de dev no dev client, mesmo sem env do perfil', () => {
    // Metro nao carrega o env do eas.json: __DEV__ e o sinal que sobra.
    expect(nativeUpdateManifestUrl('', true)).toBe(DEV_NATIVE_UPDATE_URL);
    expect(nativeUpdateManifestUrl(undefined, true)).toBe(DEV_NATIVE_UPDATE_URL);
  });

  it('aceita override apenas https', () => {
    expect(nativeUpdateManifestUrl('https://exemplo.com/update.json')).toBe(
      'https://exemplo.com/update.json',
    );
    expect(nativeUpdateManifestUrl('http://exemplo.com/update.json', false)).toBe(
      NATIVE_UPDATE_URL,
    );
  });
});
