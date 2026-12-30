import { describe, it, expect } from 'vitest';
import { UNCITED_BASELINE } from '../scripts/data/sourceUrlCoverage.mjs';
import { familyOf } from '../scripts/lib/sourceUrlProbe.mjs';

/**
 * ⚠⚠⚠ THIS FILE PINS A RATCHET, AND A RATCHET IS ONLY WORTH ITS LOWEST NUMBER.
 *
 * `judgeUncited` fails the gate when a family GROWS and shrugs when one
 * shrinks. That asymmetry is right — it is what stops the gate being red by
 * design — but it means the file this reads has exactly one failure mode that
 * nothing else can see: **a number raised quietly is a load that shipped
 * uncited rows, forgiven in advance.** The gate cannot catch that, because the
 * gate asks this file what to expect.
 *
 * So the total is pinned here. A legitimate pay-down edits one number in this
 * test alongside the number in the baseline, and the reviewer sees both.
 *
 * ⭐ MEASURED 2026-11-13 against the live fleet: `verify:source-urls --census`.
 */
describe('the uncited baseline as shipped', () => {
  const total = Object.values(UNCITED_BASELINE.families).reduce((a, b) => a + b, 0);

  it('carries 103 uncited budgets across 36 families', () => {
    // ⭐ 298/50 → 145/42 on 2026-12-16: all eight US federal families, 153
    // budgets, cited at once. See the baseline's own header — the pay-down was
    // forced by `budgets_graded_rows_need_a_source_url`, a CHECK constraint
    // that makes an audit grade unwritable without a retrievable document, so
    // the citation debt and the provenance debt turned out to be one debt.
    //
    // ⭐ 145/42 → 117/40 on 2026-12-29: both Sacramento families, 28 budgets.
    // ⚠⚠ THIS ONE IS A PAY-DOWN BEING *CLAIMED*, NOT EARNED TODAY. The rows
    // were cited before 2026-12-16 and the baseline was never lowered, so for
    // 13 days the ratchet sat 28 above the live figure — which is exactly 28
    // rows of regression it would have absorbed in silence. Verified on the
    // stored rows before editing: 14 + 14 budgets, FY2013–FY2026, 0 uncited,
    // 14 distinct URLs each (one per year, not one page repeated).
    //
    // ⭐ 117/40 → 103/36 on 2026-12-29: San Francisco 8, Prosper 6.
    // ⚠⚠ THIS NUMBER IS TRUE ONLY AFTER THE STAMP THAT FOLLOWS THE MERGE.
    // Production writes wait for merge, so while this PR is open the repo says
    // 103 and the database still holds 117. That gap is declared here rather
    // than closed by writing early to make the number true — which is the one
    // thing `feedback_writes_wait_for_merge` forbids.
    //
    // ⚠ McKinney Revenue's 5 were in this pay-down and came back out. Their
    // URLs probe clean and are already in `data_sources.base_url`; it is the
    // FIGURE that fails. See the baseline's header for the five deltas.
    expect(total).toBe(103);
    expect(Object.keys(UNCITED_BASELINE.families)).toHaveLength(36);
  });

  it('⛔ does not carry the four families 20261229120000 cited', () => {
    // 14 budgets. Re-adding one would not FAIL the gate — an observed 0
    // against a baseline of 5 is a NOTICE, not an error — so a re-load that
    // shipped these linkless again would pass in silence. That is the whole
    // reason to name them, exactly as the #389 seven are named below.
    //
    // ⚠ San Francisco is listed here, NOT among the laptop paths. Its rows
    // are a Socrata registry entry; the file used to call them laptop-path
    // debt and that was wrong. See the baseline's header.
    for (const family of [
      'Prosper ACFR',
      'Prosper Revenue',
      'San Francisco Operating Budget',
      'San Francisco Revenue Budget',
    ]) {
      expect(UNCITED_BASELINE.families[family], `${family} is cited — it may not carry debt`).toBeUndefined();
    }
  });

  it('⛔ still carries the families that are BLOCKED, not paid', () => {
    // ⚠⚠ A FAMILY LEAVING THIS TABLE MUST MEAN "CITED", NEVER "GIVEN UP ON".
    // Leonardtown and Cambridge were both surveyed on 2026-12-29 and both
    // came back unpayable — Leonardtown's host 302s every path to a homepage
    // (a control file that never existed returns the same 200 and the same
    // 176,650 bytes), and `cambridge-open-data` has no `data_sources` row at
    // all. Neither is a reason to drop the debt; both stay, with the reason
    // recorded in the baseline's header.
    expect(UNCITED_BASELINE.families['Leonardtown Operating Budget']).toBe(6);
    expect(UNCITED_BASELINE.families['cambridge-open-data']).toBe(8);
  });

  it('⛔⛔ still carries McKinney Revenue — a probed URL is not a cleared figure', () => {
    // ⚠⚠ THE ONE ENTRY HERE THAT A FUTURE PASS WILL BE TEMPTED TO CLEAR IN A
    // SINGLE LINE. These five already have their address: the same five
    // mckinneytexas.org ArchiveCenter URLs sit in `data_sources.base_url` and
    // in `scripts/processRevenuePDF.js`'s own SOURCES catalogue, all five
    // answer 200 with a real PDF, and a bogus-id control 404s. Everything a
    // citation needs is in hand.
    //
    // ⛔ It is the FIGURE that fails, and it fails in the direction a tie
    // cannot see — re-running the loader's own parser reproduces all five
    // stored totals exactly, because the stored total IS that parser's
    // output. Against McKinney's printed "Total Revenues", read by word
    // coordinates, every year is wrong: FY2021-23 and FY2025 short by
    // $3.9M-$6.1M, FY2024 HIGH by $3,686,745 because a printed subtotal was
    // loaded as a leaf. ⭐ Each year is confirmed by the NEXT year's book,
    // which restates it in its Original Budget column, and no TT total appears
    // anywhere in that chain. Citing these would point a reader at a document
    // that contradicts the number beside it. Cite them after the figure repair,
    // never before. Measured 2026-12-29; deltas in the baseline's header.
    expect(UNCITED_BASELINE.families['McKinney Revenue']).toBe(5);
  });

  it('⛔ does not carry either Sacramento family — both were paid 2026-12-29', () => {
    const sac = Object.keys(UNCITED_BASELINE.families).filter((k) => k.startsWith('Sacramento'));
    expect(sac).toEqual([]);
  });

  it('⛔ does not carry any US federal family — all eight were paid 2026-12-16', () => {
    const federal = Object.keys(UNCITED_BASELINE.families).filter((k) => k.startsWith('US Federal'));
    expect(federal).toEqual([]);
  });

  it('⛔ does not carry the four families 20261113140000 cited', () => {
    // 24,497 of 24,508 budgets across these four were cited on 2026-11-13.
    // Two of the four left nothing behind at all; the other two keep only the
    // rows whose figure the publisher does not print, which is why this
    // asserts a CEILING rather than absence for them. Re-loading any of
    // these linkless would otherwise land as a pay-down notice, not a failure.
    expect(UNCITED_BASELINE.families['Government Compensation in California (publicpay.ca.gov)'])
      .toBeUndefined();
    expect(UNCITED_BASELINE.families['MA General Fund Revenues']).toBeUndefined();
    // ⭐⭐ 1 → GONE on 2026-11-14 (20261114110000). That last row was Abington
    // FY2025, and it was never a TT defect: TT matched
    // docs/MA/GenFundExpenditures2025.xlsx to the dollar and the PUBLISHER
    // restated afterwards, moving 6,566 out of Debt Service into its own
    // column. ⚠ It could drift unseen only because it was uncited — the
    // figure tie runs over cited rows, so a restatement anywhere else in MA
    // would have failed the tie loudly instead.
    expect(UNCITED_BASELINE.families['MA General Fund Expenditures']).toBeUndefined();
    // ⭐⭐ 10 → 6 → GONE, over two migrations on 2026-11-14. None of the ten
    // was "a figure the publisher stopped printing": all were stale
    // Revenue-by-Source rows (Total Receipts, enterprise funds included)
    // sitting in a General Fund family.
    //   · 20261114090000 — four had since filed Schedule A and took the
    //     publisher's own General Fund figure and tree.
    //   · 20261114100000 — the other six have NOT filed, so instead of
    //     inventing a General Fund figure they were told the truth: scope
    //     all_funds, relabelled to "MA DLS Revenue by Source (Total
    //     Receipts)", and cited to the report they actually came from after a
    //     6/6 component-level tie. A cited row is not citation debt, so the
    //     family leaves this file entirely.
    expect(UNCITED_BASELINE.families['MA DLS General Fund Revenue by Source']).toBeUndefined();
    expect(UNCITED_BASELINE.families['MA DLS Revenue by Source (Total Receipts)']).toBeUndefined();
  });

  it('⛔ does not carry the seven families #389 cited', () => {
    // These 71 budgets were given a live link by
    // scripts/citeNonStatementSources.mjs on 2026-11-12. Re-adding one would
    // not fail the gate — an observed 0 against a baseline of 10 is a NOTICE —
    // so a re-load that shipped these registers linkless again would pass
    // silently. That is the whole reason to name them.
    for (const family of [
      'Bloomington Annual Compensation',
      'Frisco Check Register',
      'LA City Checkbook',
      'LA City Payroll',
      'McKinney Check Register',
      'McKinney Payroll Register',
      'Plano Check Register',
    ]) {
      expect(UNCITED_BASELINE.families[family], `${family} is cited — it may not carry debt`).toBeUndefined();
    }
  });

  it('⛔ carries no entry of zero — a zero is a pay-down nobody recorded', () => {
    // A family at 0 reads as debt that does not exist, and it is the shape a
    // paid-down family takes when the baseline edit was forgotten.
    for (const [family, count] of Object.entries(UNCITED_BASELINE.families)) {
      expect(Number.isInteger(count), `${family} count ${count}`).toBe(true);
      expect(count, `${family} carries no uncited budgets`).toBeGreaterThan(0);
    }
  });

  it('⚠ keys every entry by a FAMILY, never by a raw data_source', () => {
    // `familyOf` strips the town prefix and the fiscal year, so a key pasted
    // straight out of the database — "Plano Check Register FY2026" — can never
    // match anything the census produces. It would sit here forever as debt
    // that cannot be paid, while the real family came back as `appeared`.
    for (const family of Object.keys(UNCITED_BASELINE.families)) {
      expect(familyOf(family), `${family} is not in its own family`).toBe(family);
    }
  });
});
