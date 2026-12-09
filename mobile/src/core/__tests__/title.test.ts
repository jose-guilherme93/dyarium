import { displayTitle, formatTitle, toRecordedAt } from '../title';

describe('formatTitle', () => {
  it('formata data e hora locais como dd/MM/yyyy HH:mm', () => {
    const d = new Date(2026, 9, 10, 21, 5, 3); // 10/out/2026 21:05 local
    expect(formatTitle(d)).toBe('10/10/2026 21:05');
  });

  it('preenche com zero a esquerda', () => {
    const d = new Date(2026, 0, 3, 9, 7);
    expect(formatTitle(d)).toBe('03/01/2026 09:07');
  });

  it('gera recorded_at em ISO UTC', () => {
    const d = new Date('2026-10-10T21:05:03.000Z');
    expect(toRecordedAt(d)).toBe('2026-10-10T21:05:03.000Z');
  });
});

describe('displayTitle', () => {
  it('usa o titulo do usuario quando existe', () => {
    expect(displayTitle({ title: 'Reuniao', text: 'outra coisa' })).toBe('Reuniao');
  });

  it('cai para a primeira linha do texto quando nao ha titulo', () => {
    expect(displayTitle({ title: '  ', text: '**Oi**\nsegunda linha' })).toBe('Oi');
  });

  it('cai para a primeira linha da transcricao quando nao ha texto', () => {
    expect(displayTitle({ text: '', transcript: 'bom dia. tudo bem?' })).toBe('bom dia. tudo bem?');
  });

  it('usa um rotulo seguro quando nao ha nada', () => {
    expect(displayTitle({})).toBe('Sem título');
  });

  it('usa a data e a hora como titulo provisorio quando so ha audio', () => {
    const d = new Date(2026, 9, 10, 21, 5);
    expect(displayTitle({ text: '!audio[attachment:att_123]', recordedAt: d.toISOString() })).toBe(
      formatTitle(d),
    );
  });

  it('ignora titulo que e o marcador de midia', () => {
    const d = new Date(2026, 9, 10, 21, 5);
    expect(
      displayTitle({
        title: '!audio[attachment:att_123]{d=19.81}',
        recordedAt: d.toISOString(),
      }),
    ).toBe(formatTitle(d));
  });

  it('data automatica em ingles vira o formato do produto', () => {
    const d = new Date(2024, 11, 10, 13, 0);
    expect(displayTitle({ title: 'Dec 10, 1.00 PM', recordedAt: d.toISOString() })).toBe(
      '10/12/2024 13:00',
    );
  });

  it('nota so com imagem usa a data como titulo', () => {
    const d = new Date(2026, 9, 10, 21, 5);
    expect(
      displayTitle({ text: '![foto](attachment:att_9){w=50}', recordedAt: d.toISOString() }),
    ).toBe(formatTitle(d));
  });

  it('acompanha a nova identidade da nota', () => {
    const note = { text: '**Primeira** linha' };
    expect(displayTitle(note)).toBe('Primeira linha');

    const edited = { ...note, text: 'Outra coisa' };
    expect(displayTitle(edited)).toBe('Outra coisa');
  });
});
