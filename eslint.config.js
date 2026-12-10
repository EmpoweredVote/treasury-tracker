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
    // ⭐ THE WHOLE RECOMMENDED SET, not a hand-picked list. It reported 529
    // problems when scripts/ was first linted and reports ZERO now, so taking
    // all of it costs nothing today and covers the rules nobody thought to
    // enumerate. The entries under `rules` below only adjust OPTIONS, each
    // against a measured sub-count — they do not pick which rules apply.
    extends: [js.configs.recommended],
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
      // LITERAL byte-order mark sitting inside a BOM-stripping regex, now
      // written as the escape instead. (Spelled out in words here on purpose:
      // a comment about an invisible character must not contain one — the
      // first draft of this line did.) Irregular whitespace INSIDE strings is
      // deliberate test fixture data (neWaiverForm, iaDomZip) and must keep
      // being skipped.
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
      // ⚠⚠⚠ 250 IS NOT THE NUMBER OF EMPTY CATCHES. `no-empty` ignores any
      // block containing a COMMENT, so a `catch { /* why */ }` is never
      // reported. A parser pass over all 1,082 files finds 387 empty catch
      // bodies: 250 bare (what lint counts) and 137 carrying an explanation
      // (what it cannot see). Read "250" as "the ones lint can speak about".
      //
      // ⭐ AUDITED 2026-12-09, after this rule was turned on. The 250 are not
      // 250 decisions — they are 8 distinct try-block shapes:
      //   245  the hand-rolled .env loader (readFileSync of .env.local, .env)
      //     5  unlinkSync cleanup of a partial download or temp dir
      // Zero swallow a database call, a network call, a parse or an `await`.
      // Both idioms guard a read whose only failure IS "not there", which is
      // what an empty catch is for. The 137 commented ones were read too; the
      // riskiest (33 that swallow a write, a spawn or a fetch) hold up, and
      // two surface the failure elsewhere rather than losing it —
      // verify-phase56.mjs turns its swallowed query into an explicit FAIL,
      // and loadMNOSABatch.js has already recorded the error twice before its
      // best-effort log append.
      //
      // ⛔ What the audit DID find was not in the catches but one line below
      // them: `process.env.SUPABASE_URL || '<the production project>'`, so an
      // unloaded .env silently meant production. That default is gone now and
      // tests/noProductionDefault.test.mjs keeps it gone.
      'no-empty': ['error', { allowEmptyCatch: true }],
      // ⭐ Keeps the original error attached when a catch rethrows. 23 sites
      // threw `new Error(\`...: ${e.message}\`)`, which keeps the text and
      // drops the stack and the original object.
      'preserve-caught-error': 'error',
      // ⚠ Each option below was chosen against a MEASURED sub-count of the
      // 173 findings, not copied from a template.
      //   argsIgnorePattern  21 were trailing parameters. The `_` convention
      //                      already existed here (scripts/data/
      //                      inCountyAcfrEntities.mjs carries `_fiscalYear`)
      //                      but was not configured, so even that one was
      //                      reported.
      //   ignoreRestSiblings ⛔ LOAD-BEARING. `({ county, ...row }) => row` is
      //                      how a property is OMITTED. Deleting `county` to
      //                      satisfy the rule would put the column BACK into
      //                      the row — a lint fix that changes data.
      //   caughtErrors:'all' 18 unused catch bindings became `catch {}`
      //                      rather than being excused by config.
      'no-unused-vars': ['error', {
        args: 'after-used',
        argsIgnorePattern: '^_',
        caughtErrors: 'all',
        ignoreRestSiblings: true,
      }],
      // ⚠ The most stylistic rule of the set, and it found no defect: all 16
      // were `let x = <init>;` where every path reassigns before any read, so
      // the initializer was dead by dataflow, not merely redundant. Removing
      // them is behaviour-preserving TODAY; the rule's value from here is
      // keeping it that way.
      'no-useless-assignment': 'error',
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
