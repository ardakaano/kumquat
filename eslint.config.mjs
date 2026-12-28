import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Draft-state sync (input mirrors server data until edited) is intentional in the editor and wizard.
      // The React 19 lint prefers keyed components; tracked in docs/status.md, not a runtime problem.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-dev/**",
    ".next-e2e/**",
    ".next-verify/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Local runtime output and generated artifacts (git-ignored, never source):
    "data/**",
    "test-results/**",
    "playwright-report/**",
    "coverage/**",
    ".vercel/**",
  ]),
]);

export default eslintConfig;
