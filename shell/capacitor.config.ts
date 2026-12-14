import type { CapacitorConfig } from '@capacitor/cli';

// O endereco do servidor NAO fica no repositorio (regra dura: sem dominio/IP
// real). Ele entra por variavel de ambiente no build: DYARIUM_URL.
//
//   DYARIUM_URL=https://<host>.ts.net:8445 pnpm cap sync android
//
// Sem a variavel, o app carrega o placeholder local em www/ (nunca deve ir
// para producao nesse estado).
const url = process.env.DYARIUM_URL;

const config: CapacitorConfig = {
  appId: 'com.dyarium.shell',
  appName: 'dyarium',
  webDir: 'www',
  // Fundo do WebView antes da primeira pintura (claro). No escuro a janela
  // nativa vem de res/values-night (tema AppTheme), nao deste valor unico.
  backgroundColor: '#eceee9',
  ...(url
    ? {
        server: {
          url,
          cleartext: url.startsWith('http://'),
          androidScheme: 'https',
        },
      }
    : {}),
  android: {
    allowMixedContent: false,
  },
};

export default config;
