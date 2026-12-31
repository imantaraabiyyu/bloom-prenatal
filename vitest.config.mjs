import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Mirrors jsconfig.json's "@/*" alias so tests can import "@/lib/...".
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
});
