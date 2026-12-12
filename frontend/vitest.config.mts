import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Web unit tests (pure logic, plus component tests that opt into jsdom per file). Browser flows live in e2e/. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", include: ["src/**/*.test.ts", "src/**/*.test.tsx"], testTimeout: 20_000 },
});
