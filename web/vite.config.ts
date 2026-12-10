import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const api = { target: env.BOOKEE_API_ORIGIN || 'http://127.0.0.1:3000', changeOrigin: true };
  const proxy = { '/api/v1/web': api, '/api/v1/media/': api };
  return {
    plugins: [react()],
    server: { port: 5173, strictPort: true, proxy },
    preview: { port: 4173, strictPort: true, proxy },
  };
});
