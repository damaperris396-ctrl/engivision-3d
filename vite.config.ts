import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  // Do not recursively empty the whole `build/` directory before building.
  // On Windows/OneDrive a stale `build/server` folder can carry a deny ACL
  // that makes `rm -rf build` throw ENOTEMPTY, which aborts the SPA build.
  // Vite still overwrites `build/client` contents on every build.
  build: { emptyOutDir: false },
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    // Mirrors tsconfig.json `paths` so `~/...` resolves to `app/...`.
    alias: {
      "~": fileURLToPath(new URL("./app", import.meta.url)),
    },
  },
  server: {
    proxy: {
      // Route /api/* to the Panda Draft backend on port 3001 so it always returns
      // JSON (never the SPA's index.html fallback → never an HTML 502 body).
      "/api": {
        target: process.env.VITE_API_PROXY_TARGET ?? "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
});
