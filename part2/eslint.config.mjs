import js from "@eslint/js";
import globals from "globals";
import { defineConfig } from "eslint/config";

export default defineConfig([
  { files: ["**/*.{js,mjs,cjs}"], plugins: { js }, extends: ["js/recommended"], languageOptions: { globals: globals.browser } },
  { files: ["**/*.js"], languageOptions: { sourceType: "script" } },
  { files: ["playwright.config.js", "tests/**/*.js"], languageOptions: { sourceType: "module", globals: { ...globals.browser, ...globals.node } } },
  { files: ["stylelint.config.js"], languageOptions: { sourceType: "commonjs", globals: { ...globals.browser, ...globals.node } } },
]);
