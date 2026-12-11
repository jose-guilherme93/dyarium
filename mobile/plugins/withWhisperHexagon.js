/**
 * Habilita a NPU Hexagon do whisper.rn no Android.
 *
 * A partir da 0.8 o pacote traz a variante `rnwhisper_*_hexagon` e as libs do
 * DSP (`libggml-htp-*.so`, copiadas para os assets pelo Gradle do pacote). Para
 * o loader abrir o FastRPC da Qualcomm em runtime, o manifesto precisa declarar
 * `libcdsprpc.so`; sem esta linha `useGpu` cai para a CPU e o motivo aparece em
 * `reasonNoGPU`.
 *
 * `uses-native-library` e filho de `<application>` (nao do `<manifest>`).
 */

const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withWhisperHexagon(config) {
  return withAndroidManifest(config, (config) => {
    const application = config.modResults.manifest.application?.[0];
    if (!application) return config;
    const entries = application['uses-native-library'] ?? [];
    const already = entries.some((entry) => entry.$?.['android:name'] === 'libcdsprpc.so');
    if (!already) {
      entries.push({
        $: {
          'android:name': 'libcdsprpc.so',
          'android:required': 'false',
        },
      });
    }
    application['uses-native-library'] = entries;
    return config;
  });
};
