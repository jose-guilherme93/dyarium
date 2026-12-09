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
    if (contents.includes('signingConfigs.release')) return next;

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
    // So o buildType release troca de assinatura. Um regex solto acertava o
    // buildType debug (o texto aparece antes) e assinava o pacote errado.
    const buildTypes = contents.indexOf('buildTypes');
    if (buildTypes > 0) {
      const head = contents.slice(0, buildTypes);
      const tail = contents.slice(buildTypes).replace(
        'signingConfig signingConfigs.debug',
        'signingConfig signingConfigs.release',
      );
      contents = head + tail;
    }
    next.modResults.contents = contents;
    return next;
  });
}

module.exports = function withLocalAndroidBuild(config) {
  config = withBuildProperties(config);
  config = withLocalSigning(config);
  return config;
};
