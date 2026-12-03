#!/usr/bin/env node
/**
 * Ledger the SIX FY2023 rows the APA's amended Comparative Report restates, so
 * the frozen invariant keeps verifying across the re-load.
 *
 * (Shebang is correct HERE — entry point with a main guard.)
 *
 * ── WHAT MOVES, AND WHY IT IS ONLY SIX ─────────────────────────────────────
 *
 * The amended FY2023 release adds 15 localities (150 -> 165). Measured against
 * what is LIVE rather than against the other workbook: of the 300 loaded rows,
 * **294 are unchanged to the cent** and exactly **6 restate** — both datasets
 * of Charlottesville, Albemarle County and Nelson County. Nothing is dropped.
 *
 * ⭐⭐ THE RESTATEMENT IS A JOINT-ACTIVITY ALLOCATION, AND IT IS EXPLAINABLE.
 * Every one of the three has its ENTIRE operating delta in one node:
 *
 *     Public Safety > Correction and Detention
 *       Charlottesville   4,591,509 -> 7,452,603   +2,861,094
 *       Albemarle County  4,985,325 -> 8,156,306   +3,170,981
 *       Nelson County     1,175,278 -> 2,075,825     +900,547
 *
 * and the matching revenue arrives as Categorical State Aid, Charges for
 * Services, Categorical Federal Aid, Miscellaneous and Interest — the revenue
 * profile of a shared corrections facility. The three are contiguous:
 * Charlottesville is an independent city enclosed by Albemarle, and Nelson
 * adjoins Albemarle.
 *
 * The FY2023 Notes §1.C describe exactly this mechanism, in the publisher's
 * own words and with this very example:
 *
 *   "Joint activities and elements consist of services provided by a local
 *    government in partnership with one or more other local governments. For
 *    example, a county may participate in a regional jail that serves
 *    residents of the county and a nearby city. For purposes of this report,
 *    the revenues and costs associated with joint activities and elements have
 *    been allocated to participating localities based on the percentage of
 *    contributions made to the entity…"
 *
 * ⚠⚠ BUT THE AMENDMENT ITSELF DOES NOT MENTION IT. Its "Amended Report" sheet
 * names the 15 localities it adds and the 5 it still lacks, and says nothing
 * about restating anybody. These three moved SILENTLY. The figures are the
 * publisher's and the mechanism is published; the fact that this release
 * changed them is not.
 *
 * ⚠⚠⚠ AND THE ALLOCATION THE NOTES *PROMISED* DID NOT ARRIVE. The same Notes
 * say the Alleghany Highlands School Division's activity sits entirely in
 * Alleghany County and that the APA "will allocate the Alleghany Highlands
 * Public School activity accordingly between the County and City in an amended
 * version of the 2023 report". Measured in this amendment: Alleghany and
 * Covington are unchanged TO THE DOLLAR, Education included. So the amendment
 * delivered an unannounced allocation and withheld an announced one. ⭐ Diff
 * the release against what is live; do not take its cover note as the manifest
 * of what it changed.
 *
 * ── HOW THIS KEEPS THE INVARIANT HONEST ────────────────────────────────────
 *
 * `figures_frozen` is sha256 over (id | total_budget) for every frozen row, and
 * the digest reads `coalesce(l.old_value, b.total_budget::text, '~')`. A ledger
 * entry holding the value a row USED to carry keeps 62,587 / 60098de6
 * verifying while the row itself tells the truth. No rebase, and
 * `--set-baseline` is never involved.
 *
 * ⚠⚠⚠ RUN --capture *BEFORE* THE LOAD. It records what is in the table right
 * now. Run it afterwards and it records the NEW figures as though they were the
 * old ones, which silently re-bases the invariant instead of documenting a
 * change. It refuses any id already present for that reason.
 *
 * ⚠⚠ THE VALUE MUST BE POSTGRES' OWN `total_budget::text`, NOT a JS number.
 * PostgREST's JSON encoding drops numeric scale and loses precision on at least
 * one known row, and a value that round-tripped through a JS float would be a
 * different string that does not restore the digest. The select casts in the
 * database and keeps the string.
 *
 * ⚠ APPENDS. scripts/data/figureChanges.json already holds 344 entries from two
 * earlier milestones; this adds to them and never rewrites the file wholesale.
 *
 * Usage:
 *   node --env-file=.env scripts/captureVaFy2023AmendedFigureChanges.mjs --dry-run
 *   node --env-file=.env scripts/captureVaFy2023AmendedFigureChanges.mjs             # phase 1: old
 *   node --env-file=.env scripts/captureVaFy2023AmendedFigureChanges.mjs --record-new # phase 2: new
 */
import { writeFileSync, readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const OUT = 'scripts/data/figureChanges.json';

/**
 * The six rows, named so a reviewer can see WHICH rows without running
 * anything. ⚠ Ids rather than a query, because the query that found them is a
 * workbook diff and a ledger must not depend on a file that is not committed.
 */
export const RESTATED = [
  { id: '4cd6bb18-de66-4ba6-8d86-d39ea17836d6', who: 'Charlottesville', dataset: 'operating' },
  { id: '1345fa8f-c9ca-4970-b738-4cd43ed92407', who: 'Charlottesville', dataset: 'revenue' },
  { id: '929c3d54-4195-4ac4-8fea-1c516c79b289', who: 'Albemarle County', dataset: 'operating' },
  { id: '747e8f44-3451-4634-bb74-9864c42327d2', who: 'Albemarle County', dataset: 'revenue' },
  { id: 'd6ee0e2c-d718-409e-a847-af62d4137d37', who: 'Nelson County', dataset: 'operating' },
  { id: '57180d53-2c7d-445a-8f7c-f791d687ddf1', who: 'Nelson County', dataset: 'revenue' },
];

/** One short line per row — the reason lives in the docstring, not 6 times over. */
const WHY = 'FY2023 original -> APA amended release: joint-activity (shared corrections) '
  + 'allocation folded into Public Safety > Correction and Detention and its matching revenue. '
  + 'Notes 1.C. The amendment does not announce it.';

/**
 * ⚠⚠⚠ THREE OF THE SIX ARE ALREADY LEDGERED, AND THEIR `old` MUST NOT MOVE.
 *
 * The three REVENUE rows were ledgered by PR #321 when Exhibit B-1 landed, and
 * their `old` holds the pre-B-1 "Total LOCAL Revenue" figure. That is the value
 * the FROZEN BASELINE expects — `frozen_invariant_status` hashes
 * `coalesce(l.old_value, b.total_budget::text, '~')`, and the table comment
 * says old_value is "the value a frozen row held BEFORE an approved fix",
 * meaning before the FIRST one.
 *
 * ⭐⭐ SO A ROW RESTATED TWICE KEEPS ITS FIRST `old`. Overwriting it with
 * today's figure would hash the wrong string and break 60098de6 — a re-base
 * wearing the costume of documentation. And `frozen_figure_ledger.id` is the
 * PRIMARY KEY, so a second entry for the same row is not an option either: the
 * sync would die on the insert.
 *
 * The three OPERATING rows have never been ledgered, so they take a fresh entry
 * whose `old` is their current figure — which, for them, IS the baseline value.
 *
 * ⚠ The already-ledgered three still get their `why` extended and their `new`
 * refreshed, or the entry would describe only the first of two changes.
 */
const WHY_SECOND = ' ‖ THEN FY2023 amended: the same row is restated again by the '
  + 'joint-activity allocation above. `old` deliberately still holds the PRE-B-1 baseline '
  + 'figure — it is what the frozen digest hashes — and `new` is the post-amendment value.';

function db() {
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('SUPABASE_SERVICE_KEY is not set');
  return createClient(process.env.SUPABASE_URL || 'https://kxsdzaojfaibhuzmclfq.supabase.co', key);
}

async function figuresNow(supabase) {
  // ⚠ `total_budget::text` — cast in Postgres. See the warning above.
  const { data, error } = await supabase.schema('treasury')
    .from('budgets').select('id, total_budget::text, fiscal_year, dataset_type')
    .in('id', RESTATED.map((r) => r.id))
    .order('id');
  if (error) throw new Error(`read failed: ${error.message}`);
  if (data.length !== RESTATED.length) {
    throw new Error(`expected ${RESTATED.length} rows, got ${data.length} — an id is wrong or gone`);
  }
  for (const r of data) {
    if (r.total_budget == null) throw new Error(`${r.id} has a NULL total_budget`);
    if (r.fiscal_year !== 2023) throw new Error(`${r.id} is FY${r.fiscal_year}, not FY2023`);
  }
  return new Map(data.map((r) => [r.id, r.total_budget]));
}

export async function capture({ dryRun = false } = {}) {
  const now = await figuresNow(db());
  const existing = JSON.parse(readFileSync(OUT, 'utf8'));
  const byId = new Map(existing.map((e) => [e.id, e]));

  // ⚠ Already extended? Then --capture has run before and must not run again:
  // appending a second time is how a post-load figure gets recorded as a
  // pre-load one.
  const done = RESTATED.filter((r) => byId.get(r.id)?.why?.includes(WHY_SECOND.slice(3, 40)));
  if (done.length) {
    throw new Error(`${done.length} of these row(s) are already captured for the FY2023 `
      + 'amendment. Refusing to capture twice.');
  }

  const out = [...existing];
  let fresh = 0; let kept = 0;
  for (const r of RESTATED) {
    const prior = byId.get(r.id);
    if (prior) {
      // ⛔ `old` is NOT touched. See WHY_SECOND.
      prior.why += WHY_SECOND;
      kept += 1;
      console.log(`  ${r.who.padEnd(18)} ${r.dataset.padEnd(9)} KEEPS baseline old=${prior.old}  (live now ${now.get(r.id)})`);
    } else {
      out.push({ id: r.id, old: now.get(r.id), why: WHY });
      fresh += 1;
      console.log(`  ${r.who.padEnd(18)} ${r.dataset.padEnd(9)} NEW entry old=${now.get(r.id)}`);
    }
  }
  console.log(`\n  ${fresh} new ledger entr(y/ies), ${kept} existing entr(y/ies) annotated, 0 \`old\` values moved`);
  if (dryRun) { console.log('dry run — nothing written'); return out; }
  writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`wrote ${OUT} (now ${out.length} entr(y/ies))`);
  return out;
}

/** Phase 2 — fill in `new` from the table, after the load has run. */
export async function recordNew({ dryRun = false } = {}) {
  const now = await figuresNow(db());
  const entries = JSON.parse(readFileSync(OUT, 'utf8'));
  const mine = entries.filter((e) => now.has(e.id));
  if (mine.length !== RESTATED.length) {
    throw new Error(`${mine.length} of ${RESTATED.length} id(s) are in ${OUT} — run --capture first`);
  }
  // ⚠ A row still holding the figure it had when --capture ran means the load
  // did not touch it. Ledgering an unchanged row is dead weight that hides a
  // mistake. ⚠⚠ For the three already-ledgered rows the comparison is against
  // the PREVIOUS `new` (what was live before this load), NOT against `old` —
  // their `old` is the pre-B-1 baseline and has not equalled the stored figure
  // since #321.
  const unchanged = mine.filter((e) => now.get(e.id) === (e.new ?? e.old));
  if (unchanged.length) {
    throw new Error(`${unchanged.length} ledgered row(s) still hold their pre-load figure — the `
      + `load did not touch them: ${unchanged.map((e) => e.id).slice(0, 3).join(', ')}`);
  }
  const out = entries.map((e) => (now.has(e.id) ? { ...e, new: now.get(e.id) } : e));
  for (const r of RESTATED) {
    const e = mine.find((x) => x.id === r.id);
    const was = e.new != null ? `${e.old} (baseline) / ${e.new} (pre-load)` : e.old;
    console.log(`  ${r.who.padEnd(18)} ${r.dataset.padEnd(9)} ${was} -> ${now.get(r.id)}`);
  }
  if (dryRun) { console.log('dry run — nothing written'); return out; }
  writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`recorded ${mine.length} new value(s) in ${OUT}`);
  return out;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('captureVaFy2023AmendedFigureChanges.mjs')) {
  const dryRun = process.argv.includes('--dry-run');
  if (process.argv.includes('--record-new')) await recordNew({ dryRun });
  else await capture({ dryRun });
}
