import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Vercel's build output (vercel build, locally or in the deploy job):
    ".vercel/**",
    // Generated code and components vendored from the shadcn and Better Auth UI registries
    "src/generated/**",
    "src/components/ui/**",
    "src/components/auth/**",
  ]),
]);

export default eslintConfig;
