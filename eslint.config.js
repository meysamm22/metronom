import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

// Every caught error must be reported (see src/report.ts). For a rare real
// exception, disable the rule on that line and say why.
const REPORTS = ':has(CallExpression[callee.name=/^report(Auth)?(Error|Warning)$/])'
const reportEveryCatch = [
  {
    selector: `CatchClause:not(${REPORTS})`,
    message: 'Report caught errors: call reportError, reportAuthError or reportWarning.',
  },
  {
    selector: `CallExpression[callee.property.name="catch"] > :function:not(${REPORTS})`,
    message: 'Report caught errors: call reportError, reportAuthError or reportWarning.',
  },
  {
    selector: 'CallExpression[callee.property.name="catch"] > Identifier',
    message: 'Use an inline .catch() function that reports the error.',
  },
  {
    selector: 'CallExpression[callee.property.name="then"][arguments.length=2]',
    message: 'Use .catch() with a report call instead of a second .then() argument.',
  },
]

export default defineConfig([
  globalIgnores(['dist', 'android', 'ios']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...reportEveryCatch],
    },
  },
])
