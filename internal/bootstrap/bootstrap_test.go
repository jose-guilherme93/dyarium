package bootstrap

import (
	"encoding/hex"
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

func TestResolveUsesEnvironmentValues(t *testing.T) {
	dir := t.TempDir()

	got, err := Resolve(dir, "chave-do-ambiente", "token-do-ambiente")
	if err != nil {
		t.Fatalf("Resolve: %v", err)
	}
	if got.MasterKey != "chave-do-ambiente" || got.Token != "token-do-ambiente" {
		t.Fatalf("valores do ambiente ignorados: %+v", got)
	}
	if got.SetupRequired {
		t.Fatal("setup nao deveria ser exigido quando o token vem do ambiente")
	}
	if _, err := os.Stat(filepath.Join(dir, MasterKeyFile)); !os.IsNotExist(err) {
		t.Fatal("chave mestra nao deveria ser gravada quando vem do ambiente")
	}
}

func TestResolveGeneratesAndPersistsMasterKey(t *testing.T) {
	dir := t.TempDir()

	first, err := Resolve(dir, "", "token-fixo")
	if err != nil {
		t.Fatalf("Resolve: %v", err)
	}
	if _, err := hex.DecodeString(first.MasterKey); err != nil || len(first.MasterKey) != 64 {
		t.Fatalf("chave mestra nao parece hex de 32 bytes: %q", first.MasterKey)
	}

	second, err := Resolve(dir, "", "token-fixo")
	if err != nil {
		t.Fatalf("Resolve: %v", err)
	}
	if second.MasterKey != first.MasterKey {
		t.Fatal("a chave mestra deveria ser estavel entre execucoes")
	}
}

func TestResolveRequiresSetupWithoutToken(t *testing.T) {
	dir := t.TempDir()

	got, err := Resolve(dir, "", "")
	if err != nil {
		t.Fatalf("Resolve: %v", err)
	}
	if !got.SetupRequired {
		t.Fatal("setup deveria ser exigido sem token")
	}
	if len(got.Token) < MinTokenLength {
		t.Fatalf("token temporario curto demais: %q", got.Token)
	}
	if _, err := os.Stat(filepath.Join(dir, TokenFile)); !os.IsNotExist(err) {
		t.Fatal("o token temporario nao deveria ser persistido")
	}
}

func TestClaimPersistsTokenAndClearsSetup(t *testing.T) {
	dir := t.TempDir()

	if err := Claim(dir, "meu-token-secreto"); err != nil {
		t.Fatalf("Claim: %v", err)
	}
	if info, err := os.Stat(filepath.Join(dir, TokenFile)); err != nil {
		t.Fatalf("token nao foi gravado: %v", err)
	} else if info.Mode().Perm() != 0o600 {
		t.Fatalf("permissoes do token = %o, esperado 600", info.Mode().Perm())
	}

	got, err := Resolve(dir, "", "")
	if err != nil {
		t.Fatalf("Resolve: %v", err)
	}
	if got.SetupRequired {
		t.Fatal("setup nao deveria ser exigido apos o claim")
	}
	if got.Token != "meu-token-secreto" {
		t.Fatalf("token = %q, esperado o definido no claim", got.Token)
	}
}

func TestClaimRejectsShortToken(t *testing.T) {
	if err := Claim(t.TempDir(), "curto"); err == nil {
		t.Fatal("Claim deveria recusar token curto")
	}
}

func inode(info os.FileInfo) uint64 {
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return 0
	}
	return stat.Ino
}

func TestWriteSecretReplacesTheFileInsteadOfRewritingIt(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, TokenFile)

	if err := writeSecret(path, "primeiro"); err != nil {
		t.Fatalf("writeSecret: %v", err)
	}
	antes, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat: %v", err)
	}
	if err := writeSecret(path, "segundo"); err != nil {
		t.Fatalf("writeSecret: %v", err)
	}
	depois, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat: %v", err)
	}

	// O segredo novo entra por rename: o arquivo e outro. Reescrever no lugar
	// faria um crash no meio da escrita deixar master.key/token truncado, e o
	// cofre cifrado ficaria ilegivel no proximo boot.
	if inode(antes) == inode(depois) {
		t.Fatal("writeSecret reescreveu o arquivo no lugar; um crash no meio truncaria o segredo")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	if string(data) != "segundo\n" {
		t.Fatalf("conteudo = %q, esperado o valor novo", data)
	}
	entradas, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("readdir: %v", err)
	}
	if len(entradas) != 1 {
		t.Fatalf("sobraram arquivos temporarios: %v", entradas)
	}
}

func TestWriteSecretKeepsTheOldSecretWhenItCannotWrite(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root ignora permissao de diretorio")
	}
	dir := t.TempDir()
	path := filepath.Join(dir, TokenFile)
	if err := writeSecret(path, "guardado"); err != nil {
		t.Fatalf("writeSecret: %v", err)
	}
	if err := os.Chmod(dir, 0o500); err != nil {
		t.Fatalf("chmod: %v", err)
	}
	t.Cleanup(func() { _ = os.Chmod(dir, 0o700) })

	if err := writeSecret(path, "novo"); err == nil {
		t.Fatal("writeSecret deveria falhar num diretorio sem escrita")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	// Falha de escrita nao pode destruir o segredo que ja estava la.
	if string(data) != "guardado\n" {
		t.Fatalf("segredo antigo perdido na falha: %q", data)
	}
}

func TestEnsureInstanceIDIsStable(t *testing.T) {
	dir := t.TempDir()

	first, err := EnsureInstanceID(dir)
	if err != nil {
		t.Fatalf("EnsureInstanceID: %v", err)
	}
	if _, err := hex.DecodeString(first); err != nil || len(first) != 32 {
		t.Fatalf("instance id nao parece hex de 16 bytes: %q", first)
	}
	if info, err := os.Stat(filepath.Join(dir, InstanceIDFile)); err != nil {
		t.Fatalf("instance id nao foi gravado: %v", err)
	} else if info.Mode().Perm() != 0o600 {
		t.Fatalf("permissoes do instance id = %o, esperado 600", info.Mode().Perm())
	}

	second, err := EnsureInstanceID(dir)
	if err != nil {
		t.Fatalf("EnsureInstanceID: %v", err)
	}
	if second != first {
		t.Fatalf("instance id mudou entre execucoes: %q != %q", second, first)
	}
}
