/**
 * Abre o cofre do navegador uma vez por pagina.
 *
 * A abertura e registrada de forma sincrona em `openWebDatabase`, entao a
 * primeira consulta da interface espera a mesma promessa em vez de correr na
 * frente do banco.
 */

import type { Database } from "../../../mobile/src/core/port";

import { openWebDatabase } from "../storage/db";
import { ensurePersistentStorage } from "../lib/storageDurability";

import { purgeExpiredNotebooks } from "./notebooks";

let opening: Promise<Database> | null = null;

export function connectLocal(): Promise<Database> {
  opening ??= openWebDatabase().then((db) => {
    // Pede armazenamento persistente logo no primeiro uso. Negado nao impede o
    // cofre; so deixa de prometer que o navegador nunca vai despejar os dados.
    void ensurePersistentStorage();
    // A lixeira de cadernos vence sozinha. Roda depois de abrir o banco e nao
    // bloqueia a primeira pintura; falha aqui nao impede usar o cofre.
    void purgeExpiredNotebooks().catch((err: unknown) => {
      console.warn("lixeira de cadernos", err);
    });
    return db;
  });
  return opening;
}
