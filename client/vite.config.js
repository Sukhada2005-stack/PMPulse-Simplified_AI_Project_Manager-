import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiProxyConfig = {
  '/api': {
    target: 'http://127.0.0.1:5000',
    changeOrigin: true,
    configure: (proxy) => {
      proxy.on('error', (_err, _req, res) => {
        if (res && !res.headersSent) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            error: 'Backend API server is unreachable on port 5000. Please ensure the backend server is running.'
          }));
        }
      });
    }
  }
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: apiProxyConfig
  },
  preview: {
    proxy: apiProxyConfig
  }
});
