import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const webUrl = `http://127.0.0.1:${process.env.WEB_PORT ?? '5174'}`;

export default defineConfig({
  testDir: './tests',
  forbidOnly: Boolean(process.env.CI),
  // Todas las pruebas comparten la base: en serie, los resultados no dependen del reparto.
  workers: 1,
  use: { baseURL: webUrl, locale: 'es-MX', timezoneId: 'America/Mazatlan' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // La API y su base temporal; la web es un servidor corriente.
  globalSetup: './global-setup.ts',
  webServer: {
    command: 'corepack pnpm --filter @encargo/web run dev',
    url: webUrl,
    // Nunca reutiliza servidores: un puerto ocupado hace fallar la ejecución.
    reuseExistingServer: false,
  },
});
