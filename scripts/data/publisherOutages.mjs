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
    observedOn: '2026-12-29',
    // ⚠ A month from the FIRST observation. Long enough not to churn on a
    // recovery that is plainly not imminent — no stated return date — and
    // short enough that nobody inherits this as settled fact. ⛔ Do NOT extend
    // it without re-probing a DATA path; the homepage is not the test (below).
    //
    // ⛔⛔ DELIBERATELY NOT PUSHED OUT BY THE 2026-11-13 RECHECK, even though
    // the publisher now looks settled in for a while (it has started posting
    // audit releases weekly by hand "while our systems remain offline"). That
    // inference is an argument for expecting a longer outage, which is exactly
    // the argument a fence exists to refuse.
    //
    // ⭐⭐ EXTENDED 2026-12-03 (day 39), AND ON A DIFFERENT KIND OF ARGUMENT.
    // The 2026-11-13 refusal was right to reject "this looks like a long
    // outage" — that is a guess about the publisher's internals. What is on
    // the table now is neither a guess nor a vibe:
    //
    //   · the publisher has STATED a forward date of its own — a two-week
    //     filing extension to 2026-12-11 for all June 30 GAAP filers; and
    //   · recovery is VISIBLY in progress rather than inferred — the real
    //     homepage and the whole HINKLE filing page are back (below).
    //
    // 2027-01-05 is the first working week past that stated milestone, with
    // the holidays inside it. ⚠ It is NOT keyed to an expectation about when
    // the files return; nobody has said. It is keyed to the only date the
    // publisher has put in writing, plus a margin, and it is short enough that
    // the next person still inherits a question rather than a settled fact.
    //
    // ⭐⭐ DELIBERATELY *NOT* EXTENDED BY THE 2026-12-29 RECHECK (day 65), and the
    // reason is the one this fence keeps re-learning. The 2026-12-03 extension was
    // keyed to the only forward date the publisher had put in writing — the
    // 2026-12-11 filing extension. THAT DATE HAS PASSED. What the publisher says
    // today is the OPPOSITE of a date:
    //
    //   "The service will remain unavailable until further notice."
    //   "We do not have an estimated restoration date at this time."
    //
    // ⛔ "Until further notice" keys NOTHING. Picking a new month off the back of
    // it would be exactly the vibe-based extension that 2026-11-13 refused, only
    // dressed in the publisher's own words instead of ours. So the fence stands
    // where it is and a person looks again on 2027-01-05. ⚠ One week out, and it
    // is MEANT to be: nobody has told us anything, so nobody inherits this as
    // settled.
    recheckAfter: '2027-01-05',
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
    //
    // ══════════════════════════════════════════════════════════════════════
    // ⛔⛔⛔ 2026-12-03 (day 39) — AND THE DAY-37 READING ABOVE WAS WRONG
    // ══════════════════════════════════════════════════════════════════════
    //
    //   www.ohioauditor.gov/                    200  68,151 B  "Ohio Auditor
    //                                           of State Keith Faber"  ⬅ the
    //                                           REAL site, not the 8 KB
    //                                           maintenance page
    //   /financialreporting/default.html        200  61,866 B  "HINKLE Annual
    //                                           Financial Reporting"  ⬅ BACK
    //   /references/SummarizedAnnualFinancialReports    200  28,206 B
    //   the 60 stored .XLSX citations                   200  28,206 B
    //   /AuditReleases/                         403  ⬅ unchanged
    //
    // ⛔⛔ THE DAY-37 ENTRY RECORDED THE SECTION LANDING PAGE AS "BACK" (200,
    // 28,206 B). IT IS NOT, AND NEVER WAS. That response carries
    // `<title>404 error page not found</title>` — it is the SITE'S THEMED 404,
    // byte-identical on the landing page and on every one of the sixty files.
    // The publisher moved from a BARE 404 to a THEMED one, and a themed 404 on
    // a directory URL reads exactly like that directory coming back.
    //
    // ⭐⭐ SO THE DAY-37 TRAP HAS A SECOND FLOOR. It is not only that a status
    // code flipped 404 → 200; it is that the 200 body LOOKS LIKE A RESTORED
    // SECTION PAGE unless you read its <title>. The sentence this file shipped
    // on 2026-12-01 — "Every stored citation returns the SECTION LANDING PAGE"
    // — is itself the misreading. ⭐ READ WHAT THE PAGE CALLS ITSELF.
    //
    // ⭐ WHAT IS GENUINELY NEW, AND IT IS REAL RECOVERY, JUST NOT OURS: the
    // homepage and the HINKLE filing page both serve real content again, and
    // the filing page carries a dated announcement (quoted in `evidence`).
    // Fence condition 2 still holds — ZERO of the sixty resolve — so this is
    // partial recovery that has not yet reached the reference downloads.
    //
    // ⚠ The publisher's own announcements page (service-unavailable.html) has
    // NOTHING newer than 2026-11-20 as of today: 13 days stale, and still no
    // stated restoration date for the reference section.
    //
    // ══════════════════════════════════════════════════════════════════════
    // ⭐⭐⭐ 2026-12-29 (day 65) — THE SECTION CAME BACK. OUR PAGE DID NOT,
    //     AND THE PUBLISHER NOW SAYS SO ITSELF.
    // ══════════════════════════════════════════════════════════════════════
    //
    //   www.ohioauditor.gov/                  200  74,203 B  "Ohio Auditor of
    //                                         State Keith Faber"
    //   /financialreporting/default.html      200  61,983 B  "HINKLE Annual
    //                                         Financial Reporting"
    //   /references.html                      200  40,304 B  "Reference
    //                                         Materials"   ⬅ BACK (was in the
    //                                         dead zone on day 39)
    //   /references/gaap.html                 200  "GAAP"
    //   /references/practiceaids.html         200  "Single Audit Practice Aids"
    //   /references/compliancemanuals.html    200  "Ohio Compliance Supplement"
    //   /references/laws.html                 200  "Ohio Laws & Rules"
    //   /references/faqs.html                 200  "Frequently Asked Questions"
    //   /references/web-gaap.html             200  "WebGAAP"
    //   /references/shells-regulatory.html    200  "AOS Regulatory Basis …"
    //   /references/SummarizedAnnualFinancialReports    200  28,323 B  THEMED 404
    //   the stored .XLSX citations                      200  28,323 B  THEMED 404
    //                                         text/html, body opens `<!DO`,
    //                                         NOT the `PK\x03\x04` of an XLSX
    //   /AuditReleases/                       403  ⬅ unchanged
    //
    // ⭐⭐ SO THE SHAPE CHANGED AGAIN, AND THIS TIME IN OUR FAVOUR AS EVIDENCE.
    // Every sibling under /references/ is restored. Diffing the pre-outage hub
    // (Wayback 20260814165425) against the live one, 17 of its 18 /references/
    // links are back VERBATIM and exactly ONE is gone — ours.
    //
    // ⭐⭐⭐ AND IT WAS NOT DROPPED. The entry is still in the list; the publisher
    // REPLACED ITS HREF with the site's service-unavailable notice:
    //
    //   <a href="#serviceNotice" data-bs-toggle="modal" role="button">
    //     Summarized Annual Financial Reports</a>
    //
    // Four entries on that restored page carry that modal — Summarized Annual
    // Financial Reports, IPA Portal, Contact LGS Form, UAN Filing Status — so it
    // is a MAINTAINED list of what is still down, and ours is ON it. That is the
    // difference between "we infer the files are coming back" and "the publisher
    // says this service is unavailable": ours is now the latter.
    //
    // ⚠⚠ BUT READ WHAT IS AND IS NOT DATASET-SPECIFIC. The modal is GLOBAL
    // boilerplate (`<!-- Global Service Unavailable Modal -->`), embedded on
    // several pages. The publisher did NOT write a sentence about the Summarized
    // reports. What is specific is the ATTACHMENT — they pointed THIS entry at
    // THAT notice, and left every other /references/ entry's real link alone.
    // ⛔ Do not quote the modal as though they wrote it about this dataset.
    //
    // ⭐ FENCE CONDITION 2 RE-TESTED PROPERLY, not by sampling: a host-scoped
    // `verify:source-urls --host www.ohioauditor.gov` asked all 60 in 28s and
    // reported **live: 0**. Zero of the sixty resolve, day 65.
    //
    // ⚠ Announcements page: newest dated entry is December 3, 2026 — 26 days
    // stale — and the FAQ still answers the restoration question with "we do not
    // have an estimated restoration date at this time".
    //
    // ⭐ Probed with curl and `www.` throughout. ⚠ The apex STILL does not
    // resolve (exit 6), unchanged since 2026-11-01 and still a fact about DNS,
    // not about the outage.
    evidence:
      'On Sunday Oct. 25, the web server of the Ohio Auditor of State’s office was attacked '
      + 'by overseas cybercriminals and potentially foreign state actors … we took the web '
      + 'server and online accounts offline while internal and external experts scrutinize the '
      + 'threat activity. — Auditor Keith Faber'
      // ⭐ Read off the same page on 2026-11-13, and the freshest dated thing
      // the publisher says about its own systems. ⚠ Quoted, never summarised.
      + ' ‖ As of November 5, 2026, audit reports scheduled for release are being posted each '
      + 'Thursday on this temporary page while our systems remain offline.'
      // ⭐ Read off the restored HINKLE filing page on 2026-12-03. It is the
      // freshest dated thing the publisher says about its own recovery, and
      // the only forward date it has put in writing. ⚠ Quoted, never summarised.
      + ' ‖ Due to the cybersecurity incident affecting the Auditor of State’s office, a '
      + 'two-week filing extension has been granted to all June 30 GAAP filers. New Filing '
      + 'Deadline December 11, 2026.'
      // ⭐⭐ Read off the RESTORED Reference Materials page on 2026-12-29. This is
      // the notice the publisher attached to the "Summarized Annual Financial
      // Reports" entry itself, in place of its link. ⚠ The sentence is the site's
      // GLOBAL service-unavailable text, not words written about this dataset —
      // what is dataset-specific is that they pointed this entry at it.
      + ' ‖ This service is temporarily unavailable due to the cybersecurity incident '
      + 'affecting the Ohio Auditor of State\'s office. The service will remain unavailable '
      + 'until further notice.'
      // ⭐ Read off the announcements page the same day. It is the publisher's own
      // answer to "when does this come back", and it is why the fence was not
      // pushed out. ⚠ Quoted, never summarised.
      + ' ‖ We do not have an estimated restoration date at this time. Services will be '
      + 'restored as systems become operational.',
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
