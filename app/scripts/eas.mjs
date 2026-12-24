// Lancia eas-cli senza git: il repository usa SHA-256 e i server di Expo
// accettano solo hash dei commit da 40 caratteri. Funziona anche su Windows.
import { spawnSync } from 'node:child_process';

const { status } = spawnSync(`npx --yes eas-cli@latest ${process.argv.slice(2).join(' ')}`, {
  shell: true,
  stdio: 'inherit',
  env: { ...process.env, EAS_NO_VCS: '1' },
});
process.exit(status ?? 1);
