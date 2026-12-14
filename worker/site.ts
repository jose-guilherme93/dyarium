/**
 * Worker do site no Cloudflare: assets estaticos + o runtime do ONNX.
 *
 * O site e um Worker com assets (web/dist). O runtime do ONNX nao cabe no
 * limite de 25 MiB por asset do Workers (a variante asyncify tem ~26 MiB),
 * entao os arquivos ficam num release do repositorio e este Worker os serve
 * em `/ort/` com o MIME correto, cache de um ano e Cache API na borda. O
 * service worker do site guarda a resposta no aparelho, entao a transcricao
 * continua funcionando offline depois do primeiro uso.
 *
 * O resto das rotas vai para os assets; rota sem arquivo cai no shell do SPA.
 * A API (Worker separado `dyarium-api`) e encaminhada pelo binding `API`
 * quando ele existe, para o site nao engolir /api nem /healthz.
 */

interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  ASSETS: Fetcher;
  API?: Fetcher;
}

/** Versao do runtime = arquivos de `onnxruntime-web` do lockfile. */
const RUNTIME_TAG = "ort-1.31.0-dev-20260914";
const RUNTIME_BASE = `https://github.com/jose-guilherme93/dyarium/releases/download/${RUNTIME_TAG}`;

const RUNTIME_TYPES: Record<string, string> = {
  "ort-wasm-simd-threaded.mjs": "text/javascript; charset=utf-8",
  "ort-wasm-simd-threaded.wasm": "application/wasm",
  "ort-wasm-simd-threaded.asyncify.mjs": "text/javascript; charset=utf-8",
  "ort-wasm-simd-threaded.asyncify.wasm": "application/wasm",
  "ort-wasm-simd-threaded.jsep.mjs": "text/javascript; charset=utf-8",
  "ort-wasm-simd-threaded.jsep.wasm": "application/wasm",
  "ort-wasm-simd-threaded.jspi.mjs": "text/javascript; charset=utf-8",
  "ort-wasm-simd-threaded.jspi.wasm": "application/wasm",
};

const CACHE_SECONDS = 31536000;

/**
 * Isolamento de origem: o ONNX Runtime usa SharedArrayBuffer para rodar com
 * mais de um fio e alocar os modelos maiores. `allow-popups` mantem a janela
 * do Google funcionando; os recursos do Google (GIS e avatares) mandam
 * `Cross-Origin-Resource-Policy: cross-origin`, entao passam pelo COEP.
 */
const ISOLATION_HEADERS: Record<string, string> = {
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

function isolated(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(ISOLATION_HEADERS)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function runtimeHeaders(name: string, upstream: Headers): Headers {
  const headers = new Headers();
  headers.set("Content-Type", RUNTIME_TYPES[name] ?? "application/octet-stream");
  const length = upstream.get("content-length");
  if (length) headers.set("Content-Length", length);
  headers.set("Cache-Control", `public, max-age=${CACHE_SECONDS}, immutable`);
  headers.set("X-Content-Type-Options", "nosniff");
  return headers;
}

async function serveRuntime(
  request: Request,
  name: string,
  ctx: ExecutionContext,
): Promise<Response> {
  const type = RUNTIME_TYPES[name];
  if (!type) return new Response("runtime desconhecido", { status: 404 });

  const url = new URL(request.url);
  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/ort/${name}`, { method: "GET" });

  const cached = await cache.match(cacheKey);
  if (cached) return isolated(cached);

  const upstream = await fetch(`${RUNTIME_BASE}/${name}`, {
    method: request.method === "HEAD" ? "HEAD" : "GET",
    redirect: "follow",
  });
  if (!upstream.ok) {
    return new Response("runtime indisponivel", { status: 502 });
  }

  const response = new Response(request.method === "HEAD" ? null : upstream.body, {
    status: 200,
    headers: runtimeHeaders(name, upstream.headers),
  });
  if (request.method !== "HEAD") {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return isolated(response);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith("/ort/")) {
      const name = path.slice("/ort/".length);
      if (!/^[a-z0-9.-]+\.(mjs|wasm)$/i.test(name) || name.includes("..")) {
        return new Response("runtime desconhecido", { status: 404 });
      }
      return serveRuntime(request, name, ctx);
    }

    // A API vive em outro Worker. O binding garante o encaminhamento mesmo
    // que a rota do Worker de API deixe de ser a mais especifica.
    if ((path === "/healthz" || path.startsWith("/api/")) && env.API) {
      return env.API.fetch(request);
    }

    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 404) return isolated(asset);

    // Rota do SPA (ex.: /admin, /privacidade, /lab): entrega o shell.
    if (request.method === "GET" && request.headers.get("accept")?.includes("text/html")) {
      return isolated(await env.ASSETS.fetch(new Request(new URL("/index.html", url), request)));
    }
    return isolated(asset);
  },
};
