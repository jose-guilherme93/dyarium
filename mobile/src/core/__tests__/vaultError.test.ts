import { vaultErrorDetail, vaultErrorText, type VaultFailure } from '../vaultError';

describe('texto das falhas do cofre', () => {
  it('cada tipo tem uma frase propria e acionavel', () => {
    expect(vaultErrorText('auth')).toMatch(/entrar de novo/i);
    expect(vaultErrorText('mismatch')).toMatch(/outro cofre/i);
    expect(vaultErrorText('corrupt')).toMatch(/não abriu/i);
    expect(vaultErrorText('local')).toMatch(/mídia local/i);
    expect(vaultErrorText('network')).toMatch(/conexão/i);
    expect(vaultErrorText(null)).toBe('');
  });

  it('o detalhe junta tipo, etapa e motivo sem virar paragrafo', () => {
    const failure: VaultFailure = {
      kind: 'corrupt',
      stage: 'decrypting',
      reason: 'versao de estado desconhecida',
      at: '2026-12-05T00:00:00.000Z',
    };
    expect(vaultErrorDetail(failure)).toBe(
      'corrupt · decrypting · versao de estado desconhecida',
    );
    expect(vaultErrorDetail({ ...failure, stage: null, reason: '' })).toBe('corrupt');
    expect(vaultErrorDetail(null)).toBe('');
  });
});
