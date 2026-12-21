package api

import (
	"errors"
	"testing"
)

func TestClaimOnceRunsPersistOnlyOnce(t *testing.T) {
	src := NewTokenSource("temporario", true)
	calls := 0
	persist := func() error {
		calls++
		return nil
	}

	won, err := src.ClaimOnce("escolhido", persist)
	if err != nil || !won {
		t.Fatalf("primeiro claim: won=%v err=%v", won, err)
	}
	if calls != 1 {
		t.Fatalf("persist rodou %d vezes no primeiro claim", calls)
	}
	if src.SetupPending() {
		t.Fatal("setup deveria fechar depois do claim")
	}
	if src.Get() != "escolhido" {
		t.Fatalf("token = %q", src.Get())
	}

	won, err = src.ClaimOnce("outro", persist)
	if err != nil {
		t.Fatalf("segundo claim: %v", err)
	}
	if won {
		t.Fatal("o segundo claim nao pode vencer")
	}
	if calls != 1 {
		t.Fatal("o persist do segundo claim nao pode rodar")
	}
	if src.Get() != "escolhido" {
		t.Fatalf("token mudou no claim perdedor: %q", src.Get())
	}
}

func TestClaimOnceKeepsSetupOpenWhenPersistFails(t *testing.T) {
	src := NewTokenSource("temporario", true)

	won, err := src.ClaimOnce("escolhido", func() error { return errors.New("disco cheio") })
	if err == nil {
		t.Fatal("o erro da gravacao deve ser devolvido")
	}
	if won {
		t.Fatal("claim com gravacao falha nao pode vencer")
	}
	if !src.SetupPending() {
		t.Fatal("setup precisa continuar aberto para o operador tentar de novo")
	}
	if src.Get() != "temporario" {
		t.Fatalf("token mudou apesar da falha: %q", src.Get())
	}
}
