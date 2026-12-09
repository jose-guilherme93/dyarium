import { fireEvent, render, screen } from '@testing-library/react-native';

import { HomeNoteCard } from '@/components/HomeNoteCard';
import { formatStamp, noteDateIso } from '@/core/format';
import type { Recording } from '@/core/types';

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

const note: Recording = {
  id: 'n1',
  title: 'nota',
  recordedAt: '2026-10-19T10:00:00Z',
  dir: '',
  segmentCount: 0,
  status: 'completed',
  offset: 0,
  attempts: 0,
  notebookId: 'nb_trabalho',
  tags: ['viagem'],
  createdAt: '2026-10-19T10:00:00Z',
  updatedAt: '2026-10-19T10:00:00Z',
};

describe('HomeNoteCard', () => {
  it('abre a nota ao tocar em qualquer parte do cartao, inclusive a data', () => {
    const onOpen = jest.fn();
    render(<HomeNoteCard recording={note} onOpen={onOpen} onLongPress={jest.fn()} />);

    // A data faz parte da nota: o cartao inteiro e o alvo de abertura.
    fireEvent.press(screen.getByText(formatStamp(noteDateIso(note))));
    expect(onOpen).toHaveBeenCalledWith('n1');
  });

  it('mantem a tag como filtro, sem abrir a nota', () => {
    const onOpen = jest.fn();
    const onToggleTag = jest.fn();
    render(
      <HomeNoteCard
        recording={note}
        onOpen={onOpen}
        onLongPress={jest.fn()}
        onToggleTag={onToggleTag}
      />,
    );

    fireEvent.press(screen.getByText('viagem'));
    expect(onToggleTag).toHaveBeenCalledWith('viagem');
    expect(onOpen).not.toHaveBeenCalled();
  });
});
