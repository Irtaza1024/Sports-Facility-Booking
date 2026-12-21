import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/* In development the browser talks to Vite (port 5173) and Vite forwards /api to the Express server (port 5000),
   so there is no cross-origin request. In production set VITE_API_URL to the deployed API address. */
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:5000' } },
  test: { environment: 'jsdom', globals: true, setupFiles: './src/setupTests.js' },
});
