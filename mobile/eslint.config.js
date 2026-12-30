// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  // eslint-plugin-react 7.37 detects the React version with an API that ESLint 10 removed.
  // Naming the version skips that detection. Drop this once the plugin supports ESLint 10.
  { settings: { react: { version: require("react/package.json").version } } },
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
