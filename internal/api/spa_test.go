package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// Arquivo estatico ausente vira 404 sem cache. O fallback antigo devolvia o
// index.html com 200 e, em assets/, com Cache-Control immutable: um bundle
// velho pedindo o chunk que o deploy removeu continuava quebrado por um dia.
func TestMissingAssetIs404(t *testing.T) {
	srv := newTestServer(t)
	handler := srv.Handler()

	for _, path := range []string{
		"/assets/nao-existe-abc123.js",
		"/ort/nao-existe.wasm",
		"/fonts/nao-existe.woff2",
		"/sw.js",
	} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusNotFound {
			t.Fatalf("%s: status = %d, want 404", path, rec.Code)
		}
		if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
			t.Fatalf("%s: cache-control = %q, want no-store", path, cc)
		}
	}
}

// Rota de SPA (sem extensao, fora das pastas de asset) continua caindo no
// index.html, senao o app nao abriria em /notas, /lab nem /config.
func TestSpaRouteFallsBackToIndex(t *testing.T) {
	srv := newTestServer(t)
	handler := srv.Handler()

	for _, path := range []string{"/notas", "/lab", "/config/qualquer"} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: status = %d, want 200", path, rec.Code)
		}
		if rec.Body.Len() == 0 {
			t.Fatalf("%s: index veio vazio", path)
		}
	}
}
