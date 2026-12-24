import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Tauri expects a fixed port; fail if that port is not available
/** with Neveal Debug the program is reloaded only when a change is finished and checked, not with every file */
const held: Plugin = { name: "neveal-debug", hotUpdate: () => [] };

export default defineConfig({
  plugins: [react(), ...(process.env.VITE_NEVEAL_DEBUG ? [held] : [])],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  worker: { format: "es" },
  build: { target: "es2022", chunkSizeWarningLimit: 4000 },
  envPrefix: ["VITE_", "TAURI_"],
});
