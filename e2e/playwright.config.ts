import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const apiUrl = `http://127.0.0.1:${process.env.API_PORT ?? '3001'}`;
const webUrl = `http://127.0.0.1:${process.env.WEB_PORT ?? '5174'}`;

export default defineConfig({
  testDir: './tests',
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: webUrl },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Nunca reutiliza servidores: un puerto ocupado hace fallar la ejecución.
  webServer: [
    {
      command: 'corepack pnpm --filter @encargo/api run start',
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
