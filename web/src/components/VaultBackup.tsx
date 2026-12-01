import { useEffect, useRef, useState } from "react";

import "../views/settings.css";
import {
  ensureVaultCode,
  setVaultCode as adoptVaultCode,
  vaultKeyFromCode,
} from "../local/vault";
import {
  applySnapshot,
  buildNotesSnapshot,
  buildSnapshot,
  openSnapshot,
  sealSnapshot,
  vaultIdFromCode,
} from "../local/backup";
import { downloadBytes, packVault, unpackVault } from "../local/bundle";

export function VaultBackup() {
  const [vaultCode, setVaultCode] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupStatus, setBackupStatus] = useState("");
  const backupFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void ensureVaultCode()
      .then(setVaultCode)
      .catch(() => undefined);
  }, []);

  const codigoDoCofre = async (): Promise<string> => {
    const codigo = vaultCode || (await ensureVaultCode());
    if (!codigo || codigo !== vaultCode) setVaultCode(codigo);
    return codigo;
  };

  const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

  const downloadBackup = async () => {
    setBackupBusy(true);
    setBackupStatus("");
    try {
      const codigo = await codigoDoCofre();
      const vaultId = await vaultIdFromCode(codigo);
      const chave = await vaultKeyFromCode(codigo);
      const notas = await buildNotesSnapshot(vaultId);
      const estado = await buildSnapshot(vaultId);
      downloadBytes(
        `dyarium-${vaultId}.zip`,
        packVault(codigo, await sealSnapshot(notas, chave), await sealSnapshot(estado, chave)),
      );
      setBackupStatus(`${notas.notes.length} notas · arquivo baixado`);
    } catch (error) {
      setBackupStatus(describe(error));
    } finally {
      setBackupBusy(false);
    }
  };

  const restoreFromFile = async (file: File) => {
    setBackupBusy(true);
    setBackupStatus("");
    try {
      const { code, sealed, state } = await unpackVault(new Uint8Array(await file.arrayBuffer()));
      setVaultCode(await adoptVaultCode(code));
      const chave = await vaultKeyFromCode(code);
      const retrato = await openSnapshot(state ?? sealed, chave);
      const resumo = await applySnapshot(retrato);
      setBackupStatus(`${resumo.created} novas · ${resumo.updated} atualizadas · ${resumo.skipped} mantidas`);
    } catch (error) {
      setBackupStatus(describe(error));
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <>
      <div className="cfg-item">
        <span className="cfg-mark" />
        <span className="cfg-grow">Arquivo .zip</span>
        <span className="cfg-meta">manual</span>
        <button type="button" className="cfg-btn cfg-btn--quiet" disabled={backupBusy} onClick={() => void downloadBackup()}>
          baixar
        </button>
        <button type="button" className="cfg-btn cfg-btn--quiet" disabled={backupBusy} onClick={() => backupFileRef.current?.click()}>
          restaurar
        </button>
        <input
          ref={backupFileRef}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void restoreFromFile(file);
          }}
        />
      </div>
      {backupStatus && <p className="cfg-meta" style={{ marginTop: 8 }}>{backupStatus}</p>}
    </>
  );
}

export default VaultBackup;
