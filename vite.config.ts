import { defineConfig } from "vite";

export default defineConfig({
  clearScreen: false,
  build: { target: "safari16", outDir: "dist", chunkSizeWarningLimit: 4000, modulePreload: false, assetsInlineLimit: 0 },
});
