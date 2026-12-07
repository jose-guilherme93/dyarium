/**
 * Texto das falhas do cofre do Drive.
 *
 * A tela mostra uma frase curta e acionavel; o detalhe tecnico (etapa + motivo)
 * fica atras de um toque e no diagnostico. Nada aqui carrega conteudo de nota:
 * so o tipo da falha e a etapa em que ela aconteceu.
 */

export type VaultErrorKind =
  | 'auth'
  | 'config'
  | 'mismatch'
  | 'corrupt'
  | 'limit'
  | 'local'
  | 'network'
  | 'http';

export interface VaultFailure {
  kind: VaultErrorKind;
  /** Etapa do cofre em que falhou (`reading`, `decrypting`, `applying`, `sending`). */
  stage: string | null;
  /** Motivo tecnico, curto e sem segredo. */
  reason: string;
  at: string;
}

const TEXT: Record<VaultErrorKind, string> = {
  auth: 'Sessão do Google vencida. Entrar de novo.',
  config: 'Google não configurado neste app.',
  mismatch: 'Este Drive tem outro cofre.',
  corrupt: 'O cofre do Drive não abriu.',
  limit: 'Arquivo grande demais para o app.',
  local: 'Uma mídia local não está no aparelho.',
  network: 'Sem conexão com o Drive.',
  http: 'O Drive recusou a operação.',
};

/** Frase da tela. `ok` quando nao ha falha. */
export function vaultErrorText(kind: VaultErrorKind | null): string {
  return kind ? TEXT[kind] : '';
}

/** Linha tecnica para o toque em "detalhes" e para o diagnostico. */
export function vaultErrorDetail(failure: VaultFailure | null): string {
  if (!failure) return '';
  const stage = failure.stage ? ` · ${failure.stage}` : '';
  const reason = failure.reason ? ` · ${failure.reason}` : '';
  return `${failure.kind}${stage}${reason}`;
}
