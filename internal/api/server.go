// Package api implements the HTTP server, authentication and the embedded
// dashboard.
package api

import (
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/joseti/dyarium/internal/analyze"
	"github.com/joseti/dyarium/internal/config"
	"github.com/joseti/dyarium/internal/events"
	"github.com/joseti/dyarium/internal/ingest"
	"github.com/joseti/dyarium/internal/jobs"
	"github.com/joseti/dyarium/internal/llm"
	"github.com/joseti/dyarium/internal/models"
	"github.com/joseti/dyarium/internal/store"
	"github.com/joseti/dyarium/internal/webui"
)

// Deps groups the server dependencies.
type Deps struct {
	Config   config.Config
	Store    *store.Store
	Logger   *slog.Logger
	Version  Version
	Ingest   *ingest.Service
	Queue    *jobs.Queue
	Analyzer *analyze.Client
	Events   *events.Bus
	Models   *models.Manager
	// LocalAI is the embedded llama.cpp runtime; LLMModels is its GGUF store.
	// Both are nil when the build does not include llama-server.
	LocalAI   llm.Runner
	LLMModels llm.Store
	Canceller *jobs.Canceller
	Tokens    *TokenSource
	// Presence tracks the optional browser workers. Nil means an empty
	// registry, so the default behavior (server processes everything) holds.
	Presence *jobs.Presence
	// MCP is the streamable HTTP handler of the MCP server. Nil disables the
	// /mcp route, keeping tests and builds without it unchanged.
	MCP http.Handler
}

// Server holds the HTTP handlers and their dependencies.
type Server struct {
	deps    Deps
	pullsMu sync.Mutex
	pulls   map[string]*localPullState
}

// SyncContract is the current major version of the environment sync contract.
// Bump it only on a semantic change; additive fields keep the same major.
const SyncContract = "1"

// Version describes the build metadata reported by the API.
type Version struct {
	Version string
	Commit  string
	BuiltAt string
	// InstanceID is the stable identity of this environment. It survives
	// restarts, address changes and token changes; sync peers use it instead of
	// the URL.
	InstanceID string
	// SyncContract is the major version of the sync contract this server speaks.
	// A client that does not support it must refuse the connection before
	// writing anything.
	SyncContract string
}

// New builds a Server.
func New(deps Deps) *Server {
	if deps.Events == nil {
		deps.Events = events.NewBus()
	}
	if deps.Tokens == nil {
		deps.Tokens = NewTokenSource(deps.Config.Token, false)
	}
	if deps.Presence == nil {
		deps.Presence = jobs.NewPresence(jobs.WorkerTTL)
	}
	return &Server{deps: deps, pulls: map[string]*localPullState{}}
}

// Handler returns the root HTTP handler.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.handleHealth)
	mux.HandleFunc("GET /setup/state", s.handleSetupState)
	mux.HandleFunc("POST /setup", s.handleSetupClaim)

	protected := http.NewServeMux()
	protected.HandleFunc("GET /api/v1/version", s.handleVersion)
	protected.HandleFunc("GET /api/v1/sync/manifest", s.handleSyncManifest)

	protected.HandleFunc("POST /api/v1/uploads", s.handleCreateUpload)
	protected.HandleFunc("PUT /api/v1/uploads/{id}", s.handlePutUpload)
	protected.HandleFunc("GET /api/v1/uploads/{id}", s.handleGetUpload)
	protected.HandleFunc("POST /api/v1/uploads/{id}/complete", s.handleCompleteUpload)

	protected.HandleFunc("GET /api/v1/entries", s.handleListEntries)
	protected.HandleFunc("POST /api/v1/entries", s.handleCreateEntry)
	protected.HandleFunc("GET /api/v1/entries/{id}", s.handleGetEntry)
	protected.HandleFunc("PATCH /api/v1/entries/{id}", s.handlePatchEntry)
	protected.HandleFunc("DELETE /api/v1/entries/{id}", s.handleDeleteEntry)
	protected.HandleFunc("POST /api/v1/entries/{id}/restore", s.handleRestoreEntry)
	protected.HandleFunc("GET /api/v1/entries/{id}/audio", s.handleGetEntryAudio)
	protected.HandleFunc("GET /api/v1/entries/{id}/attachments", s.handleListAttachments)
	protected.HandleFunc("POST /api/v1/entries/{id}/attachments", s.handleCreateAttachment)
	protected.HandleFunc("GET /api/v1/attachments/{id}", s.handleGetAttachment)
	protected.HandleFunc("DELETE /api/v1/attachments/{id}", s.handleDeleteAttachment)

	protected.HandleFunc("GET /api/v1/entries/{id}/transcript", s.handleGetTranscript)
	protected.HandleFunc("GET /api/v1/entries/{id}/segments", s.handleListSegments)
	protected.HandleFunc("PUT /api/v1/entries/{id}/transcript", s.handlePutTranscript)
	protected.HandleFunc("PATCH /api/v1/entries/{id}/transcript/segments/{idx}", s.handleEditTranscriptSegment)
	protected.HandleFunc("PUT /api/v1/entries/{id}/transcript/revisions", s.handlePutTranscriptRevisions)
	protected.HandleFunc("POST /api/v1/entries/{id}/retranscribe", s.handleRetranscribe)
	protected.HandleFunc("POST /api/v1/entries/{id}/cancel", s.handleCancelEntry)
	protected.HandleFunc("GET /api/v1/entries/{id}/analysis", s.handleGetAnalysis)
	protected.HandleFunc("PUT /api/v1/entries/{id}/analysis", s.handlePutAnalysis)
	protected.HandleFunc("POST /api/v1/entries/{id}/analyze", s.handleAnalyze)

	protected.HandleFunc("GET /api/v1/entities", s.handleListEntities)
	protected.HandleFunc("GET /api/v1/entities/{kind}/{name}", s.handleGetEntity)
	protected.HandleFunc("GET /api/v1/entities/{kind}/{name}/mentions", s.handleEntityMentions)
	protected.HandleFunc("PATCH /api/v1/entities/{kind}/{name}", s.handleRenameEntity)
	protected.HandleFunc("POST /api/v1/entities/person/{name}/self", s.handleClaimSelf)
	protected.HandleFunc("PUT /api/v1/entities/{kind}/{name}/icon", s.handleSetEntityIcon)
	protected.HandleFunc("PUT /api/v1/entities/{kind}/{name}/label", s.handleSetEntityLabel)
	protected.HandleFunc("POST /api/v1/entities/{kind}/{name}/kind", s.handleChangeEntityKind)
	protected.HandleFunc("DELETE /api/v1/entities/{kind}/{name}", s.handleDeleteEntity)
	protected.HandleFunc("POST /api/v1/entity-rejections", s.handleAddEntityRejection)
	protected.HandleFunc("DELETE /api/v1/entity-rejections/{kind}/{name}", s.handleRemoveEntityRejection)
	protected.HandleFunc("POST /api/v1/entities/edits/{id}/undo", s.handleUndoEntityEdit)
	protected.HandleFunc("GET /api/v1/graph", s.handleGraph)
	protected.HandleFunc("GET /api/v1/mood", s.handleMood)
	protected.HandleFunc("GET /api/v1/analysis/runs/summary", s.handleAnalysisRunsSummary)

	protected.HandleFunc("PUT /api/v1/metrics", s.handlePutMetrics)
	protected.HandleFunc("GET /api/v1/metrics", s.handleListMetrics)
	protected.HandleFunc("DELETE /api/v1/metrics/{device_id}", s.handleDeleteMetrics)

	protected.HandleFunc("GET /api/v1/entries/{id}/notes", s.handleListNotes)
	protected.HandleFunc("POST /api/v1/entries/{id}/notes", s.handleCreateNote)
	protected.HandleFunc("GET /api/v1/notes/{id}", s.handleGetNote)
	protected.HandleFunc("PUT /api/v1/notes/{id}", s.handleUpdateNote)
	protected.HandleFunc("DELETE /api/v1/notes/{id}", s.handleDeleteNote)
	protected.HandleFunc("GET /api/v1/notes/{id}/revisions", s.handleListRevisions)

	protected.HandleFunc("GET /api/v1/entries/{id}/tags", s.handleListEntryTags)
	protected.HandleFunc("PUT /api/v1/entries/{id}/tags", s.handleSetEntryTags)

	protected.HandleFunc("GET /api/v1/entries/{id}/links", s.handleListLinks)
	protected.HandleFunc("POST /api/v1/entries/{id}/links", s.handleCreateLink)
	protected.HandleFunc("DELETE /api/v1/links/{id}", s.handleDeleteLink)

	protected.HandleFunc("GET /api/v1/tags", s.handleListTags)
	protected.HandleFunc("POST /api/v1/tags", s.handleCreateTag)
	protected.HandleFunc("PATCH /api/v1/tags/{id}", s.handleUpdateTag)
	protected.HandleFunc("DELETE /api/v1/tags/{id}", s.handleDeleteTag)

	protected.HandleFunc("GET /api/v1/notebooks", s.handleListNotebooks)
	protected.HandleFunc("POST /api/v1/notebooks", s.handleCreateNotebook)
	protected.HandleFunc("PATCH /api/v1/notebooks/{id}", s.handleUpdateNotebook)
	protected.HandleFunc("DELETE /api/v1/notebooks/{id}", s.handleDeleteNotebook)
	protected.HandleFunc("PUT /api/v1/notebooks/{id}/chapters/order", s.handleReorderChapters)
	protected.HandleFunc("GET /api/v1/notebooks/{id}/writing", s.handleGetWriting)
	protected.HandleFunc("GET /api/v1/notebooks/{id}/cover", s.handleGetBookCover)
	protected.HandleFunc("PUT /api/v1/notebooks/{id}/cover", s.handlePutBookCover)
	protected.HandleFunc("DELETE /api/v1/notebooks/{id}/cover", s.handleDeleteBookCover)
	protected.HandleFunc("GET /api/v1/notebooks/{id}/entities", s.handleBookEntities)

	protected.HandleFunc("GET /api/v1/settings", s.handleGetSettings)
	protected.HandleFunc("PUT /api/v1/settings", s.handlePutSettings)
	protected.HandleFunc("GET /api/v1/mcp/projects", s.handleMCPProjects)
	protected.HandleFunc("GET /api/v1/analyze/models", s.handleListAnalyzeModels)
	protected.HandleFunc("GET /api/v1/analyze/local", s.handleLocalAnalysis)
	protected.HandleFunc("POST /api/v1/analyze/local", s.handleSetupLocalAnalysis)

	protected.HandleFunc("GET /api/v1/models", s.handleListModels)
	protected.HandleFunc("POST /api/v1/models/download", s.handleDownloadModel)

	// Optional browser worker: the dashboard claims transcribe/analyze jobs,
	// processes them locally and uploads the result. Off unless a worker
	// registers and asks to process the queue.
	if s.deps.Config.BrowserWorkerEnabled {
		protected.HandleFunc("POST /api/v1/worker/register", s.handleWorkerRegister)
		protected.HandleFunc("POST /api/v1/worker/heartbeat", s.handleWorkerHeartbeat)
		protected.HandleFunc("POST /api/v1/worker/claim", s.handleWorkerClaim)
		protected.HandleFunc("POST /api/v1/worker/complete", s.handleWorkerComplete)
		protected.HandleFunc("POST /api/v1/worker/fail", s.handleWorkerFail)
		protected.HandleFunc("POST /api/v1/worker/release", s.handleWorkerRelease)
		protected.HandleFunc("POST /api/v1/worker/unregister", s.handleWorkerUnregister)
		protected.HandleFunc("GET /api/v1/worker/status", s.handleWorkerStatus)
	}

	protected.HandleFunc("GET /api/v1/activities", s.handleListActivities)

	protected.HandleFunc("GET /api/v1/events", s.handleEvents)

	mux.Handle("/api/v1/", s.requireAuth(protected))
	mux.Handle("/", s.spaHandler())

	// MCP streams responses as SSE; the cache wrapper would buffer and gzip it,
	// so the route is mounted outside withResponseCache while the rest of the
	// server keeps the existing cache behavior.
	root := http.NewServeMux()
	if s.deps.MCP != nil {
		root.Handle("/mcp", s.requireAuth(s.deps.MCP))
	}
	root.Handle("/", s.withCORS(s.withResponseCache(mux)))
	return s.withLogging(root)
}

// instanceOrigin identifies this environment in tombstones and versions. Tests
// that do not set an instance id fall back to the generic name.
func (s *Server) instanceOrigin() string {
	if id := strings.TrimSpace(s.deps.Version.InstanceID); id != "" {
		return id
	}
	return "server"
}

// originHeader names the creator of the objects a request creates. The app sends
// its device id; the dashboard sends nothing and the environment itself is the
// creator.
const originHeader = "X-Origin-Instance"

// requestOrigin resolves who is creating the objects in this request. A
// malformed header is ignored instead of failing the write: origin is
// provenance, never a permission.
func (s *Server) requestOrigin(r *http.Request) store.Origin {
	instance := strings.TrimSpace(r.Header.Get(originHeader))
	if instance != "" && validOrigin(instance) {
		return store.Origin{Instance: instance, Kind: store.OriginKindDevice}
	}
	return store.Origin{Instance: s.instanceOrigin(), Kind: store.OriginKindServer}
}

// validOrigin keeps junk out of the column without constraining real ids
// (`dev_01J...`, hex instance ids).
func validOrigin(value string) bool {
	if len(value) == 0 || len(value) > 64 {
		return false
	}
	for _, ch := range value {
		switch {
		case ch >= 'a' && ch <= 'z':
		case ch >= 'A' && ch <= 'Z':
		case ch >= '0' && ch <= '9':
		case ch == '_' || ch == '-':
		default:
			return false
		}
	}
	return true
}

// observeClock advances the version clock with the stamp the client had read
// before writing (`X-HLC`). The write then gets a version newer than anything
// that client saw, so an edit made after a pull wins even when the device clock
// is behind. An absent or malformed header changes nothing.
func (s *Server) observeClock(r *http.Request) {
	s.deps.Store.ObserveClock(r.Header.Get("X-HLC"))
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{
		"status":  "ok",
		"version": s.deps.Version.Version,
	})
}

func (s *Server) handleVersion(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{
		"version":       s.deps.Version.Version,
		"commit":        s.deps.Version.Commit,
		"built_at":      s.deps.Version.BuiltAt,
		"instance_id":   s.deps.Version.InstanceID,
		"sync_contract": s.deps.Version.SyncContract,
	})
}

// spaHandler serves the embedded dashboard, falling back to index.html so the
// single page application can handle client-side routes.
func (s *Server) spaHandler() http.Handler {
	dist, err := webui.Dist()
	if err != nil {
		return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			writeError(w, http.StatusInternalServerError, "internal", "dashboard assets unavailable")
		})
	}
	fileServer := http.FileServer(http.FS(dist))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Guarda a rota antes do fallback para index.html: depois da reescrita,
		// /lab, /notas e / viram todos "/", e a checagem de isolamento perdia a
		// pagina real (o /lab nunca recebia COOP/COEP em producao).
		requestPath := strings.TrimSuffix(r.URL.Path, "/")
		path := strings.TrimPrefix(r.URL.Path, "/")
		if path == "" {
			path = "index.html"
		}
		if _, err := fs.Stat(dist, path); err != nil {
			// Arquivo estatico ausente (bundle velho pedindo um chunk que o
			// deploy removeu) precisa de 404: cair no index.html devolveria HTML
			// com 200 e, em assets/, seria cacheado como imutavel por um ano.
			// So rota de SPA (sem extensao e fora das pastas de asset) vira
			// index.html.
			if missingAsset(path) {
				w.Header().Set("Cache-Control", "no-store")
				writeError(w, http.StatusNotFound, "not_found", "asset not found")
				return
			}
			r = r.Clone(r.Context())
			r.URL.Path = "/"
			path = "index.html"
		}
		// O processamento local roda WebAssembly em threads, e isso exige
		// SharedArrayBuffer. O isolamento vale para o dashboard inteiro porque o
		// botao "neste PC" tambem inicia o worker fora do /lab. `credentialless`
		// libera o isolamento sem exigir CORP das imagens externas das notas; o
		// /lab mantem `require-corp`, como sempre rodou.
		w.Header().Set("Cross-Origin-Opener-Policy", "same-origin")
		if requestPath == "/lab" {
			w.Header().Set("Cross-Origin-Embedder-Policy", "require-corp")
		} else {
			w.Header().Set("Cross-Origin-Embedder-Policy", "credentialless")
		}
		// O glue do ONNX Runtime e um modulo ESM servido do proprio binario. Sem
		// o tipo certo o navegador recusa o import() dinamico.
		if strings.HasPrefix(path, "ort/") {
			switch {
			case strings.HasSuffix(path, ".mjs"):
				w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			case strings.HasSuffix(path, ".wasm"):
				w.Header().Set("Content-Type", "application/wasm")
			}
		}
		// Vite puts a content hash in every asset name, so they can be cached
		// forever. index.html must always be revalidated, and the service worker
		// must never be pinned. Fonts are not hashed: keep them on a shorter TTL.
		switch {
		case strings.HasPrefix(path, "assets/"):
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		case path == "index.html":
			w.Header().Set("Cache-Control", "no-cache")
		case strings.HasPrefix(path, "fonts/"):
			w.Header().Set("Cache-Control", "public, max-age=604800")
		default:
			w.Header().Set("Cache-Control", "no-cache")
		}
		fileServer.ServeHTTP(w, r)
	})
}

// missingAsset reports whether an unresolved path is a static asset instead of
// an SPA route. Asset requests must 404; the index.html fallback is only for
// client-side routes, which never carry a file extension.
func missingAsset(path string) bool {
	switch {
	case strings.HasPrefix(path, "assets/"),
		strings.HasPrefix(path, "ort/"),
		strings.HasPrefix(path, "fonts/"):
		return true
	}
	ultimo := path
	if i := strings.LastIndex(path, "/"); i >= 0 {
		ultimo = path[i+1:]
	}
	return strings.Contains(ultimo, ".")
}

// withResponseCache adds HTTP validators and gzip to JSON responses, and answers
// If-None-Match with 304. Handlers stay unaware of it: writeJSON publishes the
// ETag and the wrapper decides whether to reuse the cached representation.
func (s *Server) withResponseCache(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cw := &responseCacheWriter{ResponseWriter: w, req: r}
		next.ServeHTTP(cw, r)
		cw.close()
	})
}

type responseCacheWriter struct {
	http.ResponseWriter
	req     *http.Request
	decided bool
	notMod  bool
	gz      *gzip.Writer
}

func (w *responseCacheWriter) WriteHeader(status int) {
	if w.decided {
		return
	}
	w.decided = true
	header := w.Header()
	if status == http.StatusOK && w.req.Method != http.MethodPost && w.req.Header.Get("Range") == "" &&
		etagMatches(w.req.Header.Get("If-None-Match"), header.Get("ETag")) {
		w.notMod = true
		w.ResponseWriter.WriteHeader(http.StatusNotModified)
		return
	}
	if status == http.StatusOK && shouldGzip(w.req, header) {
		header.Set("Content-Encoding", "gzip")
		header.Del("Content-Length")
		appendVary(header, "Accept-Encoding")
		w.gz = gzip.NewWriter(w.ResponseWriter)
	}
	w.ResponseWriter.WriteHeader(status)
}

func (w *responseCacheWriter) Write(p []byte) (int, error) {
	if !w.decided {
		w.WriteHeader(http.StatusOK)
	}
	if w.notMod {
		// The client already has this representation: drop the body.
		return len(p), nil
	}
	if w.gz != nil {
		return w.gz.Write(p)
	}
	return w.ResponseWriter.Write(p)
}

func (w *responseCacheWriter) Flush() {
	if w.gz != nil {
		_ = w.gz.Flush()
	}
	if flusher, ok := w.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}

func (w *responseCacheWriter) close() {
	if w.gz != nil {
		_ = w.gz.Close()
	}
}

func shouldGzip(r *http.Request, header http.Header) bool {
	if r.Method == http.MethodHead || !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") || r.Header.Get("Range") != "" {
		return false
	}
	contentType := header.Get("Content-Type")
	if strings.HasPrefix(contentType, "text/event-stream") {
		return false
	}
	if strings.HasPrefix(contentType, "application/json") {
		return true
	}
	// Static text assets (JS/CSS/SVG/HTML) are the bulk of the first load.
	compressible := strings.HasPrefix(contentType, "text/") ||
		strings.Contains(contentType, "javascript") ||
		strings.Contains(contentType, "svg")
	if !compressible {
		return false
	}
	if raw := header.Get("Content-Length"); raw != "" {
		if size, err := strconv.ParseInt(raw, 10, 64); err == nil && size < 1024 {
			return false
		}
	}
	return true
}

// appendVary adds a value to Vary without discarding existing entries.
func appendVary(header http.Header, value string) {
	for _, existing := range header.Values("Vary") {
		for _, item := range strings.Split(existing, ",") {
			if strings.EqualFold(strings.TrimSpace(item), value) {
				return
			}
		}
	}
	header.Add("Vary", value)
}

// countWriter guarda status e bytes da resposta para o log de requisicao.
// `Flush` e repassado porque o stream de eventos (SSE) depende disso.
type countWriter struct {
	http.ResponseWriter
	status int
	bytes  int64
}

func (w *countWriter) WriteHeader(status int) {
	if w.status != 0 {
		return
	}
	w.status = status
	w.ResponseWriter.WriteHeader(status)
}

func (w *countWriter) Write(body []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	written, err := w.ResponseWriter.Write(body)
	w.bytes += int64(written)
	return written, err
}

func (w *countWriter) Flush() {
	if flusher, ok := w.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}

func (s *Server) withLogging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()
		tracked := &countWriter{ResponseWriter: w}
		next.ServeHTTP(tracked, r)
		// bytes e status no log: sem eles, "abrir uma nota baixou 1,5 MB" nao
		// tinha como ser visto no servidor.
		s.deps.Logger.Info("http",
			"method", r.Method,
			"path", r.URL.Path,
			"status", tracked.status,
			"bytes", tracked.bytes,
			"ms", time.Since(started).Milliseconds(),
		)
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	body, err := json.Marshal(payload)
	if err != nil {
		// Never leave the client with an empty 200: marshal errors are bugs in
		// the handler, so report a generic 500.
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`{"error":{"code":"internal","message":"resposta indisponivel"}}` + "\n"))
		return
	}
	body = append(body, '\n')
	sum := sha256.Sum256(body)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("ETag", `"`+hex.EncodeToString(sum[:8])+`"`)
	appendVary(w.Header(), "Accept-Encoding")
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{
		"error": map[string]string{"code": code, "message": message},
	})
}

// writeInternal registers the detail and answers the generic message: the
// client never sees a database error, a file path or a library message.
func (s *Server) writeInternal(w http.ResponseWriter, r *http.Request, code string, err error) {
	if s.deps.Logger != nil {
		s.deps.Logger.Error("erro interno", "method", r.Method, "path", r.URL.Path, "code", code, "err", err)
	}
	writeError(w, http.StatusInternalServerError, code, "erro interno")
}

func decodeJSON(r *http.Request, out any) error {
	defer r.Body.Close()
	dec := json.NewDecoder(io.LimitReader(r.Body, 1<<20))
	return dec.Decode(out)
}
