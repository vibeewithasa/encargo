import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const apiUrl = `http://127.0.0.1:${process.env.API_PORT ?? '3001'}`;
const webUrl = `http://127.0.0.1:${process.env.WEB_PORT ?? '5174'}`;
// Una base por ejecución; los procesos hijos heredan el mismo nombre.
process.env.E2E_DATABASE ??= `encargo_test_e2e_${randomBytes(4).toString('hex')}`;

export default defineConfig({
  testDir: './tests',
  forbidOnly: Boolean(process.env.CI),
  // Todas las pruebas comparten la base: en serie, los resultados no dependen del reparto.
  workers: 1,
  use: { baseURL: webUrl, locale: 'es-MX', timezoneId: 'America/Mazatlan' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  globalTeardown: './global-teardown.ts',
  // Nunca reutiliza servidores: un puerto ocupado hace fallar la ejecución.
  webServer: [
    {
      command: `node ../apps/api/src/e2e-server.ts serve ${process.env.E2E_DATABASE}`,
      url: `${apiUrl}/api/health`,
      reuseExistingServer: false,
    },
    {
      command: 'corepack pnpm --filter @encargo/web run dev',
      url: webUrl,
      reuseExistingServer: false,
    },
  ],
});
