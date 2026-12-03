-- Sessoes de login do site: a permissao do Google fica cifrada aqui.
--
-- O que entra: id da sessao (hash SHA-256 de um valor aleatorio), refresh token
-- cifrado com AES-GCM, e-mail e nome da conta, escopos, datas.
-- O que nunca entra: token de acesso em claro, nota, audio ou transcricao.
--
-- A linha e apagada no sair e quando o Google recusa a renovacao. O prazo e
-- deslizante: cada renovacao empurra 90 dias.

CREATE TABLE IF NOT EXISTS auth_session (
  id TEXT PRIMARY KEY,
  refresh_enc TEXT NOT NULL,
  email TEXT,
  name TEXT,
  scope TEXT,
  created_at INTEGER NOT NULL,
  last_used INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS auth_session_expires ON auth_session (expires_at);
