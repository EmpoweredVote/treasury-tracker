import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // .claude/ holds Claude Code workflow scripts. Their bodies run inside a
  // function the workflow runner supplies (they end in a top-level `return`),
  // so they are not valid standalone modules and cannot be parsed here.
  globalIgnores(['dist', '.claude']),
  // ── ⛔⛔ THE LOADERS WERE NOT LINTED AT ALL ─────────────────────────────────
  //
  // Every block below this one matches only `**/*.{ts,tsx}`, so `npx eslint .`
  // walked straight past `scripts/`, `tests/` and `e2e/` — a clean lint run
  // said nothing whatsoever about them. Measured 2026-12-09: that silence was
  // hiding FIFTEEN references to variables that do not exist, each one a
  // ReferenceError the moment its line runs.
  //
  // Two of them were introduced by bulk edits that added a CALL to many files
  // and the IMPORT to only some:
  //   4eaa20c0  `monthForSource(...)` wired into 12 loaders, imported in 9
  //   8179cf15  `classifySyncResult(data)` added where only `error` was bound
  // Both are the shape a human review passes over and a linter never does.
  //
  // ⚠ ONLY `no-undef` IS ON HERE, DELIBERATELY. The full recommended set
  // reports 529 problems across these trees — 250 of them `no-empty`, which is
  // this codebase's deliberate `catch {}` idiom. Turning all of it on at once
  // would mean either a 500-line cleanup landing inside an unrelated change, or
  // a wall of errors everyone learns to scroll past. `no-undef` is the rule
  // that catches a crash; the rest is a separate, arguable cleanup.
  {
    files: ['scripts/**/*.{js,mjs}', 'tests/**/*.{js,mjs}', 'e2e/**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      // ⚠ Browser globals too, because a vitest file may run under the jsdom
      // environment — tests/indexHtmlCsp.test.mjs parses index.html with
      // DOMParser and reads `document`. Those are real globals there, not
      // undefined references, and flagging them would teach people to
      // disable the rule that caught the fifteen that were real.
      globals: { ...globals.node, ...globals.browser },
    },
    rules: { 'no-undef': 'error' },
  },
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
])
