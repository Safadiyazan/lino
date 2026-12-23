import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Deployed at https://safadiyazan.github.io/lino/
export default defineConfig({
  base: '/lino/',
  plugins: [react()],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
