import type { CapacitorConfig } from '@capacitor/cli';

// O bundle web e empacotado nos assets do APK (web/dist) e abre offline.
// DYARIUM_URL entra no build so para a origem publicada/App Link (login do
// Google e retorno), nunca como `server.url` remoto: sem internet o WebView
// precisa carregar o app local, nao uma pagina de erro do navegador.
const url = (process.env.DYARIUM_URL ?? '').trim();
let hostname: string | undefined;
if (url) {
  try {
    const parsed = new URL(url);
    // Sem porta explicita: usa o mesmo host como origem local para preservar
    // OPFS/localStorage/OAuth da instalacao anterior. Com porta, o WebView
    // fica no padrao (localhost) e o web usa VITE_APP_ORIGIN para o OAuth.
    if (!parsed.port) hostname = parsed.hostname;
  } catch {
    // DYARIUM_URL invalida: o build.sh ja recusa antes de chegar aqui.
  }
}

const config: CapacitorConfig = {
  appId: 'com.dyarium.shell',
  appName: 'dyarium',
  webDir: '../web/dist',
  // Transparente: quem pinta antes da primeira pintura do web e a janela
  // nativa, que segue o tema do sistema (values e values-night). Uma cor fixa
  // aqui piscava claro em quem usa o app no escuro.
  backgroundColor: '#00000000',
  server: {
    androidScheme: 'https',
    ...(hostname ? { hostname } : {}),
  },
  android: {
    allowMixedContent: false,
  },
  plugins: {
    // O web tem viewport-fit=cover: avisar evita o shift de layout enquanto a
    // pagina nao commita (SystemBars do Capacitor 8).
    SystemBars: {
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
