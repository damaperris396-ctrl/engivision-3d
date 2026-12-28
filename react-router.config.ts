import type { Config } from "@react-router/dev/config";

export default {
  appDirectory: "app",
  // Roomify is a pure client-side SPA: Puter auth, AI rendering, and the
  // visualizer all run in the browser, so SSR is intentionally disabled.
  ssr: false,
} satisfies Config;
