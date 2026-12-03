import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AUTH_SESSION_KEY,
  AUTH_STATE_KEY,
  AUTH_VERIFIER_KEY,
  consumeAuthReturn,
  hasAuthReturn,
  renewAuthToken,
  startAuthLogin,
} from "./authSession";

const SCOPE = "openid email profile https://www.googleapis.com/auth/drive.file";

function json(dados: unknown, status = 200): Response {
  return new Response(JSON.stringify(dados), { status, headers: { "Content-Type": "application/json" } });
}

let buscar: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "client-id-de-teste");
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  buscar = vi.fn(async () => json({ access_token: "a1", expires_in: 3600, scope: SCOPE, session: "sessao-1" }));
  vi.stubGlobal("fetch", buscar);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("login por codigo + PKCE", () => {
  it("monta a URL com PKCE e guarda verificador e state", async () => {
    const navegar = vi.fn();

    await startAuthLogin(navegar);

    expect(navegar).toHaveBeenCalledTimes(1);
    const url = new URL(String(navegar.mock.calls[0][0]));
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBeTruthy();
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:3000/");
    expect(localStorage.getItem(AUTH_VERIFIER_KEY)).toBeTruthy();
    expect(localStorage.getItem(AUTH_STATE_KEY)).toBeTruthy();
    // O verificador nunca vai na URL.
    expect(url.searchParams.get("code_verifier")).toBeNull();
  });

  it("troca o codigo no Worker e guarda o id de sessao", async () => {
    localStorage.setItem(AUTH_STATE_KEY, "estado-1");
    localStorage.setItem("dyarium.auth.state.at", String(Date.now()));
    localStorage.setItem(AUTH_VERIFIER_KEY, "v".repeat(64));
    window.history.replaceState(null, "", "/?code=codigo-1&state=estado-1");

    const token = await consumeAuthReturn();

    expect(token?.accessToken).toBe("a1");
    expect(localStorage.getItem(AUTH_SESSION_KEY)).toBe("sessao-1");
    expect(localStorage.getItem(AUTH_STATE_KEY)).toBeNull();
    expect(localStorage.getItem(AUTH_VERIFIER_KEY)).toBeNull();
    expect(window.location.search).toBe("");
    const [url, init] = buscar.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toContain("/auth/exchange");
    expect(JSON.parse(String(init.body))).toMatchObject({ code: "codigo-1" });
  });

  it("recusa state que nao confere sem chamar o Worker", async () => {
    localStorage.setItem(AUTH_STATE_KEY, "estado-1");
    localStorage.setItem("dyarium.auth.state.at", String(Date.now()));
    localStorage.setItem(AUTH_VERIFIER_KEY, "v".repeat(64));
    window.history.replaceState(null, "", "/?code=codigo-1&state=outro");

    await expect(consumeAuthReturn()).rejects.toThrow(/nao confere/);
    expect(buscar).not.toHaveBeenCalled();
  });

  it("pede consentimento quando o Worker diz que falta refresh", async () => {
    localStorage.setItem(AUTH_STATE_KEY, "estado-1");
    localStorage.setItem("dyarium.auth.state.at", String(Date.now()));
    localStorage.setItem(AUTH_VERIFIER_KEY, "v".repeat(64));
    window.history.replaceState(null, "", "/?code=codigo-1&state=estado-1");
    buscar.mockResolvedValueOnce(json({ error: "consent_necessario" }, 409));

    await expect(consumeAuthReturn()).rejects.toThrow(/permissao de manter a sessao/);
    expect(localStorage.getItem("dyarium.auth.consent")).toBe("1");
  });

  it("sabe quando a URL e um retorno de login", () => {
    expect(hasAuthReturn()).toBe(false);
    window.history.replaceState(null, "", "/?code=x&state=y");
    expect(hasAuthReturn()).toBe(true);
  });
});

describe("renovacao silenciosa", () => {
  it("sem id de sessao nao chama o Worker", async () => {
    expect(await renewAuthToken()).toBeNull();
    expect(buscar).not.toHaveBeenCalled();
  });

  it("com sessao valida devolve token novo", async () => {
    localStorage.setItem(AUTH_SESSION_KEY, "sessao-1");
    const token = await renewAuthToken();
    expect(token?.accessToken).toBe("a1");
    const [url, init] = buscar.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toContain("/auth/token");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sessao-1");
  });

  it("sessao vencida apaga o id local", async () => {
    localStorage.setItem(AUTH_SESSION_KEY, "sessao-1");
    buscar.mockResolvedValueOnce(json({ error: "sessao_vencida" }, 401));
    expect(await renewAuthToken()).toBeNull();
    expect(localStorage.getItem(AUTH_SESSION_KEY)).toBeNull();
  });
});
