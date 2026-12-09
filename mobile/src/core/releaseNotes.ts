/**
 * Novidades da versao que este bundle entrega.
 *
 * O banner aparece uma vez por versao: a marca fica no banco do aparelho e e
 * comparada com `version`. Como o bundle chega por OTA, quem atualiza ve o
 * resumo do que mudou na primeira abertura depois da atualizacao.
 */

export interface ReleaseNotes {
  version: string;
  title: string;
  items: string[];
}

export const CURRENT_RELEASE: ReleaseNotes = {
  version: '0.18.1',
  title: 'Áudio e análise sem travar a interface',
  items: [
    'A gravação não trava mais quando há transcrição, análise ou revisão rodando; o microfone tem prioridade.',
    'A atualização OTA agora grava o canal do EAS no APK local; o app volta a receber atualizações sozinho.',
    'Pausar libera o microfone de verdade: o indicador do Android some e volta ao retomar.',
    'A onda nasce no centro e cresce só para a esquerda, com a ponta antiga desbotada; o cronômetro ficou maior.',
    'O card de áudio mantém o play no lugar e a onda estável. A lixeira saiu: tocar na área do tempo remove o áudio.',
    'Todo áudio sem transcrição pode ser transcrito, inclusive em nota criada sem áudio.',
    'A análise continua em segundo plano com etapa, blocos, tempo e tok/s; reabrir a nota mantém o andamento.',
    'A transcrição não some durante a análise ou a revisão.',
    'Botões não repetem a ação; dois “voltar” na nota não fecham o app; o cartão inteiro abre a nota.',
    'A sincronização só aparece com servidor próprio conectado; quem usa só o Drive não vê a fila.',
    'Títulos automáticos antigos viram data canônica e a prévia da nota perde marcadores de áudio e markdown.',
    'O cofre do Drive é o mesmo na web e no app, escolhendo a pasta que tem key.txt.',
  ],
};

/** Chave da marca de "já vi as novidades desta versão". */
export const RELEASE_SEEN_KEY = 'dyarium.release.seen';
