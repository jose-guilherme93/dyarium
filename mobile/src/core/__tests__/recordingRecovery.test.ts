import { ownsLiveRecorderFile } from '../recordingRecovery';
import type { Recording } from '../types';

function session(
  id: string,
  updatedAt: string,
  patch: Partial<Recording> = {},
): Pick<Recording, 'id' | 'status' | 'updatedAt' | 'recordedAt'> {
  return {
    id,
    status: 'interrupted',
    updatedAt,
    recordedAt: updatedAt,
    ...patch,
  };
}

describe('ownsLiveRecorderFile', () => {
  it('da o arquivo vivo para a sessao interrompida mais recente', () => {
    const list = [
      session('a', '2026-12-06T10:00:00.000Z'),
      session('b', '2026-12-06T11:00:00.000Z'),
    ];
    expect(ownsLiveRecorderFile('b', list)).toBe(true);
    expect(ownsLiveRecorderFile('a', list)).toBe(false);
  });

  it('recusa sessao que nao esta interrompida', () => {
    const list = [
      session('a', '2026-12-06T10:00:00.000Z'),
      session('b', '2026-12-06T11:00:00.000Z', {
        status: 'completed',
      }),
    ];
    expect(ownsLiveRecorderFile('b', list)).toBe(false);
    expect(ownsLiveRecorderFile('a', list)).toBe(true);
  });

  it('desempata pelo id quando os relogios sao iguais', () => {
    const at = '2026-12-06T11:00:00.000Z';
    const list = [session('01AAA', at), session('01BBB', at)];
    expect(ownsLiveRecorderFile('01BBB', list)).toBe(true);
    expect(ownsLiveRecorderFile('01AAA', list)).toBe(false);
  });
});
