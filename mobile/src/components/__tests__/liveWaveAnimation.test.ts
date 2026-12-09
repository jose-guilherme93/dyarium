import { MIN_BAR, growingWavePath } from '@/components/liveWaveAnimation';

describe('growingWavePath', () => {
  it('coloca a amostra mais nova no centro', () => {
    // Tres niveis, passo 10, altura 100, barra maxima 90.
    // A mais nova (ultima) fica em x = 25, que e o centro da area.
    const d = growingWavePath([0, 1, 1], 10, 100, 90, 50);

    expect(d).toContain('M25 5V95');
    // As antigas caminham so para a esquerda; o lado direito fica vazio.
    expect(d).toContain('M5 48.8V51.3');
    expect(d).toContain('M15 5V95');
    expect(d).not.toContain('M35');
    expect(d).not.toContain('M45');
  });

  it('cresce para a esquerda a partir do centro', () => {
    const d = growingWavePath([0.2, 0.8], 10, 100, 100, 30);

    // Duas amostras: a nova (0.8) no centro em x = 15; a antiga (0.2) em 5.
    expect(d).toContain('M15 10V90');
    expect(d).toContain('M5 40V60');
    expect(d).not.toContain('M25');
    expect(d.match(/M/g)).toHaveLength(2);
  });

  it('trata nivel zero como o traco minimo, nunca como barra vazia', () => {
    const d = growingWavePath([0], 10, 100, 90, 10);

    expect(d).toContain('M5 48.8V51.3');
    expect(MIN_BAR).toBe(2.5);
  });

  it('nunca passa da altura maxima da barra', () => {
    const d = growingWavePath([5], 10, 100, 90, 10);

    // Nivel fora da faixa e limitado a maxBar (90): topo 5, base 95.
    expect(d).toContain('M5 5V95');
  });

  it('sem amostras nao desenha caminho', () => {
    expect(growingWavePath([], 10, 100, 90, 10)).toBe('');
  });
});
