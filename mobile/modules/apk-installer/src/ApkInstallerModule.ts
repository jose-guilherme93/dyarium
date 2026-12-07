import { requireOptionalNativeModule } from 'expo';

import type { ApkInstallerNativeModule } from './ApkInstaller.types';

/**
 * `optional` de proposito: o mesmo bundle de JS pode rodar num build antigo
 * (sem o modulo) ou no Jest. Sem o modulo, a atualizacao nativa fica desligada
 * em vez de derrubar o app.
 */
const ApkInstaller = requireOptionalNativeModule<ApkInstallerNativeModule>('ApkInstaller');

export default ApkInstaller;
