import { createRoot } from "react-dom/client";
import App from "./App";
import AdminView from "./views/AdminView";
import PrivacyView from "./views/PrivacyView";
import { ToastProvider } from "./components/Toasts";
import { connectLocal } from "./local/boot";
import { initTelemetry, reportUnknownRoute } from "./lib/telemetry";
import { installPreloadRecovery } from "./lib/preload";
import { trackTextFields } from "./ui/keyboard";
import { installTapFeedback } from "./ui/tap";
import { BRAND, iconHref } from "./lib/brand";
import { isNativeApp } from "./lib/platform";
import "./index.css";
import "./ui/tokens.css";
import "./ui/ui.css";
import "./ui/motion.css";

// O teclado do aparelho: fechar uma folha devolve o cursor ao campo em edicao.
trackTextFields();

// Todo botao responde ao toque com a onda que nasce no dedo.
installTapFeedback();

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("elemento root nao encontrado no documento");
}

const initialPath = window.location.pathname.replace(/\/+$/, "") || "/";
const isAdmin = initialPath === "/admin";
const isPrivacy = initialPath === "/privacidade";

// Um chunk que sumiu depois de um deploy nao deixa a aba presa: recarrega uma
// vez para pegar o bundle novo. Ver `lib/preload.ts`.
installPreloadRecovery({
  target: window,
  store: window.sessionStorage,
  now: Date.now,
  reload: () => window.location.reload(),
});

// O cofre do navegador abre em paralelo com a primeira pintura; toda consulta
// local espera esta mesma promessa. /admin e /privacidade nao precisam do cofre.
if (!isAdmin && !isPrivacy) {
  void connectLocal();
}

// A aba acompanha a marca: no build de desenvolvimento o nome leva o sufixo e
// o icone troca para a cor de desenvolvimento.
document.title = BRAND.name;
const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
if (iconLink) {
  iconLink.href = iconHref(BRAND.dev);
}

// O diagnostico respeita a opcao salva; sem DSN configurada nao inicia.
// A rota inicial e lida antes do app normalizar a URL: rota que o app nao
// atende vira aviso no painel em vez de passar calada.
void initTelemetry().then(() => reportUnknownRoute(initialPath));

createRoot(rootElement).render(
  <ToastProvider>
    {isAdmin ? <AdminView /> : isPrivacy ? <PrivacyView /> : <App />}
  </ToastProvider>,
);

// Register the shell service worker in production so the site opens offline.
// No APK os assets ja estao empacotados localmente; registrar SW ali nao
// acrescenta nada e pode falhar no servidor local do Capacitor.
if (import.meta.env.PROD && "serviceWorker" in navigator && !isNativeApp()) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}
