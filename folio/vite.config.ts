import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Proxies pour contourner le CORS navigateur en dev (clés API restent côté client).
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/proxy/binance": {
        target: "https://api.binance.com",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/proxy\/binance/, ""),
        secure: true,
      },
      "/proxy/kraken": {
        target: "https://api.kraken.com",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/proxy\/kraken/, ""),
        secure: true,
      },
      "/proxy/coinbase": {
        target: "https://api.coinbase.com",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/proxy\/coinbase/, ""),
        secure: true,
      },
    },
  },
});
