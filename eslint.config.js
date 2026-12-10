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
    rules: {
      'no-undef': 'error',
      // ── Cleared 2026-12-10, so they ratchet from here ──────────────────
      // Each was fixed by hand, not by `--fix`: this rule offers SUGGESTIONS
      // and no autofix, and the 35 removals were verified by rebuilding every
      // touched regex from HEAD and the working copy and comparing matches
      // over a corpus — not by trusting that "useless" meant harmless.
      'no-useless-escape': 'error',
      // ⚠ Default options (skipStrings: true). The three real hits were a
      // LITERAL U+FEFF inside `replace(/^﻿/, '')` — a BOM strip, now an
      // escape. Irregular whitespace INSIDE strings is deliberate test
      // fixture data (neWaiverForm, iaDomZip) and must keep being skipped.
      'no-irregular-whitespace': 'error',
      // The three below each have exactly one site, each a DELIBERATE
      // construct with an inline disable naming why: a zero-width class that
      // must contain ZWJ, a form-feed strip for pdftotext page breaks, and
      // the pinned `0 || null` defect that cost McKinney $79.1M.
      'no-misleading-character-class': 'error',
      'no-control-regex': 'error',
      'no-constant-binary-expression': 'error',
      // ⚠⚠ allowEmptyCatch IS A STATEMENT ABOUT STYLE, NOT ABOUT SAFETY.
      // All 250 hits were empty CATCH blocks and zero were any other empty
      // block, so this permits exactly the idiom the codebase already uses —
      // `try { optional thing } catch {}` — and nothing else. An empty `if`
      // or `for` body still fails.
      //
      // ⛔ It does NOT assert those 250 catches are correct. They are 250
      // places an error is swallowed in silence, in a project whose whole
      // problem is silent failure. Auditing them is a real question and a
      // separate one: lint cannot tell a deliberate optional read from a
      // swallowed defect, and rewriting error handling under cover of a
      // lint cleanup is how a cleanup breaks a loader.
      'no-empty': ['error', { allowEmptyCatch: true }],
      // ⭐ Keeps the original error attached when a catch rethrows. 23 sites
      // threw `new Error(\`...: ${e.message}\`)`, which keeps the text and
      // drops the stack and the original object.
      'preserve-caught-error': 'error',
    },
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
