/**
 * Judge the PROVEN document registry against what the publishers answer today.
 *
 * NO SHEBANG — library module; tests import it.
 *
 * ── ⭐⭐⭐ WHY THIS EXISTS: `provenOn` IS A DATE, NOT A PROMISE ──────────────
 *
 * `scripts/data/documentPublisherUrls.mjs` holds the strongest provenance rung
 * this repo has: every document whose publisher served bytes whose **sha256
 * matched the file TT actually parsed**. 23/23 and 18/18 matched on
 * 2026-11-11, and that is a measurement, not a claim.
 *
 * It is also a measurement with a DATE ON IT. On 2026-12-31 — seven weeks
 * later — two of those URLs answered 404: Plano's 2018-19 and 2019-20 Program
 * of Service books, deleted by the publisher some time in between. Five live
 * budget rows cite them. **Nothing noticed, and nothing could have**, because
 * the only check that asks these publishers anything is
 * `npm run verify:source-urls`, which is in no CI workflow and no cron (#540).
 * It found them in four seconds, on the day a person happened to run it.
 *
 * ── ⚠⚠⚠ AND WHY IT IS A SEPARATE, SMALLER QUESTION THAN THE FULL GATE ──────
 *
 * The full gate reads the citation census out of `treasury.budgets` — 1,857
 * distinct URLs — and that read needs the SERVICE-ROLE key.
 * `scripts/verifyScheduledChecks.mjs` and
 * `.github/workflows/frozen-invariant-watch.yml` both record why that key may
 * not travel to GitHub Actions: it bypasses RLS entirely, and putting one
 * there would partly undo PR #90. The census RPCs are revoked from `anon` on
 * purpose — `20261110150000_reader_link_census_serves_both_urls.sql` RAISES if
 * the revoke did not take — and they are the largest Disk IO consumers on the
 * project (ev-cto decision 0038), so exposing them to the internet to get
 * around the credential would be a worse trade, not a clever one.
 *
 * The other half of that bind is already written down: the gates run on
 * pg_cron instead, and `verifyScheduledChecks.mjs` says what Postgres cannot
 * take over — *"it holds the baselines in code on purpose and ASKS THE
 * PUBLISHERS, neither of which Postgres can do."*
 *
 * ⭐ So there is exactly one slice of this gate that can run on a schedule
 * with NO credential at all: the registry is a REPO FILE. Probing it needs no
 * database, no key and no API. It is a subset of the fleet — 41 URLs on
 * 1,857 — and it is the subset that carries the sha256, which is the reason it
 * is worth re-asking at all. `--registry-only` is that slice, and the name
 * says it is a slice.
 *
 * ── ⭐⭐ THE DECLARATION IS TESTED IN BOTH DIRECTIONS ───────────────────────
 *
 * #540 added `deadSince` and made `publisherUrlFor()` throw on it, so no
 * loader can write a 404 back into production as provenance. That guard is
 * one-way: it stops us citing a dead document, and it can never tell us the
 * document came back.
 *
 * It can come back. A publisher that deleted a budget book in a site migration
 * can restore it, and Plano's two are unarchived — the Internet Archive never
 * crawled the `content.civicplus.com/api/assets/<uuid>` URL family at all
 * (proved with a live asset as the control) — so the publisher putting them
 * back is the ONLY repair route that remains open for five live citations.
 *
 * ⛔ Without this, nobody would ever find out. A `deadSince` entry is a
 * sentence the repo tells itself about the web, exactly like
 * `sourceEndpointBaseline.mjs`'s declarations and #370's `stale` bucket, and a
 * sentence that stopped being true has to be caught by something.
 *
 * So: a dead entry that is STILL dead is agreement, and green. A dead entry
 * that ANSWERS is news, and red.
 *
 * ── ⚠⚠ REFUSED IS NOT GONE (#373/#374), AND THAT IS SETTLED LAW HERE ───────
 *
 * 403 and 429 are a host declining to answer, not a publisher saying the
 * document is gone. Two entries (Anaheim) began answering 403 to curl AND to a
 * full browser header set some time before 2026-12-31 — the WAF shape this
 * repo already documents for fremont.gov, cor.net and sanjoseca.gov — and on
 * the same day seven web.archive.org entries could not be judged at all
 * because the Archive's limiter was returning 429 to everything. ⛔ Reporting
 * those nine as dead would have been a gate measuring its own luck.
 *
 * ── ⚠⚠⚠ AND A GATE CAN TRIP THE LIMITER IT IS THEN JUDGED BY ──────────────
 *
 * Measured on this gate's FIRST RUN, 2026-12-31. Twelve of the entries are
 * `web.archive.org` replays — they exist for documents whose own hosts refuse
 * every client we have — and asking all twelve in one run is enough to make
 * the Archive start answering 429. One of them reported `dead`, and a hand
 * probe minutes later could not confirm or deny it, because by then the
 * limiter was answering 429 to everything.
 *
 * ⛔ So a 404 from a replay under load is NOT the same sentence as a 404 from
 * a publisher. It is still reported — a 404 is an answer and may never be
 * declared away — but the instruction that goes with it is CONFIRM, THEN
 * REPAIR, which is #376's HEAD→GET rule one rung out. `archived` rides on the
 * observation so the report can say which findings need that second look.
 *
 * ── ⚠⚠⚠ AND THE ZERO NEEDS A NON-ZERO BESIDE IT ────────────────────────────
 *
 * If NOTHING answers, every entry lands in `refused`, nothing lands in a
 * failing bucket, and the run goes green having checked precisely nothing.
 * That is this project's signature failure mode, and it is the one the
 * schedule makes likely: a runner with no egress, a proxy, a DNS wobble.
 *
 * ⭐ So a run is INCONCLUSIVE unless at least one live entry actually answered
 * `ok`. That is [[reference_ma_dls_schedule_a]]'s rule applied to a gate
 * instead of to a query: a zero is only evidence with a non-zero beside it.
 * If they really all died on the same day, this still fails — loudly, and
 * with the right words on it, because ~20 publishers do not act in concert and
 * the honest first suspect is us.
 *
 * ── ⛔ WHAT THIS DELIBERATELY DOES NOT CHECK ───────────────────────────────
 *
 * It does not verify the BYTES. The registry's sha256 is what identifies the
 * document, and re-proving it means downloading every file — 42 MB for one
 * Plano book alone — every week, from government servers, to learn something
 * that changes about once a year. `probeUrl` does not return a content-length
 * either (its fallback asks `Range: bytes=0-0`, so the header describes one
 * byte), and widening a probe shared with two other gates to get one would put
 * risk where the value isn't.
 *
 * ⚠ So a publisher that silently REPLACES a document under the same URL still
 * passes this. That is a real gap, named rather than half-closed: this asks
 * whether the link is still a link.
 */

/** Verdicts that mean the publisher said the document is not there. */
const GONE = new Set(['dead', 'wrong-type']);

/** The verdict that means the host declined to say anything at all. */
const REFUSED_NOT_GONE = 'unreachable';

/**
 * @param {Array<object>} observations one per registry entry, each carrying
 *   `key`, `url`, `verdict` (from `judgeProbe`), and optionally `deadSince`.
 * @returns {object} buckets, plus the flags the caller reports and exits on.
 */
export function judgeProvenDocuments(observations) {
  const live = [];
  const decayed = [];
  const refused = [];
  const stillGone = [];
  const returned = [];
  const deadRefused = [];
  const uncitable = [];

  for (const o of observations) {
    // ⚠ FIRST AND FINAL, for both halves of the registry. A presigned or
    // `file://` URL is not a citation whatever it answers — that is the
    // 227-row Alaska defect (`citationShape`), and liveness cannot rescue it.
    if (o.verdict === 'uncitable') {
      uncitable.push(o);
      continue;
    }

    if (o.deadSince) {
      if (o.verdict === REFUSED_NOT_GONE) deadRefused.push(o);
      else if (GONE.has(o.verdict)) stillGone.push(o);
      // ⚠⚠ ANYTHING ELSE IS THE DOCUMENT ANSWERING AGAIN. Reported as news to
      // go and check BY HAND, never as a conclusion: these URLs carry no file
      // extension, so `promisedType` asserts nothing and a themed 200 would
      // land here too. The sha256 in the entry is what settles it.
      else returned.push(o);
      continue;
    }

    if (o.verdict === REFUSED_NOT_GONE) refused.push(o);
    else if (GONE.has(o.verdict)) decayed.push(o);
    else live.push(o);
  }

  // ⚠⚠⚠ THE POSITIVE CONTROL. Not "did anything answer" — did a LIVE entry
  // answer ok. A run where the only successes are `stillGone` 404s has
  // confirmed nothing about the 34 entries it is meant to be watching.
  const inconclusive = live.length === 0;

  return {
    live,
    decayed,
    refused,
    stillGone,
    returned,
    deadRefused,
    uncitable,
    inconclusive,
    // The two things a human has to act on, and the one thing that should not
    // be in a registry at all.
    findings: decayed.length + returned.length + uncitable.length,
  };
}

/** True when nothing in this run should fail it. ⚠ Does NOT cover inconclusive. */
export function provenDocumentsAreClean(j) {
  return j.decayed.length === 0
    && j.returned.length === 0
    && j.uncitable.length === 0;
}

/**
 * Exit codes, modelled on `checkScoFleetFiscalYear.mjs` so one watch workflow
 * can read either: 0 clean, 2 INCONCLUSIVE, 10 a finding to act on.
 *
 * ⚠ 2 comes FIRST. A run that could not ask has no findings to report and must
 * never be described by them.
 */
export function provenDocumentExitCode(j) {
  if (j.inconclusive) return 2;
  return provenDocumentsAreClean(j) ? 0 : 10;
}
