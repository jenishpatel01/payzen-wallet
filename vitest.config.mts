import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Web unit tests (pure logic: wallet crypto, signing, API mapping). Browser flows live in e2e/. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", include: ["src/**/*.test.ts"], testTimeout: 20_000 },
});
