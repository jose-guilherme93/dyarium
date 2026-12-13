package api

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/joseti/dyarium/internal/store"
)

// Um upload marcado como transcricao local nao deve entrar na fila de
// transcricao do servidor (o cliente transcreve no aparelho).
func TestLocalTranscribeSkipsQueue(t *testing.T) {
	srv := newTestServer(t)

	data := []byte("audio-bytes")
	rec, up := doJSON(t, srv, http.MethodPost, "/api/v1/uploads",
		strings.NewReader(fmt.Sprintf(
			`{"filename":"a.wav","content_type":"audio/wav","size_bytes":%d,"local_transcribe":true}`,
			len(data),
		)))
	if rec.Code != http.StatusCreated {
		t.Fatalf("create upload: %d %v", rec.Code, up)
	}
	uploadID, _ := up["id"].(string)

	putReq := authedRequest(http.MethodPut, "/api/v1/uploads/"+uploadID, bytes.NewReader(data))
	putReq.Header.Set("X-Upload-Offset", "0")
	putRec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(putRec, putReq)
	if putRec.Code != http.StatusOK {
		t.Fatalf("put: %d %s", putRec.Code, putRec.Body.String())
	}

	compRec, comp := doJSON(t, srv, http.MethodPost, "/api/v1/uploads/"+uploadID+"/complete", nil)
	if compRec.Code != http.StatusCreated {
		t.Fatalf("complete: %d %v", compRec.Code, comp)
	}
	if comp["status"] == store.EntryQueued {
		t.Fatalf("nao deveria enfileirar transcricao: %v", comp)
	}
}

// Cliente sem attachment_id e com um unico audio: a transcricao e ligada a ele
// em vez de ficar solta (o dashboard mostrava audio sem transcricao).
func TestPutTranscriptWithoutAttachmentLinksSingleAudio(t *testing.T) {
	srv := newTestServer(t)
	ctx := context.Background()
	seedPlainEntry(t, srv, "e1")
	now := time.Now().UTC()
	if err := srv.deps.Store.CreateAttachment(ctx, store.Attachment{
		ID: "a1", EntryID: "e1", Kind: store.AttachmentOriginal, StorageKey: "objects/a1",
		ContentType: "audio/wav", SizeBytes: 10, Cipher: "aes-256-gcm", DurationSeconds: 12, CreatedAt: now,
	}); err != nil {
		t.Fatalf("attachment: %v", err)
	}

	body := `{"language":"pt","text":"texto local","segments":[{"start_ms":0,"end_ms":1000,"text":"texto local"}]}`
	rec, _ := doJSON(t, srv, http.MethodPut, "/api/v1/entries/e1/transcript", strings.NewReader(body))
	if rec.Code != http.StatusOK {
		t.Fatalf("put transcript: %d %s", rec.Code, rec.Body.String())
	}

	transcript, segments, err := srv.deps.Store.GetTranscriptByAttachment(ctx, "a1")
	if err != nil {
		t.Fatalf("transcript do audio: %v", err)
	}
	if transcript.Text != "texto local" || len(segments) != 1 {
		t.Fatalf("transcript = %+v segments=%+v", transcript, segments)
	}
}

// Editar uma linha da transcricao pelo dashboard: o texto do usuario vence,
// o trecho fica marcado como editado e as outras linhas nao mudam.
func TestEditTranscriptSegment(t *testing.T) {
	srv := newTestServer(t)
	ctx := context.Background()
	seedPlainEntry(t, srv, "e1")
	now := time.Now().UTC()
	if err := srv.deps.Store.CreateAttachment(ctx, store.Attachment{
		ID: "a1", EntryID: "e1", Kind: store.AttachmentOriginal, StorageKey: "objects/a1",
		ContentType: "audio/wav", SizeBytes: 10, Cipher: "aes-256-gcm", DurationSeconds: 12, CreatedAt: now,
	}); err != nil {
		t.Fatalf("attachment: %v", err)
	}

	body := `{"attachment_id":"a1","language":"pt","text":"primeira\nsegunda","segments":[{"start_ms":0,"end_ms":1000,"text":"primeira"},{"start_ms":1000,"end_ms":2000,"text":"segunda"}]}`
	rec, _ := doJSON(t, srv, http.MethodPut, "/api/v1/entries/e1/transcript", strings.NewReader(body))
	if rec.Code != http.StatusOK {
		t.Fatalf("put transcript: %d %s", rec.Code, rec.Body.String())
	}

	edit := `{"attachment_id":"a1","text":"segunda corrigida"}`
	rec, _ = doJSON(t, srv, http.MethodPatch, "/api/v1/entries/e1/transcript/segments/1", strings.NewReader(edit))
	if rec.Code != http.StatusOK {
		t.Fatalf("edit segment: %d %s", rec.Code, rec.Body.String())
	}

	transcript, segments, err := srv.deps.Store.GetTranscriptByAttachment(ctx, "a1")
	if err != nil {
		t.Fatalf("get transcript: %v", err)
	}
	if len(segments) != 2 {
		t.Fatalf("segments = %+v", segments)
	}
	if segments[0].Text != "primeira" || segments[0].UserEdited {
		t.Fatalf("trecho 0 mudou: %+v", segments[0])
	}
	if segments[1].Text != "segunda corrigida" || !segments[1].UserEdited {
		t.Fatalf("trecho 1 nao foi editado: %+v", segments[1])
	}
	if transcript.Text != "primeira\nsegunda corrigida" {
		t.Fatalf("texto cru = %q", transcript.Text)
	}

	rec, _ = doJSON(t, srv, http.MethodPatch, "/api/v1/entries/e1/transcript/segments/9", strings.NewReader(edit))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("indice inexistente: %d %s", rec.Code, rec.Body.String())
	}
}

// O app empurra a transcricao feita no aparelho; o servidor guarda com origem
// local (model "local").
func TestPutTranscriptStoresLocal(t *testing.T) {
	srv := newTestServer(t)
	ctx := context.Background()
	seedPlainEntry(t, srv, "e1")
	now := time.Now().UTC()
	if err := srv.deps.Store.CreateAttachment(ctx, store.Attachment{
		ID: "a1", EntryID: "e1", Kind: store.AttachmentOriginal, StorageKey: "objects/a1",
		ContentType: "audio/wav", SizeBytes: 10, Cipher: "aes-256-gcm", DurationSeconds: 12, CreatedAt: now,
	}); err != nil {
		t.Fatalf("attachment: %v", err)
	}

	body := `{"attachment_id":"a1","language":"pt","text":"ola mundo","segments":[{"start_ms":0,"end_ms":1000,"text":"ola mundo"}]}`
	rec, _ := doJSON(t, srv, http.MethodPut, "/api/v1/entries/e1/transcript", strings.NewReader(body))
	if rec.Code != http.StatusOK {
		t.Fatalf("put transcript: %d %s", rec.Code, rec.Body.String())
	}

	transcript, segments, err := srv.deps.Store.GetTranscript(ctx, "e1")
	if err != nil {
		t.Fatalf("get transcript: %v", err)
	}
	if transcript.Model != "local" || transcript.Text != "ola mundo" {
		t.Fatalf("transcript = %+v", transcript)
	}
	if len(segments) != 1 || segments[0].StartMS != 0 || segments[0].EndMS != 1000 {
		t.Fatalf("segments = %+v", segments)
	}
}

// Suite de ataque do PUT de transcricao: o payload vem do cliente, entao cada
// limite e conferido antes de gravar.
func TestPutTranscriptRejectsHostilePayload(t *testing.T) {
	cases := []struct {
		name string
		body string
	}{
		{"texto gigante", `{"text":"` + strings.Repeat("a", 1<<20) + `"}`},
		{"idioma gigante", `{"language":"` + strings.Repeat("p", 33) + `","text":"ok"}`},
		{"trecho negativo", `{"text":"ok","segments":[{"start_ms":-1,"end_ms":10,"text":"x"}]}`},
		{"trecho invertido", `{"text":"ok","segments":[{"start_ms":20,"end_ms":10,"text":"x"}]}`},
		{"trecho absurdo", `{"text":"ok","segments":[{"start_ms":0,"end_ms":999999999,"text":"x"}]}`},
		{"trecho com texto gigante", `{"text":"ok","segments":[{"start_ms":0,"end_ms":1,"text":"` + strings.Repeat("a", 4001) + `"}]}`},
		{"trechos demais", `{"text":"ok","segments":[` + manySegments(10001) + `]}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			srv := newTestServer(t)
			seedPlainEntry(t, srv, "e1")
			rec, _ := doJSON(t, srv, http.MethodPut, "/api/v1/entries/e1/transcript", strings.NewReader(tc.body))
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("payload hostil aceito: %d %s", rec.Code, rec.Body.String())
			}
		})
	}
}

// O anexo de outra nota nao pode carregar a transcricao desta.
func TestPutTranscriptRejectsForeignAttachment(t *testing.T) {
	srv := newTestServer(t)
	ctx := context.Background()
	seedPlainEntry(t, srv, "e1")
	seedPlainEntry(t, srv, "e2")
	now := time.Now().UTC()
	if err := srv.deps.Store.CreateAttachment(ctx, store.Attachment{
		ID: "a2", EntryID: "e2", Kind: store.AttachmentOriginal, StorageKey: "objects/a2",
		ContentType: "audio/wav", SizeBytes: 10, Cipher: "aes-256-gcm", DurationSeconds: 12, CreatedAt: now,
	}); err != nil {
		t.Fatalf("attachment: %v", err)
	}

	body := `{"attachment_id":"a2","text":"texto","segments":[{"start_ms":0,"end_ms":1000,"text":"texto"}]}`
	rec, _ := doJSON(t, srv, http.MethodPut, "/api/v1/entries/e1/transcript", strings.NewReader(body))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("anexo de outra nota aceito: %d %s", rec.Code, rec.Body.String())
	}
}

func manySegments(n int) string {
	parts := make([]string, n)
	for i := range parts {
		parts[i] = `{"start_ms":0,"end_ms":1,"text":"x"}`
	}
	return strings.Join(parts, ",")
}
