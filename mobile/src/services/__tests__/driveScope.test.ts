import { DRIVE_SCOPE } from '../driveConfig';
import { VAULT_FOLDER } from '../driveVault';

describe('cofre unico no Drive', () => {
  it('pede o escopo completo: drive.file e por client id e separaria web e app', () => {
    expect(DRIVE_SCOPE).toBe('https://www.googleapis.com/auth/drive');
  });

  it('a pasta e sempre Dyarium na raiz', () => {
    expect(VAULT_FOLDER).toBe('Dyarium');
  });
});
