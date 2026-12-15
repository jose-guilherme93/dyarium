/**
 * Feedback tatico do app (vibracao curta). No navegador e no-op: o plugin do
 * Capacitor so age no APK.
 */
import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";

function nativo(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Toque comum: abrir menu de toque longo, iniciar/parar gravacao. */
export function hapticTap(): void {
  if (!nativo()) return;
  void Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined);
}

/** Confirmacao: algo deu certo. */
export function hapticSuccess(): void {
  if (!nativo()) return;
  void Haptics.notification({ type: NotificationType.Success }).catch(() => undefined);
}

/** Aviso: erro ou acao destrutiva confirmada. */
export function hapticWarning(): void {
  if (!nativo()) return;
  void Haptics.notification({ type: NotificationType.Warning }).catch(() => undefined);
}
