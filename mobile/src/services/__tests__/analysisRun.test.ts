import {
  getAnalysisRun,
  resetAnalysisRunForTests,
  subscribeAnalysisRun,
  updateAnalysisRun,
} from '../analysisRun';

describe('analysisRun', () => {
  beforeEach(() => {
    resetAnalysisRunForTests();
  });

  it('guarda o andamento para a nota ser reaberta no meio da passada', () => {
    updateAnalysisRun('n1', {
      busy: true,
      stage: 'reading',
      progress: { read: 3, total: 10 },
      startedAt: 123,
    });

    expect(getAnalysisRun('n1')).toMatchObject({
      busy: true,
      stage: 'reading',
      progress: { read: 3, total: 10 },
      startedAt: 123,
    });
  });

  it('avisa quem esta olhando quando o estado muda', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeAnalysisRun('n1', listener);

    updateAnalysisRun('n1', { busy: true, stage: 'loading' });
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ busy: true, stage: 'loading' }),
    );

    unsubscribe();
    updateAnalysisRun('n1', { busy: false });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('nao guarda estado de entrada vazia', () => {
    updateAnalysisRun('', { busy: true });
    expect(getAnalysisRun('')).toBeNull();
  });

  it('preserva os campos que nao mudaram', () => {
    updateAnalysisRun('n1', { busy: true, startedAt: 10 });
    updateAnalysisRun('n1', { progress: { read: 1, total: 2 } });

    expect(getAnalysisRun('n1')).toMatchObject({
      busy: true,
      startedAt: 10,
      progress: { read: 1, total: 2 },
    });
  });
});
