/**
 * Rota atual do app, no formato de padrao (`note/[id]`).
 *
 * Vive num modulo folha para o diagnostico (que grava) e o instrumento de span
 * (que le) nao dependerem um do outro: `db` -> `trace` -> `diagnostics` -> `db`
 * seria um ciclo.
 */

let rota = '';

export function setCurrentRoute(value: string): void {
  rota = value;
}

export function currentRoute(): string {
  return rota;
}
