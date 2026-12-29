import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export default function dropDatabase() {
  const server = fileURLToPath(new URL('../apps/api/src/e2e-server.ts', import.meta.url));
  execFileSync(process.execPath, [server, 'drop', process.env.E2E_DATABASE ?? ''], {
    stdio: 'inherit',
  });
}
