/**
 * Configuracao do Expo.
 *
 * O `app.json` continua sendo a fonte unica da versao e das opcoes do app. Este
 * arquivo so muda tres coisas:
 *
 * - a identidade de desenvolvimento (nome, pacote, esquema e icones proprios),
 *   para o app de dev conviver com o publicado no mesmo celular;
 * - os esquemas de retorno do login Google, que saem do client id;
 * - a ABI do build de emulador (x86_64), sem afetar o APK normal (arm64).
 *
 * Sem nenhuma dessas variaveis, a configuracao devolvida e a do `app.json`.
 */
/**
 * O login do Google devolve o codigo para um esquema do proprio client:
 * `com.googleusercontent.apps.<numero>://oauthredirect`. Sem esse esquema o
 * Android nao abre o app de volta depois do consentimento. O valor do client
 * id nao e segredo; ele so precisa entrar no build como variavel publica.
 */
function googleSchemes() {
  const ids = [
    process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
  ];
  const schemes = [];
  for (const raw of ids) {
    const id = (raw ?? '').trim();
    if (!id) continue;
    const prefix = id.endsWith('.apps.googleusercontent.com')
      ? id.slice(0, -'.apps.googleusercontent.com'.length)
      : id;
    if (prefix) schemes.push(`com.googleusercontent.apps.${prefix}`);
  }
  return schemes;
}

/**
 * Perfis que instalam o app com a identidade de desenvolvimento.
 *
 * O DYARIUM_DEV=1 e a mesma chave usada pelo `npx expo start` e pelo `eas
 * update`, para o bundle de dev continuar apontando para o pacote e o esquema
 * de dev.
 */
const DEV_PROFILES = ['development', 'emulator', 'emulator-ota', 'device'];
const DEV_NAME = 'dyarium dev';
const DEV_PACKAGE = 'com.dyarium.app.dev';
const DEV_COLOR = '#b3642e';

function withDevIdentity(expo) {
  expo.name = DEV_NAME;
  expo.icon = './assets/images/dev/icon.png';
  // O dev nao registra o esquema do app publicado: dois pacotes com o mesmo
  // `dyarium://` fariam o Android escolher um dos dois para o link.
  const schemes = (Array.isArray(expo.scheme) ? expo.scheme : [expo.scheme ?? 'dyarium']).filter(
    (scheme) => scheme !== 'dyarium',
  );
  expo.scheme = [...new Set([...schemes, 'dyarium-dev'])];
  expo.ios = { ...expo.ios, bundleIdentifier: DEV_PACKAGE };
  expo.android = {
    ...expo.android,
    package: DEV_PACKAGE,
    adaptiveIcon: {
      backgroundColor: DEV_COLOR,
      backgroundImage: './assets/images/dev/android-icon-background.png',
      foregroundImage: './assets/images/dev/android-icon-foreground.png',
      monochromeImage: './assets/images/dev/android-icon-monochrome.png',
    },
  };
  expo.web = { ...expo.web, favicon: './assets/images/dev/favicon.png' };
  const splashIndex = expo.plugins.findIndex(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen',
  );
  const splash = expo.plugins[splashIndex];
  if (Array.isArray(splash) && splash[1]) {
    expo.plugins[splashIndex] = [
      splash[0],
      { ...splash[1], image: './assets/images/dev/splash-icon.png' },
    ];
  }
  expo.extra = { ...(expo.extra ?? {}), devBuild: true };
  return expo;
}

module.exports = ({ config }) => {
  // O Expo entrega aqui o conteudo do app.json e marca a base com um symbol;
  // clonar por JSON apagava essa marca e o doctor achava que o app.json era
  // ignorado. O spread preserva o symbol e as chaves do arquivo.
  const expo = { ...config };
  // As entradas de plugin sao clonadas antes de qualquer ajuste para nao
  // alterar o objeto de configuracao compartilhado entre chamadas.
  expo.plugins = (config.plugins ?? []).map((plugin) =>
    Array.isArray(plugin) ? [...plugin] : plugin,
  );
  const existing = Array.isArray(expo.scheme) ? expo.scheme : [expo.scheme ?? 'dyarium'];
  expo.scheme = [...new Set([...existing, ...googleSchemes()])];
  // O client id viaja no binario nativo (extra), entao um Metro sem .env.local
  // ainda encontra o valor. O esquema de retorno ja foi montado acima.
  expo.extra = {
    ...(expo.extra ?? {}),
    googleAndroidClientId: (process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '').trim(),
    googleIosClientId: (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '').trim(),
    googleWebClientId: (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '').trim(),
    sentryDsn: (process.env.EXPO_PUBLIC_SENTRY_DSN ?? '').trim(),
  };
  // O build local precisa de um versionCode explicito: o EAS remoto so
  // incrementa no build de nuvem, e o updater nativo compara esse numero.
  const versionCode = Number(process.env.DYARIUM_ANDROID_VERSION_CODE ?? '');
  if (Number.isInteger(versionCode) && versionCode > 0) {
    expo.android = { ...(expo.android ?? {}), versionCode };
  }
  if (!expo.plugins.includes('./plugins/withLocalAndroidBuild')) {
    expo.plugins.push('./plugins/withLocalAndroidBuild');
  }
  // O build de desenvolvimento se identifica na gaveta do aparelho: nome,
  // pacote e icone proprios, para conviver com o app publicado no mesmo celular
  // sem um sobrescrever o outro. So os perfis de dev recebem.
  const perfil = process.env.EAS_BUILD_PROFILE ?? '';
  const isDev = DEV_PROFILES.includes(perfil) || process.env.DYARIUM_DEV === '1';

  // O launcher do dev client so entra no projeto nativo quando o plugin esta
  // listado. Vale para os perfis de development client, nunca para o APK de
  // release (device/producao), que nao deve carregar o menu de desenvolvimento.
  const DEV_CLIENT_PROFILES = ['development', 'emulator'];
  const hasDevClientPlugin = (expo.plugins ?? []).some(
    (plugin) => plugin === 'expo-dev-client' || (Array.isArray(plugin) && plugin[0] === 'expo-dev-client'),
  );
  if (DEV_CLIENT_PROFILES.includes(perfil) && !hasDevClientPlugin) {
    expo.plugins = [...(expo.plugins ?? []), 'expo-dev-client'];
  }
  // O canal do EAS Update precisa ir gravado no binario como header de
  // requisicao. O EAS Build injeta isso no build de nuvem, mas o build local
  // (scripts/android-build.sh) nao: sem o header o checkForUpdate responde
  // "expo-channel-name required" e nenhuma OTA chega. O perfil manda; o script
  // local exporta EAS_BUILD_PROFILE/DYARIUM_UPDATE_CHANNEL antes do prebuild.
  const CHANNEL_BY_PROFILE = {
    production: 'production',
    preview: 'preview',
    development: 'development',
    device: 'device',
    emulator: 'emulator',
    'emulator-ota': 'emulator-ota',
  };
  const updateChannel =
    (process.env.DYARIUM_UPDATE_CHANNEL ?? '').trim() ||
    CHANNEL_BY_PROFILE[perfil] ||
    (isDev ? 'device' : 'production');
  expo.updates = {
    ...(expo.updates ?? {}),
    requestHeaders: {
      ...(expo.updates?.requestHeaders ?? {}),
      'expo-channel-name': updateChannel,
    },
  };
  if (isDev) {
    withDevIdentity(expo);
  }

  if (process.env.DYARIUM_EMULATOR !== '1') return expo;

  const buildIndex = expo.plugins.findIndex(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties',
  );
  const buildProperties = expo.plugins[buildIndex];
  if (Array.isArray(buildProperties) && buildProperties[1]) {
    expo.plugins[buildIndex] = [
      buildProperties[0],
      {
        ...buildProperties[1],
        android: { ...buildProperties[1].android, buildArchs: ['x86_64'] },
      },
    ];
  }
  return expo;
};
