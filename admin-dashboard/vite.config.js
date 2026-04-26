import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:5000',
      // Same origin as /api — required when base is /admin/ so <img src="/uploads/..."> hits the backend
      '/uploads': 'http://localhost:5000',
    },
  },
  base: '/admin/',
});
