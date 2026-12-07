// Re-export the native module. On web, it will be resolved to ApkInstallerModule.web.ts
// and on native platforms to ApkInstallerModule.ts
export { default } from './src/ApkInstallerModule';
export * from './src/ApkInstaller.types';
