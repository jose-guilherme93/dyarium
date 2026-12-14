/**
 * Tema do dashboard: a escolha do usuario (Claro, Escuro, Preto) e o tema que
 * de fato esta aplicado. A escolha vive no `localStorage`; sem escolha, o
 * sistema manda. O tema aplicado fica em `data-dy-theme` no elemento raiz, que
 * e o seletor que a paleta gerada em `tokens.css` usa.
 *
 * Quem desenha fora do CSS (editor, canvas do grafo) escuta o evento
 * `dyarium:theme` ou usa `useResolvedTheme` em vez de ler
 * `prefers-color-scheme` direto: a escolha do usuario vence o sistema.
 */
import { useEffect, useState } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";

export type ThemeChoice = "light" | "dark" | "amoled";

/** Consulta do sistema usada quando nao ha escolha salva. */
export const SYSTEM_THEME_QUERY = "(prefers-color-scheme: dark)";

/** Evento disparado a cada troca de tema aplicado. */
export const THEME_EVENT = "dyarium:theme";

const STORAGE_KEY = "dyarium.theme";

/**
 * Barras do sistema no APK. O plugin e o `SystemBars` que o Capacitor 8 ja
 * registra: sem isso os icones seguem o `uiMode` do Android e um app no tema
 * Preto fica com icones escuros na barra de status.
 */
const SystemBars = registerPlugin<{
  setStyle: (options: { style?: "LIGHT" | "DARK" | "DEFAULT"; bar?: "StatusBar" | "NavigationBar" }) => Promise<void>;
}>("SystemBars");

/** Avisa o Android da aparencia das barras; no navegador nao faz nada. */
function syncSystemBars(resolved: ThemeChoice): void {
  if (!Capacitor.isNativePlatform()) return;
  void SystemBars.setStyle({ style: resolved === "light" ? "LIGHT" : "DARK" }).catch(
    () => undefined,
  );
}

/** Escolha salva, ou null quando o tema segue o sistema. */
export function readStoredTheme(): ThemeChoice | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === "light" || saved === "dark" || saved === "amoled" ? saved : null;
  } catch {
    // sem storage: a escolha vale so para esta sessao
    return null;
  }
}

/** Grava a escolha; null remove, deixando o tema seguir o sistema. */
export function storeTheme(choice: ThemeChoice | null): void {
  try {
    if (choice) localStorage.setItem(STORAGE_KEY, choice);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // sem storage: a escolha vale so para esta sessao
  }
}

/** Tema efetivo: a escolha quando existe; senao o que o sistema pede. */
export function resolveTheme(choice: ThemeChoice | null): ThemeChoice {
  if (choice) return choice;
  if (typeof window === "undefined" || !window.matchMedia) return "light";
  return window.matchMedia(SYSTEM_THEME_QUERY).matches ? "dark" : "light";
}

/**
 * Aplica o tema no documento: liga a paleta, avisa o navegador da aparencia
 * (barra de rolagem, campos nativos) e pinta a barra do navegador com a cor da
 * superficie. O aviso e o ultimo passo, para quem escuta ja ler a cor nova.
 */
export function applyTheme(root: HTMLElement, resolved: ThemeChoice): void {
  root.dataset.dyTheme = resolved;
  root.style.colorScheme = resolved === "light" ? "light" : "dark";

  // A meta so muda depois que a paleta trocou: a cor computada e a nova.
  const surface = getComputedStyle(document.documentElement)
    .getPropertyValue("--dy-surface")
    .trim();
  if (surface) {
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    meta.content = surface;
  }

  syncSystemBars(resolved);
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** Tema aplicado no documento; re-renderiza quando ele ou o sistema mudam. */
export function useResolvedTheme(): ThemeChoice {
  const [resolved, setResolved] = useState<ThemeChoice>(readAppliedTheme);

  useEffect(() => {
    const sync = () => setResolved(readAppliedTheme());
    window.addEventListener(THEME_EVENT, sync);
    const media =
      typeof window.matchMedia === "function" ? window.matchMedia(SYSTEM_THEME_QUERY) : null;
    media?.addEventListener?.("change", sync);
    return () => {
      window.removeEventListener(THEME_EVENT, sync);
      media?.removeEventListener?.("change", sync);
    };
  }, []);

  return resolved;
}

/**
 * Le o tema ja aplicado na raiz. Antes do primeiro `applyTheme` o atributo
 * ainda nao existe: cai na escolha salva (ou no sistema).
 */
function readAppliedTheme(): ThemeChoice {
  if (typeof document === "undefined") return "light";
  const applied = document.documentElement.dataset.dyTheme;
  if (applied === "light" || applied === "dark" || applied === "amoled") return applied;
  return resolveTheme(readStoredTheme());
}
