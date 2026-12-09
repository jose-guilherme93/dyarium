/**
 * Build Android local e incremental.
 *
 * Duas coisas entram no projeto gerado pelo prebuild:
 *
 * - Gradle com 1 worker, sem daemon/paralelo e cache ligado. O build roda na
 *   VPS pequena, sob cgroup; o teto de RAM vale mais que a velocidade do
 *   Gradle.
 * - Assinatura de release com a keystore do EAS quando as variaveis
 *   DYARIUM_ANDROID_KEYSTORE* existem. Sem elas o plugin nao mexe no signing:
 *   o build de nuvem do EAS continua usando a keystore remota.
 *
 * O `android/` gerado nao e commitado; manter o diretorio entre builds e o que
 * deixa o Gradle incremental reusar `.cxx` e os objetos nativos.
 */

const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

function setProperty(properties, key, value) {
  const existing = properties.find((item) => item.type === 'property' && item.key === key);
  if (existing) {
    existing.value = value;
    return;
  }
  properties.push({ type: 'property', key, value });
}

function withBuildProperties(config) {
  return withGradleProperties(config, (next) => {
    const properties = next.modResults;
    setProperty(properties, 'org.gradle.jvmargs', '-Xmx2048m -XX:MaxMetaspaceSize=512m');
    setProperty(properties, 'org.gradle.workers.max', '1');
    setProperty(properties, 'org.gradle.parallel', 'false');
    setProperty(properties, 'org.gradle.daemon', 'false');
    setProperty(properties, 'org.gradle.caching', 'true');
    setProperty(properties, 'kotlin.daemon.jvmargs', '-Xmx512m');
    return next;
  });
}

function withLocalSigning(config) {
  return withAppBuildGradle(config, (next) => {
    if (!process.env.DYARIUM_ANDROID_KEYSTORE) return next;
    let contents = next.modResults.contents;
    // A marca da keystore e o que diz se o bloco ja foi inserido. O guard
    // antigo (`signingConfigs.release`) tambem casava com a referencia dentro
    // do buildType debug e pulava a correcao num prebuild repetido.
    if (!contents.includes('DYARIUM_ANDROID_KEYSTORE')) {
      const release = [
        '        release {',
        '            storeFile file(System.getenv("DYARIUM_ANDROID_KEYSTORE"))',
        '            storePassword System.getenv("DYARIUM_ANDROID_KEYSTORE_PASSWORD")',
        '            keyAlias System.getenv("DYARIUM_ANDROID_KEY_ALIAS")',
        '            keyPassword System.getenv("DYARIUM_ANDROID_KEY_PASSWORD")',
        '        }',
        '',
      ].join('\n');
      contents = contents.replace(/(signingConfigs\s*\{)/, `$1\n${release}`);
    }

    // Cada buildType usa a sua keystore, sempre. O prebuild novo ja nasce com
    // debug no debug e debug no release; um prebuild anterior podia ter
    // invertido os dois. Aqui os dois sao reafirmados, entao o resultado nao
    // depende da ordem das execucoes.
    const buildTypes = contents.indexOf('buildTypes');
    const setSigning = (type, signing) => {
      if (buildTypes < 0) return;
      const at = contents.indexOf(`${type} {`, buildTypes);
      if (at < 0) return;
      const head = contents.slice(0, at);
      const tail = contents
        .slice(at)
        .replace(/signingConfig\s+signingConfigs\.\w+/, `signingConfig signingConfigs.${signing}`);
      contents = head + tail;
    };
    setSigning('debug', 'debug');
    setSigning('release', 'release');
    next.modResults.contents = contents;
    return next;
  });
}

module.exports = function withLocalAndroidBuild(config) {
  config = withBuildProperties(config);
  config = withLocalSigning(config);
  return config;
};
