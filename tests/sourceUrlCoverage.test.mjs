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

  it('carries 98 uncited budgets across 35 families', () => {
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
    // ⚠ McKinney Revenue's 5 were in this pay-down and came back out, because
    // their URLs probed clean while the FIGURE was wrong.
    //
    // ⭐ 103/36 → 98/35 on 2026-12-30: McKinney Revenue 5, after PR #522
    // repaired all five figures and the reader that produced them. The repair
    // was APPLIED to production before the citation was written, and the
    // citing migration fences on the repaired totals rather than assuming it.
    //
    // ⭐ 98/35 → 96/33 on 2026-12-31: Allen ACFR 1, Allen Revenue 1, after PR
    // #539 cited both rows AND corrected the FY2026 revenue figure the cited
    // document contradicted. ⚠ UNLIKE the 103/36 step above, this one is TRUE
    // AS WRITTEN: #539 was merged and APPLIED before this line changed, and
    // the live census was read back afterwards — 33 families, 96 budgets,
    // key-for-key identical to the table in sourceUrlCoverage.mjs.
    //
    // ⚠⚠ THE SAME READ-BACK EXPOSED A KEY THAT HAD NEVER MATCHED ANYTHING.
    // The ArcGIS LA County salaries family is stored as `ArcGIS: https://…`
    // WITH a space; the baseline wrote `ArcGIS:https://…` without one. So it
    // held 4 budgets of credit nobody could claim while the real family was
    // reported as `never seen before` — a regression that did not exist. The
    // count did not move; only the key was wrong.
    expect(total).toBe(96);
    expect(Object.keys(UNCITED_BASELINE.families)).toHaveLength(33);
  });

  /**
   * ⛔⛔ A KEY THAT MATCHES NOTHING FAILS IN BOTH DIRECTIONS AT ONCE, AND THE
   * TOTAL CANNOT SEE IT.
   *
   * `"ArcGIS:https://…"` sat in this table carrying 4 budgets. The stored
   * `data_source` is `"ArcGIS: https://…"`, with a space. The count was right,
   * the family count was right, the total was right — and the entry still
   * matched no budget in production, so it held 4 budgets of credit nobody
   * could claim AND made the live family report as `never seen before`, which
   * is the gate's word for a regression.
   *
   * ⚠ The assertions above cannot catch this: mis-spelling a key changes
   * neither the total nor the number of families. Mutation-tested 2026-12-31 —
   * reverting the key escaped every other test in this file.
   */
  it('⚠⚠ a family key that embeds a URL keeps the space after the prefix', () => {
    const keys = Object.keys(UNCITED_BASELINE.families);
    const withUrls = keys.filter((k) => k.includes('://'));
    // ⚠ POSITIVE CONTROL — this rule is vacuous if no key embeds a URL.
    expect(withUrls.length).toBeGreaterThan(0);
    for (const k of withUrls) {
      expect(k, `"${k}" glues its prefix to the scheme — it will match no data_source`)
        .toMatch(/^[^:]+: https?:\/\//);
    }
  });

  it('⚠ pins the one key this defect was found on', () => {
    // Read from treasury.budgets on 2026-12-31: one group, 4 budgets, 0 cited.
    expect(UNCITED_BASELINE.families).toHaveProperty(
      'ArcGIS: https://services.arcgis.com/RmCCgQtiZLDCtblq/arcgis/rest/services/LA_County_Employee_Salaries/FeatureServer/0',
      4,
    );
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

  it('⛔ does not carry McKinney Revenue — the figure was repaired FIRST', () => {
    // ⚠⚠ THIS TEST USED TO ASSERT THE OPPOSITE, AND THE REVERSAL IS THE POINT.
    // From 2026-12-29 it pinned this family at 5 and said "cite them after the
    // figure repair, never before". That condition is now satisfied, so the
    // pin is retired rather than worked around — but ONLY because the repair
    // landed, not because the pin was inconvenient.
    //
    // ⛔ The five URLs were never the problem. They sat in
    // `data_sources.base_url` and in `scripts/processRevenuePDF.js`'s own
    // SOURCES catalogue the whole time, all five answered with a real PDF, and
    // a bogus-id control 404'd. Everything a citation needs was in hand on day
    // one, which is exactly why this was dangerous: it looked like a one-line
    // job. It was the FIGURE that failed, in the direction a tie cannot see —
    // re-running the loader's own parser reproduced all five stored totals
    // exactly, because the stored total WAS that parser's output.
    //
    // ⭐ What actually cleared it: PR #522 replaced the `pdftotext` reader
    // (whose text layer binds money to the PRECEDING printed row, so a parser
    // patch was impossible) with a coordinate reader gated on the publisher's
    // own three-way cross-foot, re-derived all five years, and repaired them in
    // place. Then 20261230140000_cite_mckinney_revenue.sql cited them behind a
    // fence that asserts each row's total_budget equals its REPAIRED value, so
    // the ordering this test used to enforce by hand is now enforced by the
    // migration itself.
    expect(UNCITED_BASELINE.families['McKinney Revenue']).toBeUndefined();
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
