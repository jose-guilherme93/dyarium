package api

import (
	"context"
	"net/http"
	"strings"
	"testing"
)

func TestMapModeSetting(t *testing.T) {
	srv := newTestServer(t)
	rec, body := doJSON(t, srv, http.MethodGet, "/api/v1/settings", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("settings = %d", rec.Code)
	}
	if body["map_mode"] != "plane" {
		t.Fatalf("map_mode padrao = %v", body["map_mode"])
	}

	rec, _ = doJSON(t, srv, http.MethodPut, "/api/v1/settings",
		strings.NewReader(`{"map_mode":"sphere"}`))
	if rec.Code != http.StatusOK {
		t.Fatalf("put sphere = %d %s", rec.Code, rec.Body.String())
	}
	_, body = doJSON(t, srv, http.MethodGet, "/api/v1/settings", nil)
	if body["map_mode"] != "sphere" {
		t.Fatalf("map_mode salvo = %v", body["map_mode"])
	}

	rec, _ = doJSON(t, srv, http.MethodPut, "/api/v1/settings",
		strings.NewReader(`{"map_mode":"plane"}`))
	if rec.Code != http.StatusOK {
		t.Fatalf("put plane = %d", rec.Code)
	}
	_, body = doJSON(t, srv, http.MethodGet, "/api/v1/settings", nil)
	if body["map_mode"] != "plane" {
		t.Fatalf("map_mode de volta = %v", body["map_mode"])
	}
}

func TestMapModeRejectsGarbage(t *testing.T) {
	srv := newTestServer(t)
	bodies := []string{
		`{"map_mode":"quadrado"}`,
		`{"map_mode":""}`,
		`{"map_mode":"SPHERE"}`,
		`{"map_mode":true}`,
		`{"map_mode":3}`,
		`{"map_mode":null}`,
		`{"map_mode":{"mode":"sphere"}}`,
		`{"map_mode":"sphere\n<svg onload=alert(1)>"}`,
		`{"map_mode":"` + strings.Repeat("a", 5000) + `"}`,
	}
	for _, b := range bodies {
		rec, _ := doJSON(t, srv, http.MethodPut, "/api/v1/settings", strings.NewReader(b))
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("aceitou %s = %d", b, rec.Code)
		}
	}
	// Nada do que foi recusado entrou no estado.
	_, body := doJSON(t, srv, http.MethodGet, "/api/v1/settings", nil)
	if body["map_mode"] != "plane" {
		t.Fatalf("map_mode depois dos golpes = %v", body["map_mode"])
	}
}

func TestMapModeSurvivesHandEditedDatabase(t *testing.T) {
	srv := newTestServer(t)
	if err := srv.deps.Store.SetSetting(context.Background(), "map_mode", "portal dimensional"); err != nil {
		t.Fatalf("set = %v", err)
	}
	_, body := doJSON(t, srv, http.MethodGet, "/api/v1/settings", nil)
	if body["map_mode"] != "plane" {
		t.Fatalf("valor fora da lista vazou para o cliente = %v", body["map_mode"])
	}
}
