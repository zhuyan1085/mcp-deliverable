import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { standardDecoratorPlugin } from './vitest.shared.ts'

const CHECKOUT = process.env.DSH_CHECKOUT
if (CHECKOUT === undefined || CHECKOUT.length === 0) {
  throw new Error('Set DSH_CHECKOUT to an absolute DeepSeek Harness checkout path')
}

/**
 * Standalone test config for the MCP deliverable packages.
 *
 * Resolution: explicit vite aliases map the packages the tests touch to
 * their checkout src (client runtime/locale/test-support ship browser
 * bundles in lib/, which cannot be imported in a Node/jsdom test). All other
 * `@deepseek-ai/*` specifiers fall through to the linked node_modules.
 */
export default defineConfig({
  plugins: [standardDecoratorPlugin()],
  esbuild: {
    tsconfigRaw: {
      compilerOptions: {
        target: 'es2024',
        jsx: 'react-jsx',
        jsxImportSource: 'react',
        experimentalDecorators: true,
        verbatimModuleSyntax: false,
      },
    },
  },
  resolve: {
    alias: [
      { find: '@deepseek-ai/dsh-client-locale/client', replacement: `${CHECKOUT}/packages/client/locale/src/client/index.ts` },
      { find: '@deepseek-ai/dsh-client-runtime/client', replacement: `${CHECKOUT}/packages/client/runtime/src/client/index.ts` },
      { find: '@deepseek-ai/dsh-client-test-runtime', replacement: `${CHECKOUT}/packages/test-support/client-runtime/src/index.ts` },
      { find: '@deepseek-ai/dsh-client-ui-slots', replacement: `${CHECKOUT}/packages/client/ui-slots/src/index.ts` },
      { find: '@deepseek-ai/dsh-client-locale', replacement: `${CHECKOUT}/packages/client/locale/src/index.ts` },
    ],
  },
  test: {
    include: ['packages/**/tests/**/*.spec.{ts,tsx}', 'packages/**/tests/**/*.e2e.ts'],
    environment: 'node',
    globals: false,
  },
})
