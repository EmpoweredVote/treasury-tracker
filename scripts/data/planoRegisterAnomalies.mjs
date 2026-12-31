/**
 * Plano, TX check registers — the anomaly register.
 *
 * NO SHEBANG — see scripts/lib/budgetAxes.mjs.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * THE MILLEDGEVILLE RULE
 * ══════════════════════════════════════════════════════════════════════════
 *
 * Chris, 2026-08-29: *"It is not our job to hide bad data"* — reflect what is
 * ACCURATE, and flag what looks inconsistent, saying why.
 *
 * ── ⚠⚠⚠ THIS FILE IS NOT YET READER-FACING, AND MUST NOT BE PROMOTED ───────
 *
 * `src/data/figureFlags.ts` requires that a claim about a government's figures
 * be reached INDEPENDENTLY — separate agents, neutral prompts, neither shown
 * the other's work, approached from different directions — before a reader is
 * told it. The entry below is a SINGLE-ANALYST OBSERVATION, measured
 * 2026-12-31. It stays here, marked as such, until that bar is met, and it is
 * DELIBERATELY ABSENT from the register list in `tests/figureFlags.test.ts`
 * for the same reason `friscoRegisterAnomalies.mjs` is.
 *
 * ⚠ The arithmetic is not in doubt; the INTERPRETATION is what needs a second
 * pair of eyes. Following Frisco's line exactly:
 *
 *   FACT ABOUT THE FILE   29 rows in FY2021 whose description begins `RCRD`,
 *                         `RCD` or `RECORD`, all in funds named `… CLEARING`,
 *                         `Custodial` or PID, all with no vendor, totalling
 *                         $499,041,193.47.
 *
 *   ⚠ INFERENCE          "Therefore they are not payments, and the figure a
 *                         reader should compare to other years is
 *                         $350,345,476.48." THAT is what would reach a reader,
 *                         and THAT is what is not yet corroborated.
 *
 * ⚠⚠ AND THE REMAINDER IS A CONTROL, NOT A TIE-OUT. $350,345,476.48 has NOT
 * been matched to any figure Plano itself publishes. It is supported only by
 * sitting between the neighbouring years, which is evidence that the 29 rows
 * are anomalous — not evidence that removing exactly those 29 lands on the
 * right number. A tie-out to Plano's own ACFR or budget document is the
 * missing piece, and is the first thing a corroborating pass should attempt.
 *
 * ── ⚠ NOTHING CURRENTLY FLAGS THIS YEAR ────────────────────────────────────
 *
 * Measured 2026-12-31, all three automated routes miss it, for structural
 * reasons rather than by accident:
 *
 *   `bondFinancedRevenueFlag`      scoped to `dataSource: "CA State Controller
 *                                  - Revenues"` only — a California rule.
 *   `fiscalPeriodDistortionFlag`   measures MONTHS. Plano FY2021 is a full
 *   `absentMonthFlag`              twelve (2020-10-01 → 2021-09-30, 131
 *                                  distinct payment days), so both pass it.
 *
 * So the year is published at $849,386,669.95 with no banner of any kind. That
 * is the reason this file exists today rather than when the corroboration
 * finishes.
 */

/** @type {Array<Record<string, unknown>>} */
export const PLANO_REGISTER_ANOMALIES = [
  {
    key: 'plano-tx-fy2021-clearing-fund-journal-entries',
    municipality: 'Plano',
    state: 'TX',
    fiscalYears: [2021],
    dataset: 'transactions',
    loaded: true,

    /**
     * ⚠ TT publishes the register exactly as Plano issued it. Nothing is
     * excluded, capped or corrected by this entry — it records what was
     * measured so the finding is not held only in a session transcript.
     */
    disposition: 'loaded-as-published',
    severity: 'publisher-export-artifact',

    what:
      "Plano's FY2021 check register contains 29 rows that do not describe a payment to "
      + 'a payee. Each one begins `RCRD`, `RCD` or `RECORD`, carries no vendor, and sits in '
      + 'a fund named `… CLEARING`, `Custodial` or a PID fund. They read as journal entries '
      + 'recording bond proceeds and land transactions, and several of them record the same '
      + 'sum on the same day in more than one fund — which is what a clearing entry does. '
      + 'They total $499,041,193.47 against a published year of $849,386,669.95.',

    magnitude: [
      'TT publishes $849,386,669.95 for FY2021, from 28,007 rows. The 29 rows are '
        + '$499,041,193.47 of that, or 58.8%.',
      'Excluding them would give $350,345,476.48 — ⚠ a control, NOT a tie-out to any '
        + 'figure Plano publishes. See the file header.',
      'The neighbouring years, as TT publishes them: FY2019 $461.5M (59,836 rows), '
        + 'FY2020 $424.7M (41,303 rows), FY2022 $340.3M (28,213 rows), FY2023 $400.4M '
        + '(28,953 rows). FY2021 as published is 2.0x FY2020 and 2.5x FY2022 while '
        + 'carrying FEWER rows than either neighbour — the gap is amount, not volume.',
      'Largest single repeated entry: `RCRD \'21 MUN DRNG/REF BONDS` at $40,000,000, '
        + 'FOUR times on one day, across the funds `MUNICIPALDRAINAGECIP`, `2021 MUN DR '
        + 'REV BD CLEARING` and `DRAINAGEDEBTSERVICE`, plus a fifth row of $40,590,000. '
        + 'TT therefore publishes roughly $166.7M for what the file itself describes as '
        + 'one 2021 Municipal Drainage bond issue.',
      'Also `RCD TIRZ#4 REV STREAM` $38,500,000 three times (TRUST, ORIX and SALE), '
        + '`RECORD 2021 WS REV BONDS` $12,500,000 three times, and $801,039.02 three '
        + 'times.',
    ],

    verifiedBecause: [
      '⭐ THE CONTROL IS THE SAME FILE FAMILY, NOT A DIFFERENT CITY. Every other Plano '
        + 'register year contains between ZERO and FOUR rows matching the same '
        + '`RCRD`/`RCD`/`RECORD` pattern, totalling under $7M in every case — the largest '
        + 'is FY2024 at $6.63M across 2 rows, and FY2025 and FY2026 contain NONE. So the '
        + 'pattern exists in the publisher\'s own output at a steady low level, and FY2021 '
        + 'is ~75x the worst other year by amount.',
      'Each of the 29 rows carries NO vendor. In the same file, rows that record a '
        + 'payment name a payee.',
      'The repeats are same-day and same-amount across DIFFERENT funds whose names '
        + 'describe the two sides of one movement (`… CIP`, `… REV BD CLEARING`, '
        + '`… DEBTSERVICE`), rather than scattered through the year as genuinely repeated '
        + 'payments would be.',
      '⚠ The $40,590,000 par figure cited above is read from the file ITSELF (the fifth '
        + 'row), not from an independent bond document. It has NOT been checked against '
        + 'an official statement, EMMA, or Plano\'s own debt schedule.',
    ],

    benignExplanations: [
      'A city CAN legitimately disburse bond proceeds through a clearing fund, and some '
        + 'of these movements may correspond to real transfers of cash that the city '
        + 'would itself count. The entry does not assert that no money moved.',
      'Plano publishes the register as a payment list and does not mark which rows are '
        + 'journal entries, so TT loading them is a faithful transcription of what was '
        + 'issued — the inflation is in how the file is read, not in the loading.',
      '⚠⚠ "RCRD" is not a documented code. Reading it as "record" is the obvious '
        + 'interpretation and is consistent with every fund name beside it, and it is '
        + 'still a READING of an abbreviation the publisher never defines. A corroborating '
        + 'pass should establish the meaning from Plano, its ACFR, or the report '
        + 'generator — not from the string.',
    ],

    supportingContext:
      'Plano\'s FY2021 covers 2020-10-01 to 2021-09-30 — a full twelve months across 131 '
      + 'distinct payment days — which is why the fiscal-period rules, which measure '
      + 'months, do not reach it. The register generator at '
      + '`checkregister.plano.gov/ReportExport.aspx` is live and serves CSV, so the file '
      + 'can be re-pulled for a corroborating pass without contacting the city.',

    corroboration:
      '⛔ NOT YET CORROBORATED. Single analyst, 2026-12-31, working from the stored rows '
      + 'in `treasury.transactions` rather than from a fresh pull of Plano\'s file. Two '
      + 'things must happen before any part of this reaches a reader: (1) an independent '
      + 'pass from the RAW register file, not shown this entry, reaching the same 29 rows; '
      + 'and (2) a tie-out of the remainder to a figure Plano itself publishes. Until '
      + 'both land, this entry is for maintainers only and MUST NOT be added to '
      + '`src/data/figureFlags.ts` or to the register list in `tests/figureFlags.test.ts`.',
  },
];

export default PLANO_REGISTER_ANOMALIES;
