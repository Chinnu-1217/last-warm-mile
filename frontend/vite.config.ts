import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In dev, /api/* is proxied to the local Lambda server (backend/src/local/server.ts).
// In production, VITE_API_BASE_URL points at the API Gateway URL (see .env.example).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:3001', rewrite: (p) => p.replace(/^\/api/, '') },
    },
  },
});
