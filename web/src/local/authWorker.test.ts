// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cifrar, decifrar, handleAuth, type AuthDatabase, type AuthEnv } from "../../../worker/auth";

interface Linha {
  id: string;
  refresh_enc: string;
  email: string | null;
  name: string | null;
  scope: string | null;
  created_at: number;
  last_used: number;
  expires_at: number;
}

/** D1 de mentira: guarda as linhas e entende so as consultas do auth. */
function banco() {
  const linhas = new Map<string, Linha>();
  const db: AuthDatabase = {
    prepare(sql) {
      let valores: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          valores = args;
          return stmt;
        },
        async run() {
          if (sql.includes("INSERT INTO auth_session")) {
            const [id, refresh_enc, email, name, scope, created_at, last_used, expires_at] =
              valores as [string, string, string | null, string | null, string | null, number, number, number];
            linhas.set(id, { id, refresh_enc, email, name, scope, created_at, last_used, expires_at });
          } else if (sql.includes("UPDATE auth_session")) {
            const [refresh_enc, last_used, expires_at, id] = valores as [string, number, number, string];
            const linha = linhas.get(id);
            if (linha) Object.assign(linha, { refresh_enc, last_used, expires_at });
          } else if (sql.includes("DELETE FROM auth_session")) {
            linhas.delete(String(valores[0]));
          }
          return { success: true };
        },
        async first<T>() {
          if (sql.includes("SELECT * FROM auth_session")) {
            return (linhas.get(String(valores[0])) ?? null) as T | null;
          }
          return null;
        },
      };
      return stmt;
    },
  };
  return { db, linhas };
}

const CHAVE = Buffer.from("k".repeat(32)).toString("base64");
const SEGREDO_GOOGLE = "refresh-token-do-google";

function respostaJson(dados: unknown, status = 200): Response {
  return new Response(JSON.stringify(dados), { status, headers: { "Content-Type": "application/json" } });
}

function env(db: AuthDatabase): AuthEnv {
  return {
    DB: db,
    GOOGLE_CLIENT_ID: "client-id",
    GOOGLE_CLIENT_SECRET: "client-secret",
    TOKEN_KEY: CHAVE,
  };
}

function trocaRequest(corpo: unknown): Request {
  return new Request("https://api.exemplo/auth/exchange", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://dyarium.exemplo" },
    body: JSON.stringify(corpo),
  });
}

const PEDIDO = {
  code: "codigo-123",
  code_verifier: "v".repeat(64),
  redirect_uri: "https://dyarium.exemplo/",
};

let buscar: ReturnType<typeof vi.fn>;

beforeEach(() => {
  buscar = vi.fn(async (url: RequestInfo | URL) => {
    const texto = String(url);
    if (texto.includes("oauth2.googleapis.com/token")) {
      return respostaJson({
        access_token: "access-1",
        expires_in: 3600,
        refresh_token: SEGREDO_GOOGLE,
        scope: "openid email profile https://www.googleapis.com/auth/drive.file",
      });
    }
    if (texto.includes("openidconnect.googleapis.com")) {
      return respostaJson({ email: "pessoa@exemplo.com", name: "Pessoa" });
    }
    return respostaJson({});
  });
  vi.stubGlobal("fetch", buscar);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("login pelo Worker", () => {
  it("troca o codigo, guarda o refresh cifrado e devolve um id de sessao", async () => {
    const { db, linhas } = banco();
    const resposta = await handleAuth(trocaRequest(PEDIDO), env(db));
    const corpo = await resposta!.json();

    expect(resposta!.status).toBe(200);
    expect(corpo.access_token).toBe("access-1");
    expect(corpo.session).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(corpo.email).toBe("pessoa@exemplo.com");
    expect(linhas.size).toBe(1);
    const linha = [...linhas.values()][0];
    // O refresh token nao aparece em claro no banco.
    expect(linha.refresh_enc).not.toContain(SEGREDO_GOOGLE);
    expect(await decifrar(CHAVE, linha.refresh_enc)).toBe(SEGREDO_GOOGLE);
    // O id guardado e o hash do id devolvido, nao o proprio id.
    expect(linha.id).not.toBe(corpo.session);
  });

  it("recusa quando o usuario nao autorizou o Drive", async () => {
    buscar.mockImplementationOnce(async () =>
      respostaJson({
        access_token: "access-1",
        expires_in: 3600,
        refresh_token: SEGREDO_GOOGLE,
        scope: "openid email profile",
      }),
    );
    const { db } = banco();

    const resposta = await handleAuth(trocaRequest(PEDIDO), env(db));

    expect(resposta!.status).toBe(403);
    expect(await resposta!.json()).toMatchObject({ error: "drive_nao_autorizado" });
  });

  it("pede consentimento quando o Google nao entrega refresh token", async () => {
    buscar.mockImplementationOnce(async () =>
      respostaJson({
        access_token: "access-1",
        expires_in: 3600,
        scope: "openid email profile https://www.googleapis.com/auth/drive.file",
      }),
    );
    const { db } = banco();

    const resposta = await handleAuth(trocaRequest(PEDIDO), env(db));

    expect(resposta!.status).toBe(409);
    expect(await resposta!.json()).toMatchObject({ error: "consent_necessario" });
  });

  it("recusa origem diferente do redirect", async () => {
    const { db } = banco();
    const request = trocaRequest({ ...PEDIDO, redirect_uri: "https://outro.exemplo/" });

    const resposta = await handleAuth(request, env(db));

    expect(resposta!.status).toBe(403);
    expect(await resposta!.json()).toMatchObject({ error: "origem_invalida" });
  });

  it("renova em silencio com o refresh guardado", async () => {
    const { db, linhas } = banco();
    const troca = await (await handleAuth(trocaRequest(PEDIDO), env(db)))!.json();
    buscar.mockImplementationOnce(async (url: RequestInfo | URL) => {
      expect(String(url)).toContain("oauth2.googleapis.com/token");
      return respostaJson({
        access_token: "access-2",
        expires_in: 3600,
        scope: "openid email profile https://www.googleapis.com/auth/drive.file",
      });
    });
    const request = new Request("https://api.exemplo/auth/token", {
      method: "POST",
      headers: { Authorization: `Bearer ${troca.session}` },
    });

    const resposta = await handleAuth(request, env(db));
    const corpo = await resposta!.json();

    expect(resposta!.status).toBe(200);
    expect(corpo.access_token).toBe("access-2");
    expect(corpo.session).toBe(troca.session);
    // Continua guardando o mesmo refresh, sem criar outra sessao.
    expect(linhas.size).toBe(1);
    expect(await decifrar(CHAVE, [...linhas.values()][0].refresh_enc)).toBe(SEGREDO_GOOGLE);
  });

  it("apaga a sessao quando o Google recusa a renovacao", async () => {
    const { db, linhas } = banco();
    const troca = await (await handleAuth(trocaRequest(PEDIDO), env(db)))!.json();
    buscar.mockImplementationOnce(async () => respostaJson({ error: "invalid_grant" }, 400));
    const request = new Request("https://api.exemplo/auth/token", {
      method: "POST",
      headers: { Authorization: `Bearer ${troca.session}` },
    });

    const resposta = await handleAuth(request, env(db));

    expect(resposta!.status).toBe(401);
    expect(linhas.size).toBe(0);
  });

  it("sair revoga no Google e apaga a linha", async () => {
    const { db, linhas } = banco();
    const troca = await (await handleAuth(trocaRequest(PEDIDO), env(db)))!.json();
    const request = new Request("https://api.exemplo/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${troca.session}` },
    });

    const resposta = await handleAuth(request, env(db));

    expect(resposta!.status).toBe(204);
    expect(linhas.size).toBe(0);
    expect(buscar.mock.calls.some(([url]) => String(url).includes("revoke"))).toBe(true);
  });

  it("sem sessao valida devolve 401", async () => {
    const { db } = banco();
    const request = new Request("https://api.exemplo/auth/me", {
      headers: { Authorization: "Bearer invalido" },
    });

    const resposta = await handleAuth(request, env(db));

    expect(resposta!.status).toBe(401);
  });
});

describe("cifra do refresh token", () => {
  it("ida e volta e recusa chave diferente", async () => {
    const envelope = await cifrar(CHAVE, SEGREDO_GOOGLE);
    expect(envelope).not.toContain(SEGREDO_GOOGLE);
    expect(await decifrar(CHAVE, envelope)).toBe(SEGREDO_GOOGLE);
    const outra = Buffer.from("z".repeat(32)).toString("base64");
    await expect(decifrar(outra, envelope)).rejects.toBeTruthy();
  });

  it("cada cifra tem IV proprio", async () => {
    const a = await cifrar(CHAVE, SEGREDO_GOOGLE);
    const b = await cifrar(CHAVE, SEGREDO_GOOGLE);
    expect(a).not.toBe(b);
  });
});
