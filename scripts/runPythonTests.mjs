/**
 * Run the Python extractor selftests, on CI and on a developer machine.
 *
 * NO SHEBANG — see scripts/lib/budgetAxes.mjs.
 *
 * Usage:
 *   npm run test:acfr
 *   PYTHON=/path/to/python npm run test:acfr
 *
 * ── ⚠⚠ WHY THIS EXISTS: 222 TESTS THAT CI HAD NEVER RUN ────────────────────
 *
 * `build-check.yml` ran `npm ci`, `npm run build` and `npm test` — vitest only.
 * So all 183 `acfrGF` selftests and 39 `acfrGfCoords` selftests had NEVER
 * executed on a pull request, for the life of the repo. They pin genuinely
 * subtle rules — dash-zero rows, welded-label indent, row chaining, the
 * parent/root-leaf inversion, statement_page resolution — and every one of them
 * was inert on CI.
 *
 * ⭐⭐ This is the same omission the workflow's own comment records for vitest,
 * which only became a required check in August 2026. Third occurrence. Ask of
 * EVERY harness: does anything actually run it?
 *
 * ⚠ `test:acfr` previously invoked `py -3` directly. That works on the primary
 * developer machine TODAY — but the Store-alias trap that `lib/pythonBin.mjs`
 * exists for can be re-armed by a Windows update, and CI has no `py` at all. The
 * interpreter is therefore RESOLVED, not named.
 *
 * ── ⚠⚠ A SUITE THAT CANNOT RUN IS A FAILURE, NOT A SKIP ────────────────────
 *
 * `acfrGfCoords` imports pdfplumber. The tempting behaviour is to skip that
 * suite when the dependency is absent and exit 0 — which would rebuild exactly
 * the condition this script was written to end: a green gate measuring nothing.
 * A missing dependency exits NON-ZERO and names what to install, and a run that
 * ran no suite at all refuses.
 */
import { spawnSync } from 'node:child_process';

// ⚠ Interpreter resolution is NOT reimplemented here. `resolvePython()` already
// probes for a real version string, rejects the Microsoft Store alias and honours
// $PYTHON; it is guarded by tests/waSao.test.mjs and used by ~15 scripts. A
// second copy is how the two drift apart.
import { resolvePython } from './lib/pythonBin.mjs';

const SUITES = [
  // ⚠ stdlib-only, which is why these 183 can run absolutely anywhere.
  { name: 'acfrGF', file: 'scripts/lib/acfrGF.selftest.py', requires: [] },
  // ⚠ imports pdfplumber at module load — see requirements-dev.txt.
  { name: 'acfrGfCoords', file: 'scripts/lib/acfrGfCoords.selftest.py', requires: ['pdfplumber'] },
  // ⚠ ALSO stdlib-only, and deliberately so: nySchoolAcfrGF imports pdfplumber
  // INSIDE read(), so every pure function it tests — the fragment merge, the
  // column anchor, the continuation rule — runs with no third-party dependency.
  { name: 'nySchoolAcfrGF', file: 'scripts/lib/nySchoolAcfrGF.selftest.py', requires: [] },
  // ⚠⚠ The wrapped-department-name repair. One of the two wrap directions was
  // INVISIBLE in production — it truncated a name into one that still read as a
  // real department, tied its total and was not a duplicate — so these tests are
  // the only thing standing between that defect and a silent return. It imports
  // pdfplumber at module load, like acfrGfCoords.
  { name: 'extractSanJose', file: 'scripts/extractSanJose.selftest.py', requires: ['pdfplumber'] },
  // ⭐⭐ THE TWO AUDIT-OPINION GATES. `checkOpinionType.py --selftest` has existed
  // since Knight session 7b and NOTHING HAS EVER RUN IT — the same omission this
  // file's own header records for the 222 acfrGF tests, for the FOURTH time.
  // `verifyCoKsOpinions.py --selftest` was written 2026-10-28 after its GAAP
  // pattern was found to be missing a real wording, and is registered here in
  // the same change so it cannot repeat the history.
  //
  // ⚠ These decide whether a row may claim `audit_grade = audited_gaap`, which
  // is a public claim about a government's books. Both are stdlib-only and need
  // no PDF, so they run anywhere.
  // ⛔⛔ THE McKINNEY REVENUE READER. For years `processRevenuePDF.js` read
  // these books through `pdftotext -layout`, which binds each money cell to the
  // PRECEDING printed row — so all five published McKinney revenue totals were
  // wrong, and the surviving line items carried a NEIGHBOUR's money under their
  // own name. Nothing caught it, because re-running the loader reproduced the
  // stored figures exactly: the stored figure WAS that parser's output.
  //
  // ⚠ These tests pin the label-to-money binding on the exact rows the text
  // layer got wrong, so a return to a line-oriented read fails here first. It
  // imports pdfplumber at module load.
  { name: 'extractMcKinneyRevenue', file: 'scripts/extractMcKinneyRevenue.selftest.py', requires: ['pdfplumber'] },
  { name: 'opinionPresence', file: 'scripts/verifyCoKsOpinions.py', args: ['--selftest'], requires: [] },
  { name: 'opinionType', file: 'scripts/checkOpinionType.py', args: ['--selftest'], requires: [] },
];

let py;
try {
  py = resolvePython();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
console.log(`interpreter: ${py}\n`);

/**
 * ⚠ Checked BEFORE running the suite, so a missing module reports itself in one
 * line instead of surfacing as an ImportError buried in unittest output.
 */
function missingModules(mods) {
  return mods.filter((m) => spawnSync(py, ['-c', `import ${m}`], { stdio: 'ignore' }).status !== 0);
}

let failed = 0;
let ran = 0;
for (const s of SUITES) {
  const missing = missingModules(s.requires);
  if (missing.length) {
    console.error(`✗ ${s.name}: cannot run — missing ${missing.join(', ')}. Install with:  `
      + `${py} -m pip install -r requirements-dev.txt`);
    failed += 1;
    continue;
  }
  const r = spawnSync(py, [s.file, ...(s.args ?? [])], { stdio: 'inherit' });
  ran += 1;
  if (r.status !== 0) failed += 1;
}

// ⚠⚠ A run that ran NOTHING must not look like success — the whole point.
if (ran === 0 && failed === 0) {
  console.error('REFUSING: no Python suite ran.');
  process.exit(1);
}
if (failed) {
  console.error(`\n✗ ${failed} Python suite(s) failed or could not run.`);
  process.exit(1);
}
console.log(`\n✅ ${ran} Python suite(s) passed, ${SUITES.length} declared.`);
