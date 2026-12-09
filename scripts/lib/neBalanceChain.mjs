/**
 * ⭐⭐⭐ THE ONLY SECOND WITNESS THIS CORPUS HAS — the county's NEXT filing.
 *
 * The APA stopped publishing figures in its query at FY2011, so for FY2012+
 * there is no external answer to check a reading against. Every check in
 * `neAuditStatement.mjs` is therefore internal to one document: its columns
 * against its total, its excess against its receipts, its balances against its
 * own net change. A document that is internally consistent and wrong stays
 * wrong, and nothing notices.
 *
 * ⭐ EXCEPT THAT COUNTIES FILE EVERY YEAR, AND THE YEARS OVERLAP BY A FIGURE.
 * The fund balance at the END of FY(n) is the fund balance at the BEGINNING of
 * FY(n+1) — printed in a DIFFERENT PDF, audited separately, typeset separately,
 * and read by this module on a different day. Where the two agree, two
 * independent documents corroborate one number.
 *
 * ⚠⚠ WHAT A BREAK DOES *NOT* MEAN. A mismatch is NOT proof that either reading
 * is wrong, and this module never says which side is at fault:
 *
 *   · a county may RESTATE its opening balance, which auditors do legitimately
 *     and which the statement itself may disclose as a prior-period adjustment;
 *   · the two filings may be prepared by different firms with different fund
 *     groupings;
 *   · a fund may be added or dissolved between the years;
 *   · and either reading may simply be the one that is wrong.
 *
 * So the chain CORROBORATES, it does not REFUTE. An agreement is positive
 * evidence; a disagreement withholds that evidence and says so. ⛔ Treating a
 * break as a failed check would make this the first rule in the module that
 * can condemn a document on the strength of a DIFFERENT document.
 *
 * ⚠ THE MILLEDGEVILLE RULE applies to anything built on this: a break is a
 * fact about two readings, never an accusation about a county's books.
 */

/** Rows the chain can speak about at all. */
const usable = (r) => r && r.name && Number.isFinite(r.fy)
  && (r.status === 'OK' || r.status === 'UNCORROBORATED');

/**
 * Link each county-year to the one before it and report whether this year's
 * opening balance matches last year's closing balance.
 *
 * Returns a Map keyed `${name}|${fy}` of
 *   { priorFy, priorEnding, beginning, agrees, delta }
 * where `agrees` is true, false, or null when there is nothing to compare —
 * no prior filing, or a balance this reader could not take.
 */
export function balanceChain(rows) {
  const byCounty = new Map();
  for (const r of rows) {
    if (!usable(r)) continue;
    if (!byCounty.has(r.name)) byCounty.set(r.name, new Map());
    byCounty.get(r.name).set(r.fy, r);
  }

  const out = new Map();
  for (const [name, years] of byCounty) {
    for (const [fy, row] of years) {
      const prior = years.get(fy - 1);
      const beginning = row.beginning ?? null;
      const priorEnding = prior?.ending ?? null;
      // ⚠ `null` where either side is missing, NEVER `false`. A balance this
      // reader could not take is not a disagreement between two counties'
      // documents; it is an absence of evidence, and the two must not be
      // allowed to look alike.
      const agrees = beginning == null || priorEnding == null ? null
        : beginning === priorEnding;
      out.set(`${name}|${fy}`, {
        priorFy: prior ? fy - 1 : null,
        priorEnding,
        beginning,
        agrees,
        delta: agrees === false ? beginning - priorEnding : null,
      });
    }
  }
  return out;
}

/**
 * ⭐ Does an OUTSIDE document corroborate this year's balances?
 *
 * A year is confirmed when its opening balance matches the prior filing's
 * close, OR when the FOLLOWING filing opens where this one closes. Either is a
 * second document agreeing; the second form matters because the first year of
 * a series has no predecessor but usually has a successor.
 */
export function balancesConfirmedBy(chain, name, fy) {
  const here = chain.get(`${name}|${fy}`);
  const next = chain.get(`${name}|${fy + 1}`);
  const reasons = [];
  if (here?.agrees === true) reasons.push(`its opening balance matches the FY${here.priorFy} filing's closing balance`);
  if (next?.agrees === true) reasons.push(`the FY${fy + 1} filing opens on this one's closing balance`);
  return { confirmed: reasons.length > 0, reasons };
}

/**
 * ⭐⭐ Apply the outside witness to a swept corpus.
 *
 * ⛔ THIS BELONGS HERE AND NOT IN `readAuditPdf`, WHICH SEES ONE DOCUMENT.
 * A reader that reached outside its own PDF to decide a status would make the
 * verdict depend on which other files happened to be on disk — the same
 * reading would be OK in a full sweep and UNCORROBORATED on its own. Keeping
 * it at corpus level means `readAuditPdf` always answers "what does THIS
 * document support", and the chain is a separate, visible step on top.
 *
 * Upgrades only rows whose revenue was derived FROM THE FUND BALANCES — the
 * one route that leaves nothing over to check itself with. A row left
 * uncorroborated for any other reason is untouched: a missing ending balance
 * or a failed cross-foot is not something a neighbouring filing can answer.
 *
 * Mutates nothing; returns a new array.
 */
export function applyChainCorroboration(rows, { chain = null } = {}) {
  const c = chain ?? balanceChain(rows);
  return rows.map((r) => {
    if (r.corroborated) return r;
    if (!/derived from the fund balances/.test(r.revenueBy ?? r.by ?? '')) return r;
    if (r.beginning == null || r.ending == null) return r;
    // ⛔⛔⛔ A NEIGHBOURING FILING SUPPLIES MISSING EVIDENCE. IT NEVER EXCUSES
    // EVIDENCE THAT FAILED.
    //
    // This guard was missing when the chain was first written, and it promoted
    // THREE county-years to OK whose own arithmetic had FAILED — Banner FY2024
    // and FY2025, Valley FY2024. Banner's fund balances do not roll forward
    // inside its own statement (`rollForward: false`), and the chain was
    // cheerfully answering "but next year opens where this one closes", as
    // though an outside agreement settled an internal contradiction. It does
    // not: it makes the document MORE puzzling, not less.
    //
    // ⚠ `=== false` and not `!== true`. A row that carries no arithmetic at all
    // has not been shown to be sound, and the failure direction here is
    // publishing a figure nobody checked.
    if (r.arithmetic?.anyFailed !== false) return r;
    const { confirmed, reasons } = balancesConfirmedBy(c, r.name, r.fy);
    if (!confirmed) return r;
    return {
      ...r,
      corroborated: true,
      status: r.status === 'UNCORROBORATED' ? 'OK' : r.status,
      revenueBy: `${r.revenueBy ?? r.by}, and ${reasons[0]}`,
      corroboratedByChain: true,
    };
  });
}

/** Counts for a report: how much of the corpus the chain can speak to. */
export function chainSummary(chain) {
  let agree = 0; let differ = 0; let silent = 0;
  for (const v of chain.values()) {
    if (v.agrees === true) agree += 1;
    else if (v.agrees === false) differ += 1;
    else silent += 1;
  }
  return { agree, differ, silent, total: chain.size };
}
