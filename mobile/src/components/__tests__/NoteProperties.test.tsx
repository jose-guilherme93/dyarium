import { fireEvent, render, screen } from '@testing-library/react-native';

import { NoteProperties } from '../NoteProperties';

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-safe-area-context', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('react-native-safe-area-context/jest/mock').default,
);

const typography = { family: 'system', size: 16, weight: 'regular' } as const;

describe('NoteProperties', () => {
  it('mostra as infos, a analise e a letra na mesma tela', () => {
    render(
      <NoteProperties
        visible
        title="Reunião de segunda"
        dateText="01/10 10:00"
        words={128}
        minutes={2}
        notebookName="Trabalho"
        tags={['cliente']}
        details={[
          { label: 'Gravada em', value: '01/10 10:00' },
          { label: 'Palavras', value: '128' },
          { label: 'Status', value: 'Pronta' },
        ]}
        history={[]}
        historyLoading={false}
        typography={typography}
        onChangeTypography={jest.fn()}
        sampleText="O sol ainda baixo, o cheiro de café na barra."
        onClose={jest.fn()}
      />,
    );

    expect(screen.getByText('Propriedades')).toBeTruthy();
    expect(screen.getByText('Análise')).toBeTruthy();
    expect(screen.getByText('Organização')).toBeTruthy();
    expect(screen.getByText('Letra')).toBeTruthy();
    expect(screen.getByText('Detalhes')).toBeTruthy();
    expect(screen.getByText('Histórico')).toBeTruthy();

    // As infos da versao antiga continuam visiveis.
    expect(screen.getByText('Gravada em')).toBeTruthy();
    expect(screen.getByText('Palavras')).toBeTruthy();
    expect(screen.getByText('Status')).toBeTruthy();
    expect(screen.getByText('Trabalho')).toBeTruthy();

    // A letra fecha com a amostra do texto real da nota.
    expect(screen.getByText('amostra')).toBeTruthy();
    expect(screen.getByText('O sol ainda baixo, o cheiro de café na barra.')).toBeTruthy();
  });

  it('esconde a amostra quando a nota ainda nao tem texto', () => {
    render(
      <NoteProperties
        visible
        title="Nota"
        dateText="01/10 10:00"
        words={null}
        minutes={null}
        notebookName="Trabalho"
        tags={[]}
        details={[]}
        history={[]}
        historyLoading={false}
        typography={typography}
        onChangeTypography={jest.fn()}
        sampleText="   "
        onClose={jest.fn()}
      />,
    );

    expect(screen.queryByText('amostra')).toBeNull();
    expect(screen.getByText('Letra')).toBeTruthy();
  });

  it('compartilha e abre a analise completa a partir da ficha', () => {
    const onShare = jest.fn();
    const onOpenAnalysis = jest.fn();

    render(
      <NoteProperties
        visible
        title="Nota"
        dateText="01/10 10:00"
        words={null}
        minutes={null}
        analysis={{ summary: 'Resumo curto', sentimentLabel: 'neutro', comprehension: 42 }}
        notebookName="Trabalho"
        tags={[]}
        details={[]}
        history={[]}
        historyLoading={false}
        typography={typography}
        onChangeTypography={jest.fn()}
        onClose={jest.fn()}
        onShare={onShare}
        onOpenAnalysis={onOpenAnalysis}
      />,
    );

    fireEvent.press(screen.getByLabelText('Compartilhar nota'));
    expect(onShare).toHaveBeenCalledTimes(1);

    fireEvent.press(screen.getByLabelText('Ver análise completa'));
    expect(onOpenAnalysis).toHaveBeenCalledTimes(1);
  });

  it('troca fonte, tamanho e peso da nota', () => {
    const onChangeTypography = jest.fn();

    render(
      <NoteProperties
        visible
        title="Nota"
        dateText="01/10 10:00"
        words={null}
        minutes={null}
        notebookName="Trabalho"
        tags={[]}
        details={[]}
        history={[]}
        historyLoading={false}
        typography={typography}
        onChangeTypography={onChangeTypography}
        onClose={jest.fn()}
      />,
    );

    fireEvent.press(screen.getByLabelText('Serifada'));
    expect(onChangeTypography).toHaveBeenCalledWith({ ...typography, family: 'serif' });

    fireEvent.press(screen.getByLabelText('Aumentar fonte'));
    expect(onChangeTypography).toHaveBeenCalledWith({ ...typography, size: 17 });

    fireEvent.press(screen.getByLabelText('Forte'));
    expect(onChangeTypography).toHaveBeenCalledWith({ ...typography, weight: 'bold' });
  });
});
