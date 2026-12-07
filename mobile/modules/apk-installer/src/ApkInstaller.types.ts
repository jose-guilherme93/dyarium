/** Dados do APK e do app instalado, conferidos no lado nativo. */
export interface ApkInspection {
  packageName: string;
  versionCode: number;
  versionName: string;
  currentVersionCode: number;
  samePackage: boolean;
  sameSigner: boolean;
}

export interface ApkInstallerNativeModule {
  inspect(path: string): Promise<ApkInspection | null>;
  /** Abre o instalador; `false` quando falta permitir a instalacao. */
  install(path: string): Promise<boolean>;
  canInstall(): Promise<boolean>;
  currentVersionCode(): Promise<number>;
  openInstallSettings(): Promise<void>;
}
