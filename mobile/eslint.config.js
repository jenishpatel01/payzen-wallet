// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  { ignores: ["dist-native/*", "dist-web/*", ".expo/*", "scripts/*"] },
  {
    rules: {
      // Financial app: never log at runtime (could leak addresses, amounts or secrets).
      "no-console": ["error", { allow: ["warn", "error"] }],
      // React Native <Text> renders apostrophes literally; HTML entity escaping is a web-only concern.
      "react/no-unescaped-entities": "off",
    },
  },
]);
