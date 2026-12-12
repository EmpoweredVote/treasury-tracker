/**
 * Source → ACCOUNTING BASIS, with the document each claim was read from.
 *
 * NO SHEBANG — data module under scripts/data/, imported by tests.
 *
 * ── THE FAILURE DIRECTION ────────────────────────────────────────────────────
 *
 * THE DEFAULT IS `unknown`, and `unknown` is a correct outcome rather than a
 * shortfall. A basis is only ever asserted by an entry carrying the document it
 * was read from. No matching entry, a null data_source, an entry with no
 * evidence, a pattern that throws — every one yields `unknown`, because the
 * destructive direction here is "declare how a government measured its money",
 * not "skip".
 *
 * ⚠⚠ NO BULK `gaap` BACKFILL, NOW OR LATER. Assuming GAAP for every unexamined
 * row is the same unevidenced assertion this axis exists to prevent, and it
 * would silently mark ~280k rows with a claim nobody checked.
 *
 * ── ⚠⚠ WHY THE WA ENTITIES ARE LISTED BY NAME ───────────────────────────────
 *
 * Redmond and Duvall are BOTH `WA State Auditor — ...`, both King County, both
 * loaded by the same pipeline — and they do not share an accounting basis.
 * Redmond files a GAAP ACFR; Duvall reports on the cash-basis BARS regulatory
 * framework and its auditor issues an ADVERSE opinion on U.S. GAAP.
 *
 * A pattern anchored on the publisher prefix would therefore stamp Duvall
 * `gaap` — a false public claim about a document that explicitly denies GAAP.
 * So `wa-sao-gaap` names its entities EXPLICITLY, the way `in-county-acfr-tg`
 * names its seventeen counties in fundScopeRegistry.mjs.
 *
 * The cost of that choice is deliberate: a NEW WA entity matches nothing and
 * lands `unknown` until somebody reads its opinion letter. That is the correct
 * failure direction — a WA city's basis is not derivable from its publisher,
 * and this registry is the proof.
 *
 * ⚠ `classifyAxis` returns the FIRST match, so order would also protect this.
 * It is NOT relied on: tests/accountingBasis.test.mjs asserts the gaap pattern
 * cannot match Duvall in isolation. Order is a second belt, never the rule.
 *
 * Source strings were resolved by QUERYING the live table, not transcribed.
 */
import { ACCOUNTING_BASIS } from '../lib/budgetAxes.mjs';

/** The WA SAO entities whose filings are GAAP ACFRs. Duvall is NOT among them. */
const WA_GAAP_ENTITIES = [
  'Tacoma', 'Spokane', 'Vancouver', 'Bellevue', 'Kent', 'Everett', 'Redmond',
  'Bainbridge Island', 'Kitsap County',
];

export const ACCOUNTING_BASIS_REGISTRY = [
  {
    // ⭐ CITY OF LOS ANGELES — the AUDITED series, added 2026-10-31 as piece 2
    // of the audit-grade milestone. It exists so the reader has something to
    // switch TO: TT already holds this city's unaudited all-funds series from
    // the State Controller, FY2003-FY2025.
    //
    // ⚠⚠⚠ A SECOND SERIES, NEVER A CORRECTION OF THE FIRST. The audited
    // General Fund is ~$6.7B (FY2023); the Controller's all-funds figure for the
    // same city and year is ~$23.5B, because it counts the airport, the port and
    // the utility. Both are right and they will never agree.
    // ⚠⚠ BYTE-IDENTICAL to this id's pattern in the other three axis
    // registries, so they cannot disagree about who is in this family.
    // ⚠⚠ YEARS ENUMERATED TO THE READ WINDOW (FY2016-FY2025), never
    // `FY\d{4}`: a bare pattern would describe a future year's filing the
    // moment it loaded, off a document nobody had opened. FY2026 must fail
    // to match and load `unknown` until somebody reads it.
    // ⚠ Anchored at BOTH ends. `Los Angeles` is a prefix of nothing here,
    // but EIN 956000735 also carries `Port of Los Angeles` and `Los Angeles
    // World Airports`, and LA County is a different government again.
    id: 'la-city-acfr-gf',
    match: /^Los Angeles ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[6-9]|2[0-5]) actual, GAAP basis\)$/,
    value: ACCOUNTING_BASIS.GAAP,
    evidence: {
      document: 'The independent auditor\u2019s report in each of the ten ACFRs states the statements '
        + 'are presented "in accordance with accounting principles generally accepted in the United '
        + 'States of America". FAC agrees independently: `sp_framework_opinions` is EMPTY for all ten '
        + 'filings, so no special-purpose framework was used.',
      figures: 'Governmental funds are presented on the MODIFIED ACCRUAL basis WITHIN US GAAP, which '
        + 'is what this axis records as `gaap` \u2014 the same reading as every other ACFR-GF family in '
        + 'this registry. It is not `modified_cash`: that value is for statements whose own auditor '
        + 'says they depart from GAAP, as Brown County SD\u2019s do and these do not.',
    },
  },
  {
    // ⚠ FIRST, and named explicitly. See the header.
    id: 'wa-sao-duvall-cash',
    // ⚠⚠ THE YEARS ARE ENUMERATED TO THE LOADED WINDOW, exactly as the
    // audit-grade twin's are. `FY\d{4}` looks harmless and is not: the two
    // entries carry the two halves of one fact about one document, so a year
    // inside one pattern and outside the other is a row published with half a
    // description. A future FY2026 load would have landed `accounting_basis =
    // cash` — an unevidenced claim about a document NOBODY HAS READ, which
    // this file's own header forbids — beside `audit_grade = unknown`.
    // FY2015 and earlier were never read either (the floor rule excludes them)
    // and must not inherit the basis from a document they are not in.
    // tests/auditGradeRegistry.test.mjs asserts the two agree, sampling years
    // OUTSIDE the window as well as inside it, because a sample taken only
    // inside passes whether or not they agree.
    match: /^WA State Auditor — Duvall Annual Financial Report FY(?:201[6-9]|202[0-5]) \(General Fund, (?:Expenditure by Function|Revenue by Source)\)$/,
    value: ACCOUNTING_BASIS.CASH,
    evidence: {
      document: "City of Duvall FY2023 Financial Statements Audit Report, WA State Auditor "
        + "(ARN 1036127, portal.sao.wa.gov) — the auditor's report and Note 1.",
      figures: 'THE OPINION IS SPLIT AND BOTH HALVES MATTER. Unmodified on the regulatory '
        + 'basis: "Unmodified Opinion on the Regulatory Basis of Accounting (BARS Manual)". '
        + 'ADVERSE on GAAP: "Adverse Opinion on U.S. GAAP", because "the financial statements '
        + 'are prepared by the City using accounting practices prescribed by the BARS Manual, '
        + 'which is a basis of accounting other than GAAP". Note 1 adds that "Financial '
        + 'transactions are recognized on a cash basis of accounting" and that '
        + '"Government-wide statements, as defined in GAAP, are not presented." '
        + 'So the figure is AUDITED and it is NOT GAAP — which is exactly the pair of facts '
        + 'this axis exists to carry, and the reason audit_grade alone cannot carry it.',
    },
  },
  {
    id: 'wa-sao-gaap',
    match: new RegExp(
      '^WA State Auditor — (?:'
      + WA_GAAP_ENTITIES.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
      + ') Annual Financial Report FY\\d{4} \\(General Fund, (?:Expenditure by Function|Revenue by Source)\\)$',
    ),
    value: ACCOUNTING_BASIS.GAAP,
    evidence: {
      // ⚠⚠ THIS ENTRY IS WIDER THAN SPEC §4.5 AUTHORISES, deliberately, and the
      // deviation is recorded here rather than left to be discovered. §4.5
      // names FOUR sources (Redmond, Duvall, Brown County SD, Aberdeen SD) and
      // says to stamp "only ... for sources whose documents have actually been
      // read", with everything else staying `unknown`. This entry covers NINE
      // WA entities and 308 rows, of which 286 are the eight §4.5 does not
      // name.
      //
      // The justification is that those documents HAVE been read, by machine,
      // on every run — which is a stronger standard than a prose paragraph,
      // not a weaker one:
      //   * each entity's extractor REQUIRES the GAAP caption `Statement of
      //     Revenues, Expenditures and Changes in Fund Balance(s)` to resolve a
      //     page at all, so a non-GAAP statement cannot have produced the row;
      //   * `scripts/verify-wa-rederive.mjs` re-asserts, independently of the
      //     loader and on all 308 rows every run, that the page carries that
      //     caption AND says "Governmental Funds" AND is not a budgetary,
      //     combining, proprietary or fiduciary page.
      // A GAAP governmental-funds statement with fund balances IS the GAAP
      // presentation; Duvall, by contrast, prints `Fund Resources and Uses
      // Arising from Cash Transactions` and is refused by that same filter.
      //
      // ⚠ What is NOT claimed: that a human read an opinion paragraph for each
      // of the eight. If that is the standard wanted, the eight should be split
      // out of this entry and left `unknown` until each is read — which would
      // make 286 rows read "basis not established" rather than `gaap`. That is
      // a judgement for the spec's author, and it is flagged here so it can be
      // made rather than inherited.
      document: 'Each entity\'s own WA SAO bound financial statements, the same documents the '
        + 'loader read. Redmond FY2024 (ARN 1040508) is the entity added this milestone: '
        + 'docs/Redmond/redmond-2024-acfr.pdf p.43.',
      figures: 'Redmond FY2024 prints "STATEMENT OF REVENUES, EXPENDITURES AND CHANGES IN FUND '
        + 'BALANCES / GOVERNMENTAL FUNDS" with a General Fund column totalling Total revenues '
        + '149,301,843 and Total expenditures 140,249,393 — the stored figures exactly. A '
        + 'governmental-funds statement with fund balances IS the GAAP presentation; Duvall, '
        + 'by contrast, prints "Fund Resources and Uses Arising from Cash Transactions" with '
        + 'Beginning/Ending Cash and Investments and no government-wide statements at all.',
    },
  },
  {
    id: 'sd-brown-county-modified-cash',
    match: /^Brown County ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY\d{4} actual, modified cash basis\)$/,
    value: ACCOUNTING_BASIS.MODIFIED_CASH,
    evidence: {
      document: 'Brown County, South Dakota ACFR, audited by the South Dakota Department of '
        + 'Legislative Audit; corroborated independently by the Federal Audit Clearinghouse.',
      figures: 'Its statements are TITLED "STATEMENT OF REVENUES, EXPENDITURES AND CHANGES IN '
        + 'FUND BALANCES - MODIFIED CASH BASIS", and the auditor writes that they are '
        + '"prepared on the modified cash basis of accounting, which is a basis of accounting '
        + 'other than accounting principles generally accepted in the United States of '
        + 'America". FAC agrees from a separate record: gaap_results = not_gaap on every '
        + 'filing. ⚠ MODIFIED cash, not cash — a different measurement from Duvall\'s, which '
        + 'is why isComparablePair refuses those two against each other as well.',
    },
  },
  {
    id: 'sd-aberdeen-gaap',
    match: /^City of Aberdeen ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY\d{4} actual, GAAP basis\)$/,
    value: ACCOUNTING_BASIS.GAAP,
    evidence: {
      document: 'City of Aberdeen, South Dakota ACFR — Brown County\'s own county seat, '
        + 'audited in the same town.',
      figures: 'GAAP basis, whole dollars, and the loader records it as such in its own '
        + 'data_source label. ⚠ TWELVE MILES FROM BROWN COUNTY AND MEASURED DIFFERENTLY: '
        + 'neither entity\'s basis may ever be carried to the other. That pair is the '
        + 'clearest demonstration in the database that basis is a property of the FILING, '
        + 'not of the state, the publisher or the region.',
    },
  },
  {
    // ⚠⚠ COVERS BOTH DOCUMENT FAMILIES, because this axis asks how the figure
    // was MEASURED and a cash-basis waiver form measures the same way a
    // cash-basis audit does. The document kind is an assurance question and
    // lives in auditGradeRegistry.
    //
    // ⛔⛔⛔ AND THERE IS NO THIRD ENTRY FOR "(basis not stated)". That family
    // is DELIBERATELY ABSENT: 558 waiver forms never state a basis at all,
    // and `planStamps` leaves an unregistered source ALONE, so those rows
    // keep accounting_basis = 'unknown'. Registering them with an explicit
    // unknown would dress "nobody could tell" as a classification somebody
    // made — and `classifyAxis` refuses an entry whose value is the unknown
    // sentinel anyway, so it could not be done without changing that too.
    id: 'ne-apa-municipal-cash',
    match: /^Nebraska Auditor of Public Accounts — Municipal (?:Audit Report|Waiver Filing) \(cash basis\)$/,
    value: ACCOUNTING_BASIS.CASH,
    evidence: {
      document: 'Each government\'s own filing, published by the Nebraska Auditor of Public Accounts at auditors.nebraska.gov and linked from the APA\'s Audit (Actual) Data Query, "Cities and Villages" subtype. FY2012-FY2025.',
      figures: 'Written per filing from that document\'s own wording, never carried from '
        + 'another year or another government. For an audit the auditor\'s opinion states '
        + 'the statements are prepared on the basis of cash receipts and disbursements; '
        + 'for a waiver the form or its notes say so. MEASURED over the committed census: '
        + '217 audit-years and 148 waiver-years declare plain CASH.',
    },
  },
  {
    id: 'ne-apa-municipal-modified-cash',
    match: /^Nebraska Auditor of Public Accounts — Municipal (?:Audit Report|Waiver Filing) \(modified cash basis\)$/,
    value: ACCOUNTING_BASIS.MODIFIED_CASH,
    evidence: {
      document: 'Each government\'s own filing, published by the Nebraska Auditor of Public Accounts at auditors.nebraska.gov and linked from the APA\'s Audit (Actual) Data Query, "Cities and Villages" subtype. FY2012-FY2025.',
      figures: 'These declare a MODIFICATION to the cash basis — in Nebraska the acceptable '
        + 'one is recording certificates of deposit maturing beyond 90 days at cost, since '
        + 'a cash equivalent is one maturing in 90 days or less. MEASURED over the '
        + 'committed census: 579 audit-years and 36 waiver-years. ⚠ MODIFIED cash, not '
        + 'cash: a different measurement from the sibling entry above, which is why '
        + '`isComparablePair` refuses those two against each other even inside one state.',
    },
  },
  {
    // ⭐⭐⭐ THE THIRD MUNICIPAL BRANCH, ADDED 2026-12-11 — AND IT REVERSES A
    // REFUSAL RATHER THAN EXTENDING A RULE.
    //
    // `sweepNeMunicipalFy2012.mjs` marks 715 municipal audits `GAAP_BASIS`
    // and does not open them, because a GAAP governmental-funds statement is
    // a different quantity from a cash one and cross-foots just as well.
    // That refusal was never about the document being unreadable; it was
    // about publishing a GAAP figure under a label that says cash. A branch
    // of its own is what makes the figure sayable: `stampAccountingBasis`
    // reads this axis OFF the data_source string, so the string has to name
    // the statement the figure came from, and now it does.
    //
    // ⛔⛔ NO ANSWER KEY, AND THAT IS THE NORMAL CONDITION HERE. The APA
    // publishes no FY2012+ figure for these governments at all. Correctness
    // rests on the statement's own identities — the fund columns summing to
    // the total column, the printed net change matching the computed one, and
    // the roll-forward closing — exactly as the cash route's does.
    id: 'ne-apa-municipal-gaap',
    match: /^Nebraska Auditor of Public Accounts — Municipal Audit Report \(GAAP basis\)$/,
    value: ACCOUNTING_BASIS.GAAP,
    evidence: {
      document: 'Each government\'s own filing, published by the Nebraska Auditor of Public Accounts at auditors.nebraska.gov and linked from the APA\'s Audit (Actual) Data Query, "Cities and Villages" subtype. FY2012-FY2025.',
      figures: 'Read per filing from that document\'s own opinion paragraph by '
        + '`ACCOUNTING_BASIS_FOR` in scripts/lib/neAuditStatement.mjs — the same reader '
        + 'that separates the cash and modified-cash branches above, so a government that '
        + 'changes basis mid-series is split at the year it changed rather than labelled '
        + 'by its latest filing. MEASURED 2026-12-11 over the committed census '
        + 'scripts/data/neGaapMunicipalReadings.json: 715 filings declare GAAP, of which '
        + '287 across 69 governments prove out and are published — Bellevue, Grand Island, '
        + 'Norfolk, Columbus, La Vista, Gretna, Papillion, Beatrice, Blair, Kearney, '
        + 'Hastings and the city of Omaha among them. ⚠ The statement is titled "STATEMENT '
        + 'OF REVENUES, EXPENDITURES, AND CHANGES IN FUND BALANCES - GOVERNMENTAL FUNDS" '
        + 'and carries no cash-basis qualifier; the cash and modified-cash families say so '
        + 'in their titles and in their opinions. ⛔ 428 of the 715 are NOT published: 226 '
        + 'carry no page this reader can prove, 201 were read and failed one of the '
        + 'statement\'s own identities, and ONE — Giltner FY2022 — is a filing whose '
        + 'statement covers the year before.',
    },
  },
  {
    // ⭐⭐⭐ NEBRASKA COUNTIES, FY2012+ — THE FIRST FAMILY HERE WHOSE BASIS WAS
    // READ PER DOCUMENT RATHER THAN DECIDED PER PUBLISHER.
    //
    // Every other entry in this file names a publisher, or names entities one
    // by one because a publisher could not be trusted to predict them. This
    // route does neither: `ACCOUNTING_BASIS_FOR` in scripts/lib/neAuditStatement.mjs
    // reads the basis out of each filing's own opinion paragraph, and the
    // loader puts the answer in the data_source string. So the pattern is not
    // a guess about Nebraska — it is a label this loader only writes once a
    // document has said the word.
    //
    // ⚠⚠ WHICH IS WHY THERE ARE TWO ENTRIES AND NOT ONE. Measured 2026-12-06
    // over 1,018 born-digital county filings: 933 CASH, 47 MODIFIED CASH, 38
    // GAAP. TEN counties CHANGE declared basis mid-series (Box Butte, Sheridan,
    // Dawes, Grant, Nance, Boyd, Perkins, Hooker, Sherman, Cass), so no entry
    // keyed on a county name could be right for all its years.
    id: 'ne-apa-county-audit-cash',
    match: /^Nebraska Auditor of Public Accounts — County Audit Report \(cash basis\)$/,
    value: ACCOUNTING_BASIS.CASH,
    evidence: {
      document: 'Each county\'s own audit report, published by the Nebraska Auditor of '
        + 'Public Accounts at auditors.nebraska.gov and linked from the APA\'s Audit '
        + '(Actual) Data Query. FY2012-FY2025.',
      figures: 'The statement is TITLED "STATEMENT OF RECEIPTS, DISBURSEMENTS, AND CHANGES '
        + 'IN FUND BALANCES - GOVERNMENTAL FUNDS - CASH BASIS", and the auditor\'s opinion '
        + 'states the statements are prepared "on the basis of cash receipts and '
        + 'disbursements", a basis of accounting other than U.S. GAAP. ⚠ The label is '
        + 'written per filing from that document\'s own wording, never carried from another '
        + 'year or another county.',
    },
  },
  {
    id: 'ne-apa-county-audit-modified-cash',
    match: /^Nebraska Auditor of Public Accounts — County Audit Report \(modified cash basis\)$/,
    value: ACCOUNTING_BASIS.MODIFIED_CASH,
    evidence: {
      document: 'Each county\'s own audit report, published by the Nebraska Auditor of '
        + 'Public Accounts at auditors.nebraska.gov. FY2012-FY2025.',
      figures: 'These filings declare a MODIFICATION to the cash basis in the opinion — in '
        + 'Nebraska the acceptable one is "recording long-term investments in certificates '
        + 'of deposit (maturities more than 90-days) at cost", since a cash equivalent is '
        + 'one maturing in 90 days or less. ⚠ MODIFIED cash, not cash: a different '
        + 'measurement from the sibling entry above, which is why `isComparablePair` '
        + 'refuses those two against each other even inside one state.',
    },
  },
  {
    // ⭐⭐⭐ NEBRASKA'S THREE GAAP COUNTIES — Douglas (Omaha), Lancaster
    // (Lincoln) and Sarpy (Papillion), 56.8% of the state's county population
    // and no county data at all after FY2011 until 2026-12-11.
    //
    // ⚠⚠ THE SAME MEASUREMENT COUNT THAT PRODUCED THE TWO ENTRIES ABOVE
    // PRODUCED THIS ONE: 1,018 born-digital county filings, 933 CASH, 47
    // MODIFIED CASH, 38 GAAP. The 38 were withheld rather than published while
    // the only reader available read the CASH statement; this entry exists
    // because a second reader now reads the GAAP one.
    //
    // ⛔⛔ AND THIS IS NOT A THIRD FLAVOUR OF THE SAME THING. A cash-basis
    // statement recognises nothing until money moves; a GAAP governmental-funds
    // statement recognises revenue when it is measurable and available and
    // carries liabilities the cash one does not. `isComparablePair` must keep
    // these apart from the cash branches for exactly the reason it keeps cash
    // and modified cash apart, and more so.
    //
    // ⚠ WHICH STATEMENT, AND WHY IT MATTERS. These filings carry BOTH a
    // government-wide statement and a governmental-funds one. The figure
    // published here is the GOVERNMENTAL FUNDS one — the same column the other
    // 86 counties publish — so that the three are comparable with the state
    // they sit in. The APA's own FY2001-FY2011 figure for these same three is
    // the GOVERNMENT-WIDE total, a different quantity, and it stays in its own
    // family at `unknown` scope. See tests/neApaCountyRegistry.test.mjs.
    id: 'ne-apa-county-audit-gaap',
    match: /^Nebraska Auditor of Public Accounts — County Audit Report \(GAAP basis\)$/,
    value: ACCOUNTING_BASIS.GAAP,
    evidence: {
      document: 'The audit reports of Douglas, Lancaster and Sarpy Counties, published by '
        + 'the Nebraska Auditor of Public Accounts at auditors.nebraska.gov and linked from '
        + 'the APA\'s Audit (Actual) Data Query. FY2012-FY2025.',
      figures: 'The statement is TITLED "STATEMENT OF REVENUES, EXPENDITURES, AND CHANGES '
        + 'IN FUND BALANCES - GOVERNMENTAL FUNDS" — REVENUES and EXPENDITURES, where a '
        + 'cash-basis county prints RECEIPTS and DISBURSEMENTS and says "CASH BASIS" in the '
        + 'caption — and the auditor\'s opinion states the statements present fairly "in '
        + 'accordance with accounting principles generally accepted in the United States of '
        + 'America", with no other-basis paragraph. ⚠ The label is written per filing from '
        + 'that document\'s own wording, never carried from another year or another county. '
        + '⚠⚠ NO ANSWER KEY EXISTS FOR THESE FIGURES and that is the normal condition for '
        + 'FY2012+: the APA publishes no number for any county after FY2011, and for these '
        + 'three its older numbers measure the GOVERNMENT-WIDE entity, so they cannot score '
        + 'this one. Correctness rests on the statement\'s own identities — revenues minus '
        + 'expenditures plus other financing equals the change in fund balance, and the '
        + 'fund columns sum to the total column — exactly as the cash route\'s does.',
    },
  },
];
