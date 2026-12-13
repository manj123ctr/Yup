import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-dom/client', 'zustand'],
          media: ['mediabunny'],
          firebase: ['firebase/app', 'firebase/auth'],
        },
      },
    },
  },
  optimizeDeps: { exclude: ['@mediabunny/aac-encoder'] },
});
