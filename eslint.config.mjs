import js from "@eslint/js";
import next from "eslint-config-next/core-web-vitals";
import ts from "typescript-eslint";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig(
  globalIgnores([
    "**/.next/**",
    "**/.wrangler/**",
    "**/out/**",
    "**/coverage/**",
    "**/next-env.d.ts",
    "test-results/**",
    "playwright-report/**",
  ]),
  js.configs.recommended,
  ts.configs.recommended,
  {
    files: ["apps/web/**/*.ts", "apps/web/**/*.tsx", "packages/ui/**/*.tsx"],
    extends: [next],
    settings: { next: { rootDir: "apps/web/" } },
  },
);
