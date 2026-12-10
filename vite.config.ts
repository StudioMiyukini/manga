import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Le client tape l'API sur la même origine en prod (un seul process sert les
// deux). En dev, Vite (5180) relaie /api et /auth vers le serveur Node (3014).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    proxy: {
      '/api': 'http://127.0.0.1:3014',
      '/auth': 'http://127.0.0.1:3014',
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
