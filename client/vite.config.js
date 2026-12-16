import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// During development the API runs on :5000 and is proxied so the browser sees one origin.
const target = process.env.API_PROXY_TARGET || 'http://localhost:5000';

export default defineConfig(({ command, mode }) => {
  // A production build without VITE_API_URL calls /api on its own origin. That is right only when the
  // API serves the web app (SERVE_CLIENT=true); a Vercel deployment must set VITE_API_URL.
  if (command === 'build') {
    const env = loadEnv(mode, process.cwd(), 'VITE_');
    const api = String(env.VITE_API_URL || '').trim();
    if (!api) console.warn('\n[build] VITE_API_URL is not set: the app will call /api on its own origin (single-service deployment only).\n');
    else if (!/^https:\/\//i.test(api)) console.warn(`\n[build] VITE_API_URL is not an https:// URL (${api}). Use HTTPS in production.\n`);
  }
  return config;
});

const config = {
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target, changeOrigin: true },
      '/uploads': { target, changeOrigin: true },
    },
  },
  preview: { port: 4173 },
  build: { chunkSizeWarningLimit: 700 },
};
