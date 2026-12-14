/**
 * Plataforma nativa (APK Capacitor).
 *
 * No app o cofre e sempre local-first: nao existe backend Go nem token de
 * servidor. O Drive Google e o Worker do site continuam sendo usados quando ha
 * internet, mas a abertura e todas as leituras/escritas funcionam offline.
 */
import { Capacitor } from "@capacitor/core";

export function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}
