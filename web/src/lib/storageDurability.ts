/**
 * Onde este navegador guarda o cofre e se ele pode apagar sozinho.
 *
 * `navigator.storage.persist()` pede ao navegador para nao despejar os dados
 * sob pressao. Em navegador normal ele pode negar (armazenamento "best effort",
 * que continua valendo entre reloads). Em webview de Instagram/WhatsApp/
 * Telegram o armazenamento costuma ser da aba: ao recarregar, some. Nao ha API
 * que prove isso; o User-Agent e o sinal disponivel, e a tela avisa em vez de
 * prometer "salvo".
 */

import { isNativeApp } from "./platform";

const EMBUTIDO =
  /FBAN|FBAV|Instagram|Line\/|Twitter|LinkedInApp|Snapchat|Pinterest|MicroMessenger|Telegram/i;

/** O navegador e o de dentro de outro aplicativo? */
export function isEmbeddedBrowser(ua?: string): boolean {
  if (typeof navigator === "undefined" && !ua) return false;
  const texto = ua ?? navigator.userAgent;
  if (EMBUTIDO.test(texto)) return true;
  // Android WebView se identifica com "; wv)" no User-Agent.
  return /Android/i.test(texto) && /;\s*wv\)/i.test(texto);
}

let persistente: boolean | null = null;

/** Pede armazenamento persistente uma vez; devolve o que o navegador respondeu. */
export async function ensurePersistentStorage(): Promise<boolean> {
  if (persistente !== null) return persistente;
  try {
    const storage = navigator.storage;
    if (!storage?.persisted || !storage.persist) {
      persistente = false;
      return false;
    }
    persistente = (await storage.persisted()) || (await storage.persist());
  } catch {
    persistente = false;
  }
  return persistente;
}

/** O navegador ja prometeu nao apagar os dados? */
export function storageIsPersistent(): boolean {
  return persistente === true;
}

/**
 * A nota pode sumir no reload? Em webview de outro app sem sessao do Drive,
 * sim: o dado vive so na aba. No APK (Capacitor) o armazenamento e o do app,
 * nao o da aba, entao nao ha risco pelo simples reload. Fora dele, o banco
 * local sobrevive mesmo sem persistencia.
 */
export function notesMayBeLost(driveConnected: boolean, native: boolean = isNativeApp()): boolean {
  if (driveConnected) return false;
  if (native) return false;
  return isEmbeddedBrowser();
}

/**
 * Tenta abrir o site no navegador de verdade. Android usa Intent; iOS usa o
 * esquema da Safari; o resto abre uma aba, que o webview pode ou nao entregar.
 */
export function openInBrowser(): void {
  if (typeof window === "undefined") return;
  const url = window.location.href;
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (/Android/i.test(ua)) {
    const semEsquema = url.replace(/^https?:\/\//, "");
    window.location.href = `intent://${semEsquema}#Intent;scheme=https;package=com.android.chrome;end`;
    return;
  }
  if (/iPhone|iPad|iPod/i.test(ua)) {
    window.location.href = url.replace(/^https:/, "x-safari-https:");
    return;
  }
  window.open(url, "_blank", "noopener");
}
