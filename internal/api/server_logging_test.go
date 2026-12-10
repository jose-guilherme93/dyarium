package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCountWriterRegistraStatusEBytes(t *testing.T) {
	rec := httptest.NewRecorder()
	tracked := &countWriter{ResponseWriter: rec}

	if _, err := tracked.Write([]byte("abc")); err != nil {
		t.Fatalf("Write: %v", err)
	}
	if tracked.status != http.StatusOK {
		t.Fatalf("status = %d, want 200", tracked.status)
	}
	if tracked.bytes != 3 {
		t.Fatalf("bytes = %d, want 3", tracked.bytes)
	}

	outra := httptest.NewRecorder()
	comStatus := &countWriter{ResponseWriter: outra}
	comStatus.WriteHeader(http.StatusNoContent)
	comStatus.WriteHeader(http.StatusInternalServerError)
	if comStatus.status != http.StatusNoContent {
		t.Fatalf("status = %d, want 204 (primeiro WriteHeader vence)", comStatus.status)
	}
}
