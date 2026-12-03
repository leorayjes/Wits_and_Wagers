import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Dev: Vite serves the client and proxies sockets to the game server, so the browser
// still talks to one origin (ARCHITECTURE AD-12). `host: true` lets phones on the LAN connect.
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/socket.io': { target: 'http://localhost:3000', ws: true },
    },
  },
});
