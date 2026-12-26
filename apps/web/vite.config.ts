import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, resolve(import.meta.dirname, '../..'), '');

  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      port: Number(env.WEB_PORT ?? 5174),
      // Fallar antes que ocupar en silencio otro puerto.
      strictPort: true,
      // El navegador solo habla con Vite, así que la API no necesita CORS.
      proxy: { '/api': `http://127.0.0.1:${env.API_PORT ?? '3001'}` },
    },
  };
});
