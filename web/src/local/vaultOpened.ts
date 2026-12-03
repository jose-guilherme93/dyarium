/**
 * O cofre foi restaurado nesta pagina?
 *
 * O layout so pode apagar arquivo remoto depois de a pagina ter aberto o cofre.
 * Um banco local vazio (cache despejado, navegador novo) nao pode ser lido como
 * "o usuario apagou tudo" e limpar a pasta do Drive. Modulo proprio para o
 * `folderSync` e o `vaultCloud` verem o mesmo sinal sem ciclo de import.
 */

let aberto = false;

export function markVaultOpened(): void {
  aberto = true;
}

export function vaultIsOpen(): boolean {
  return aberto;
}

/** Usado ao sair/trocar de conta: a proxima pagina precisa restaurar de novo. */
export function resetVaultOpened(): void {
  aberto = false;
}
