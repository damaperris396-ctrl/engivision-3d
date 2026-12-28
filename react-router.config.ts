import type { Config } from "@react-router/dev/config";

export default {
  appDirectory: "app",
  // Panda Draft is a pure client-side SPA: auth, 3D rendering, and the
  // visualizer all run in the browser, so SSR is intentionally disabled.
  ssr: false,
} satisfies Config;