/**
 * Publishers that are OFFLINE — not publishers whose documents moved.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * ⚠⚠⚠ WHY THIS FILE HAD TO EXIST
 * ══════════════════════════════════════════════════════════════════════════
 *
 * `verify:source-urls` shipped with one rule about a 404: it means *"the
 * publisher says this document is gone — repair the URL; do not annotate it"*,
 * and it may NEVER be declared away. That rule is right, and on its first live
 * run it was wrong about 60 URLs covering **6,616 budgets** — 93% of every dead
 * citation TT holds.
 *
 * Ohio's Auditor of State took its web server offline on **2026-10-25** after a
 * cyberattack. Every report path has 404'd since, including files fetched
 * successfully before. The verdict `dead` demanded a repair, and acting on it
 * would have been wrong in the most expensive way available: rewriting 6,616
 * correct citations to point somewhere else, during an outage, with no live
 * file to check any replacement against.
 *
 * ── ⭐⭐ THE DISTINCTION IS MEASURABLE, NOT RHETORICAL ──────────────────────
 *
 * Measured 2026-11-09 across the twenty hosts holding a dead citation:
 *
 *   cg.sc.gov                root → 200, "Home | Comptroller General"
 *                            24 of 24 documents 404 → THEY REALLY MOVED
 *   www.ohioauditor.gov      root → 200, "Website Temporarily Unavailable |
 *                            Ohio Auditor of State"; apex does not resolve at
 *                            all; 60 of 60 documents 404 → THE PUBLISHER IS DOWN
 *
 * Same status code, opposite meaning, and the publisher itself is what tells
 * them apart. Which is the rule the whole fleet runs on: **ask the publisher.**
 *
 * ── ⚠⚠ THE THREE FENCES, SO THIS CANNOT BECOME AN EXCUSE ───────────────────
 *
 * 1. **`recheckAfter` IS MANDATORY AND THE GATE ENFORCES IT.** Past that date
 *    the run FAILS until a person looks again. A declaration that never expires
 *    is exactly the permanent annotation `dead` was forbidden to have.
 * 2. **EVERY CITATION ON THE HOST MUST STILL FAIL.** If even one resolves, the
 *    publisher is serving files again, the rest are genuinely gone, and the
 *    gate reports this entry as stale.
 * 3. **IT CANNOT EXCUSE AN EXPIRING LINK.** `uncitable` is judged on shape
 *    before any outage is consulted.
 *
 * ⭐ `evidence` is a quote, not a summary. Editing quoted text falsifies what
 * it proves — the same rule `auditGradeRegistry.mjs` follows.
 *
 * @type {{id: string, host: string, began: string, observedOn: string,
 *         recheckAfter: string, evidence: string, evidenceUrl: string,
 *         citations: number, budgets: number}[]}
 */
export const PUBLISHER_OUTAGES = [
  {
    id: 'ohio-aos-cyberattack-2026-10-25',
    host: 'www.ohioauditor.gov',
    began: '2026-10-25',
    // ⭐ RECHECKED 2026-11-13 (day 19) — STILL DOWN, and the measurement is
    // below. `observedOn` is the last date a person confirmed it, not the date
    // it was first believed.
    observedOn: '2026-12-01',
    // ⚠ A month from the FIRST observation. Long enough not to churn on a
    // recovery that is plainly not imminent — no stated return date — and
    // short enough that nobody inherits this as settled fact. ⛔ Do NOT extend
    // it without re-probing a DATA path; the homepage is not the test (below).
    //
    // ⛔⛔ DELIBERATELY NOT PUSHED OUT BY THE 2026-11-13 RECHECK, even though
    // the publisher now looks settled in for a while (it has started posting
    // audit releases weekly by hand "while our systems remain offline"). That
    // inference is an argument for expecting a longer outage, which is exactly
    // the argument a fence exists to refuse. The date stands; a person looks
    // on 2026-12-10.
    recheckAfter: '2026-12-10',
    // ── ⛔⛔ WHAT THE 2026-12-01 RECHECK MEASURED — THE SHAPE CHANGED ─────
    //
    //   ohioauditor.gov                        curl exit 6 — does not resolve
    //   www.ohioauditor.gov/                   206  serving
    //   www.ohioauditor.gov/AuditReleases/     403  ⬅ was 200 on Nov 13
    //   …/references/SummarizedAnnualFinancialReports/     200  28,206 B ⬅ was 404
    //   stored .XLSX citations                 200  28,206 B  text/html  ⬅ was 404
    //
    // ⛔⛔⛔ **THE FILES ARE STILL GONE, BUT THEY NOW ANSWER 200.** Every stored
    // citation returns the SECTION LANDING PAGE — byte-identical, 28,206 B of
    // `text/html` beginning `<!DOCTYPE HTML>`, not the `PK\x03\x04` of an XLSX —
    // and that page's own text contains "Cyber", "incident" and "Not Found".
    // The publisher has moved from a HARD 404 to a SOFT one.
    //
    // ⚠⚠⚠ SO THE OLD EVIDENCE LINE — "all 60 → 404, not one of the sixty
    // resolves" — IS NO LONGER TRUE AS WRITTEN, while the fact it stood for is
    // unchanged. Anyone checking STATUS CODES alone on 2026-12-10 would read
    // 60 × 200 as recovery, lift the fence, and leave 6,616 budgets pointing at
    // an HTML page that says the document is not found.
    //
    // ⭐⭐ THE GATE IS NOT FOOLED, AND THAT IS NOT LUCK. `judgeProbe` →
    // `typeSatisfies` in scripts/lib/sourceUrlProbe.mjs refuses a `.xlsx` URL
    // served `text/html` with exactly this reasoning, and a scoped run on
    // 2026-12-01 (`--host www.ohioauditor.gov`) FAILED on every sampled
    // citation for that reason. **A status-only recheck is the trap; ask what
    // was SERVED.**
    //
    // ⭐ Probed with RANGED CURL, never node's fetch — #394 measured hosts that
    // refuse node outright while serving curl, and a node 403 would be a fact
    // about node. ⚠ Probe `www.`; the apex does not resolve, and a resolver
    // that NXDOMAIN-hijacks will hand you a LAN address instead of an error.
    //
    // ⭐⭐⭐ AND THE SHAPE IS SHARPER THAN "THE PUBLISHER IS DOWN". The web
    // server answers fine; what is missing is the whole financial-reporting
    // section — its landing page, its filing page and all sixty files, while
    // a hand-maintained releases page went UP during the outage. A 404 from a
    // server that is simultaneously publishing a notice about being degraded
    // is not the publisher saying the document is gone, which is the entire
    // reason `dead` would be the wrong verdict here.
    //
    // ══════════════════════════════════════════════════════════════════════
    // ⛔⛔⛔ THERE IS NO ARCHIVE FALLBACK. CHECKED 2026-11-13, DO NOT RE-SURVEY.
    // ══════════════════════════════════════════════════════════════════════
    //
    // #393 set the precedent: verify a fallback BEFORE the fence expires and
    // record it, so the next session starts from evidence rather than a cold
    // survey. Vermont's answer was "yes, and here are the two timestamps".
    // Ohio's answer is NO, and that is worth just as much in December.
    //
    //   the 60 cited .XLSX files, exact-URL CDX, `www.` AND apex   0 captures
    //   the whole SummarizedReports/ directory, prefix CDX         0 captures
    //   …/SummarizedAnnualFinancialReports (the landing page)      2 captures
    //                                       20200812062230, 20250527114147
    //   anything under /references/                               40 captures
    //
    // So the Archive crawls this host and this path, and still holds not one
    // of the sixty files. ⭐⭐ THE REASON IS STRUCTURAL, WHICH IS WHY RE-ASKING
    // LATER WILL NOT HELP: the file links are not on the page. They are
    // revealed by POSTing `entitytype=City` to its JS form (that is how this
    // project found them — reference_ohio_aos_financial_data), and a crawler
    // that follows links can never reach a URL that no link points to.
    //
    // ⚠⚠ THE NEGATIVE WAS NOT BELIEVED UNTIL THE INSTRUMENT WAS PROVED. This
    // file's own machinery records that `/wayback/available` returned "no
    // snapshot" 20/20 for a capture that exists, so an empty answer is a claim
    // needing evidence. Two things earned it: POSITIVE CONTROLS on the same
    // code path (the ohioauditor.gov homepage, and the Vermont ACFR proven
    // archived in #393) both returned rows — and a CORRECTED QUERY SHAPE, see
    // the asterisk trap in scripts/lib/waybackCitation.mjs, which had been
    // silently producing false zeroes.
    //
    // ⭐ WHAT THIS LEAVES FOR 2026-12-10. The options are NOT {Archive,
    // mirror} — mirrors are refused below and the Archive is empty. They are:
    // extend the fence on fresh evidence, or decide what is honest to do with
    // 6,616 budgets whose citations may not be recoverable. ⛔ That is a
    // decision for a person, and it is now an informed one.
    evidence:
      'On Sunday Oct. 25, the web server of the Ohio Auditor of State’s office was attacked '
      + 'by overseas cybercriminals and potentially foreign state actors … we took the web '
      + 'server and online accounts offline while internal and external experts scrutinize the '
      + 'threat activity. — Auditor Keith Faber'
      // ⭐ Read off the same page on 2026-11-13, and the freshest dated thing
      // the publisher says about its own systems. ⚠ Quoted, never summarised.
      + ' ‖ As of November 5, 2026, audit reports scheduled for release are being posted each '
      + 'Thursday on this temporary page while our systems remain offline.',
    evidenceUrl: 'https://www.ohioauditor.gov/',
    citations: 60,
    budgets: 6616,
  },
];

/**
 * ⚠⚠⚠ PROBE THE FILE YOU ACTUALLY NEED, NEVER THE HOMEPAGE.
 *
 * On 2026-11-03 `https://www.ohioauditor.gov/` returned **200** with a
 * `Last-Modified` NEWER than the outage notice, which reads exactly like "the
 * site is back". It was not — they had merely touched an 8KB maintenance page.
 * The real test is a data path:
 * `.../SummarizedReports/City_2024_GAAP_Summarized.XLSX` → 404.
 *
 * ⚠ And the apex `ohioauditor.gov` does not resolve at all (curl exit 6) while
 * `www.` does. Probing only the apex reads as "host unreachable" and is wrong
 * about which failure this is.
 *
 * ⛔ DO NOT GO HUNTING FOR A MIRROR. The only trustworthy copy of this data is
 * the publisher's, and a citation that points at somebody else's copy is not a
 * citation of the publisher.
 *
 * ⚠ STILL OPEN AND UNVERIFIABLE UNTIL THE SITE RETURNS: the apex → `www.` move
 * of 2026-11-01 (6,616 rows) has never been confirmed against a live file,
 * because there has not been one since. See reference_ohio_aos_financial_data.
 */
export const OHIO_PROBE_PATH =
  'https://www.ohioauditor.gov/references/SummarizedAnnualFinancialReports/SummarizedReports/City_2024_GAAP_Summarized.XLSX';
