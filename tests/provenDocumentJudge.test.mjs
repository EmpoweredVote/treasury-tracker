import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  judgeProvenDocuments,
  provenDocumentsAreClean,
  provenDocumentExitCode,
} from '../scripts/lib/provenDocumentJudge.mjs';
import { PROVEN_DOCUMENT_URLS } from '../scripts/data/documentPublisherUrls.mjs';

/**
 * ⭐⭐⭐ `verify:source-urls` WORKED AND WAS SCHEDULED NOWHERE.
 *
 * It found Plano's two dead citations in four seconds. `git grep source-urls --
 * .github` was EMPTY, so it ran only when a person thought to run one, and the
 * 404s sat live for seven weeks. These pin the slice that can now run on a
 * clock — and, at the bottom, that it IS on one.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const live = (key, verdict, extra = {}) => ({ key, source_url: `https://x/${key}`, verdict, ...extra });
const dead = (key, verdict, extra = {}) => live(key, verdict, { deadSince: '2026-12-31', ...extra });

/** A realistic healthy run: several live entries answering, one declared dead. */
const HEALTHY = [
  live('a', 'ok'), live('b', 'ok'), live('c', 'ok'),
  dead('gone', 'dead'),
];

describe('judgeProvenDocuments', () => {
  it('a healthy run is clean and exits 0 (positive control)', () => {
    // ⚠ Without this, a judge that condemned EVERYTHING would satisfy every
    // failure assertion below and look rigorous doing it.
    const j = judgeProvenDocuments(HEALTHY);
    expect(j.live).toHaveLength(3);
    expect(j.stillGone).toHaveLength(1);
    expect(j.findings).toBe(0);
    expect(provenDocumentsAreClean(j)).toBe(true);
    expect(provenDocumentExitCode(j)).toBe(0);
  });

  it('⛔⛔ a proven URL that now 404s is a FINDING — the Plano case', () => {
    const j = judgeProvenDocuments([...HEALTHY, live('plano', 'dead')]);
    expect(j.decayed.map((o) => o.key)).toEqual(['plano']);
    expect(provenDocumentExitCode(j)).toBe(10);
    expect(j.findings).toBe(1);
  });

  it('⚠⚠ carries `archived` through, so a replay 404 can be reported differently', () => {
    // The gate asks web.archive.org a dozen times in one run and can trip its
    // limiter, after which a replay 404s. That finding still reports — a 404 is
    // an answer — but it has to arrive labelled "confirm before repairing", and
    // it can only be labelled if the flag survives the judge.
    const j = judgeProvenDocuments([...HEALTHY, live('sj', 'dead', { archived: true })]);
    expect(j.decayed.some((o) => o.archived)).toBe(true);
    // And a publisher-hosted 404 must NOT wear that label: it needs no excuse.
    const plain = judgeProvenDocuments([...HEALTHY, live('plano', 'dead')]);
    expect(plain.decayed.some((o) => o.archived)).toBe(false);
  });

  it('⛔ so is a proven URL that answers with the wrong type', () => {
    // A WAF block page, a login wall and a themed 404 all arrive 200 text/html.
    const j = judgeProvenDocuments([...HEALTHY, live('themed', 'wrong-type')]);
    expect(j.decayed.map((o) => o.key)).toEqual(['themed']);
    expect(provenDocumentExitCode(j)).toBe(10);
  });

  it('⚠⚠ REFUSED IS NOT GONE — 403/429 never fails the run (#373/#374)', () => {
    // Anaheim's WAF answers 403 to curl AND to a full browser header set, and
    // the Internet Archive's limiter answers 429 to everything under load. Nine
    // entries were in one of those two states on 2026-12-31. Reporting them as
    // dead is a gate measuring its own luck.
    const j = judgeProvenDocuments([...HEALTHY, live('anaheim', 'unreachable')]);
    expect(j.refused.map((o) => o.key)).toEqual(['anaheim']);
    expect(j.decayed).toHaveLength(0);
    expect(provenDocumentExitCode(j)).toBe(0);
  });

  it('✅ a dead declaration that still holds is agreement, not a failure', () => {
    const j = judgeProvenDocuments(HEALTHY);
    expect(j.stillGone.map((o) => o.key)).toEqual(['gone']);
    expect(j.findings).toBe(0);
  });

  it('⭐⭐ a document declared dead that ANSWERS AGAIN is a finding', () => {
    // The only reason a dead entry is still asked. Plano's two are unarchived —
    // the Archive never crawled the URL family — so the publisher restoring
    // them is the ONLY repair route left for five live citations, and nothing
    // else in this repo would ever notice it opening.
    const j = judgeProvenDocuments([...HEALTHY, dead('back', 'ok')]);
    expect(j.returned.map((o) => o.key)).toEqual(['back']);
    expect(j.decayed).toHaveLength(0);
    expect(provenDocumentExitCode(j)).toBe(10);
    // ⚠ `findings` is the number the run PRINTS, so it has to count this one.
    // Mutation testing caught it dropping `returned` silently: every bucket
    // assertion still passed and the gate would have reported "0 findings"
    // while failing, which reads as a bug in the gate rather than news about a
    // document.
    expect(j.findings).toBe(1);
  });

  it('⚠ a dead entry whose host merely refused is neither — it is unasked', () => {
    const j = judgeProvenDocuments([...HEALTHY, dead('maybe', 'unreachable')]);
    expect(j.deadRefused.map((o) => o.key)).toEqual(['maybe']);
    expect(j.returned).toHaveLength(0);
    expect(j.stillGone.map((o) => o.key)).toEqual(['gone']);
    expect(provenDocumentExitCode(j)).toBe(0);
  });

  it('⛔ an uncitable URL fails whatever it answers, dead flag or not', () => {
    // `citationShape` rejects presigned links first and finally: the FAC
    // X-Amz-Expires=30 defect that put a 30-second URL on 227 rows. Liveness
    // cannot rescue one, so it is judged before `deadSince` is even read.
    const j = judgeProvenDocuments([...HEALTHY, live('presigned', 'uncitable'), dead('both', 'uncitable')]);
    expect(j.uncitable.map((o) => o.key).sort()).toEqual(['both', 'presigned']);
    expect(j.returned).toHaveLength(0);
    expect(provenDocumentExitCode(j)).toBe(10);
  });
});

/**
 * ⚠⚠⚠ THE POSITIVE CONTROL, AS A RULE RATHER THAN A HABIT.
 *
 * Every non-answer lands in a bucket that does not fail. So a run where NOTHING
 * answered reports no findings and goes green having checked nothing — the
 * exact shape this repo keeps rediscovering (`out_of_period_watchdog.sql`'s
 * `evaluated = 0`, #363's publisher-could-not-be-asked FAIL).
 */
describe('a zero is only evidence with a non-zero beside it', () => {
  it('⛔⛔ nothing answered is INCONCLUSIVE (2), not clean (0)', () => {
    const j = judgeProvenDocuments([
      live('a', 'unreachable'), live('b', 'unreachable'), live('c', 'unreachable'),
    ]);
    expect(j.inconclusive).toBe(true);
    expect(j.findings).toBe(0);
    expect(provenDocumentExitCode(j)).toBe(2);
    expect(provenDocumentExitCode(j)).not.toBe(0);
  });

  it('⛔ a 404 is not an answer FOR THIS PURPOSE — dead declarations do not count', () => {
    // The subtle one. A run where the only successes are `stillGone` 404s has
    // confirmed the two declarations and learned nothing about the 34 entries
    // it exists to watch. `live.length` is the control, not "did any request
    // complete".
    const j = judgeProvenDocuments([
      dead('gone1', 'dead'), dead('gone2', 'dead'), live('a', 'unreachable'),
    ]);
    expect(j.stillGone).toHaveLength(2);
    expect(j.inconclusive).toBe(true);
    expect(provenDocumentExitCode(j)).toBe(2);
  });

  it('one live answer is enough to make the zeros mean something', () => {
    const j = judgeProvenDocuments([live('a', 'ok'), live('b', 'unreachable')]);
    expect(j.inconclusive).toBe(false);
    expect(provenDocumentExitCode(j)).toBe(0);
  });

  it('⚠ INCONCLUSIVE outranks a finding — a run that could not ask reports neither', () => {
    // A 404 seen in a run where nothing else answered is far more likely to be
    // this runner's network than a deletion, and describing the run by it would
    // send someone to repair a URL that is fine.
    const j = judgeProvenDocuments([live('a', 'dead'), live('b', 'unreachable')]);
    expect(j.decayed).toHaveLength(1);
    expect(j.inconclusive).toBe(true);
    expect(provenDocumentExitCode(j)).toBe(2);
  });
});

/**
 * ⛔⛔⛔ THE DEFECT THIS WHOLE CHANGE IS ABOUT: A GATE THAT EXISTS AND IS
 * SCHEDULED NOWHERE.
 *
 * #484 is the case where a claim written into two files reached no reader at
 * all. A workflow file that is present but whose schedule is COMMENTED OUT is
 * the same thing wearing YAML — and this repo already contains one
 * (`frozen-invariant-watch.yml`, disabled on purpose), so a test that greps for
 * the word `cron` would pass on a watch that never runs.
 */
describe('the watch is actually wired, not merely written', () => {
  const workflow = readFileSync(join(ROOT, '.github/workflows/source-url-watch.yml'), 'utf8');
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  // ⚠⚠ THE YAML WITH ITS COMMENTS STRIPPED, AND MUTATION TESTING IS WHY IT
  // EXISTS. Twice over, an assertion against the raw file was satisfied by the
  // header PROSE while the step below it said the opposite — once for the
  // service-role key, once for the script name. A guard that cannot tell
  // documentation from YAML is not reading the chain (#484); worse, the
  // cheapest way to satisfy it is to delete the warning.
  const yaml = workflow.replace(/^\s*#.*$/gm, '');

  it('⛔⛔ has an UNCOMMENTED cron schedule', () => {
    const scheduled = workflow.split('\n').filter((l) => /^\s*-\s*cron:/.test(l));
    expect(scheduled.length, 'no live `- cron:` line — is it commented out?').toBeGreaterThan(0);
  });

  it('⛔ proves the comment-out trap is real (positive control)', () => {
    // If this ever stops finding a commented cron, the assertion above has
    // stopped being a meaningful distinction and this file should say so.
    const disabled = readFileSync(join(ROOT, '.github/workflows/frozen-invariant-watch.yml'), 'utf8');
    expect(disabled).toMatch(/#\s*-\s*cron:/);
    expect(disabled.split('\n').filter((l) => /^\s*-\s*cron:/.test(l))).toHaveLength(0);
  });

  it('⚠⚠ runs verify:proven-urls, which carries NO --env-file', () => {
    // `verify:source-urls` carries `--env-file=.env`, and node exits before
    // running anything when that file is absent — which it is on a runner, and
    // must stay. Wiring the wrong script name would fail every week with an
    // ENOENT that looks nothing like a citation problem.
    expect(pkg.scripts['verify:proven-urls']).toBeDefined();
    expect(pkg.scripts['verify:proven-urls']).not.toContain('--env-file');
    expect(pkg.scripts['verify:proven-urls']).toContain('--registry-only');
    // ⚠ Against the STRIPPED yaml: the header says "verify:proven-urls, NOT
    // verify:source-urls", which satisfied `workflow.toContain(...)` even with
    // the step mutated to call the wrong one. Mutation #11 escaped on exactly
    // that, and this is the repair.
    expect(yaml).toMatch(/npm run[^\n]*verify:proven-urls/);
    expect(yaml).not.toMatch(/npm run[^\n]*verify:source-urls/);
  });

  it('⛔⛔ carries NO service-role secret, and that is the point', () => {
    // The census RPCs are service_role only, revoked from anon with an
    // assertion that the revoke took. Adding the key here would partly undo
    // PR #90 — frozen-invariant-watch.yml disabled its own schedule rather
    // than do it. If this ever fails, read that file before "fixing" it.
    //
    // ⚠⚠ COMMENTS STRIPPED FIRST, and the first run of this test is why: the
    // workflow's header WARNS against adding that key by name, so a guard that
    // cannot tell prose from YAML fails on its own documentation — and the
    // cheapest way to "fix" it would be to delete the warning. Same rule as
    // `documentPublisherUrls.test.mjs`'s loader sweep.
    expect(yaml).not.toMatch(/SUPABASE_SERVICE_KEY|SUPABASE_SERVICE_ROLE_KEY/);
    // ⚠ And the warning itself must survive, or the next person re-opens this
    // by hand with no idea it was ever decided.
    expect(workflow).toMatch(/DO NOT "finish the job" by adding a SUPABASE_SERVICE_KEY/);
  });

  it('⚠⚠ tells a reader to re-ask an ARCHIVE replay before repairing it', () => {
    // Found on this gate's first run: a web.archive.org entry reported `dead`,
    // and a hand probe minutes later could not confirm it because the run had
    // just asked the Archive a dozen times and tripped its limiter. The gate
    // can trip the limiter it is then judged by. If this instruction is not in
    // the issue a human actually reads, the lesson reached no reader (#484).
    expect(workflow).toMatch(/web\.archive\.org.{0,40}REPLAY/s);
    expect(workflow).toMatch(/drains only on SILENCE/);
  });

  it('⚠ distinguishes inconclusive from a finding, and acts on both', () => {
    // 0 clean / 2 inconclusive / 10 finding — the checkScoFleetFiscalYear
    // convention. A workflow that only checked for "non-zero" would file a
    // network outage as a publisher deletion.
    expect(workflow).toContain("exit_code == '2'");
    expect(workflow).toContain("exit_code == '10'");
    expect(workflow).toMatch(/INCONCLUSIVE/);
  });
});

/**
 * ⚠ The judge is fed from the real registry, so its shape has to hold.
 */
describe('the registry feeds the judge what it reads', () => {
  it('every entry yields a url, and at least one is declared dead (positive control)', () => {
    const rows = Object.entries(PROVEN_DOCUMENT_URLS).map(([key, v]) => ({
      key, source_url: v.url, deadSince: v.deadSince || null,
    }));
    expect(rows.length).toBeGreaterThan(20);
    for (const r of rows) expect(r.source_url, r.key).toMatch(/^https:\/\//);
    // Without a dead entry the `returned` and `stillGone` paths are dead code
    // against the real corpus, and nobody would notice them rotting.
    expect(rows.filter((r) => r.deadSince).length).toBeGreaterThan(0);
  });
});
