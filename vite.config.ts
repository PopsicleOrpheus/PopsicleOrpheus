import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readdirSync } from "fs";
import { resolve } from "path";
import type { Plugin } from "vite";

const host = process.env.TAURI_DEV_HOST;

/**
 * Popsicle: `/popsicle-assets/index.json`, the drop-in icons and sounds that
 * exist (src/popsicle/bar/assets.tsx). Without it the bar asked for about 25
 * files at every start, and each missing one came back as a whole page. In
 * `dev` it's read from the folder at each request (files can still be added
 * without rebuilding); a build writes it next to them.
 */
function popsicleAssetsIndex(): Plugin {
  const list = () => {
    const read = (dir: string) => {
      try {
        return readdirSync(
          resolve(__dirname, "public/popsicle-assets", dir),
        ).filter((f) => !f.startsWith("."));
      } catch {
        return [];
      }
    };
    return JSON.stringify({ icons: read("icons"), sounds: read("sounds") });
  };
  return {
    name: "popsicle-assets-index",
    configureServer(server) {
      server.middlewares.use("/popsicle-assets/index.json", (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.end(list());
      });
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "popsicle-assets/index.json",
        source: list(),
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), tailwindcss(), popsicleAssetsIndex()],

  // Path aliases
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
      "@/bindings": resolve(__dirname, "./src/bindings.ts"),
    },
  },

  // Multiple entry points: the main app and the overlay
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        overlay: resolve(__dirname, "src/overlay/index.html"),
        popsicle_bar: resolve(__dirname, "src/popsicle/bar/index.html"),
        popsicle_note: resolve(__dirname, "src/popsicle/note/index.html"),
        popsicle_freezer: resolve(__dirname, "src/popsicle/freezer/index.html"),
        popsicle_buddy: resolve(__dirname, "src/popsicle/buddy/index.html"),
        popsicle_intro: resolve(__dirname, "src/popsicle/intro/index.html"),
        popsicle_guide: resolve(__dirname, "src/popsicle/guide/index.html"),
        popsicle_tray: resolve(__dirname, "src/popsicle/tray/index.html"),
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
