import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CLASSIFICATION_ID,
  assertFiscalDataReadIsWhole,
  fetchFiscalDataAll,
  fetchFiscalDataLatest,
} from '../scripts/lib/fiscalDataPagedRead.mjs';

/**
 * THE FOURTH TRANSPORT — and the last one in the fleet with no guard.
 *
 * `tests/pagedReadOrdering.test.mjs` defends PostgREST (`.range()`),
 * `tests/socrataOffsetOrdering.test.mjs` defends Socrata (`$offset`),
 * `tests/arcgisPagedReadIsWhole.test.mjs` defends ArcGIS (`resultOffset`).
 * That last one ends by naming "bespoke portal paging" as the only transport
 * left uncovered. Derived by shape on 2026-12-29, that turned out to be ONE
 * API: `api.fiscaldata.treasury.gov`, paged `page[number]` in four federal
 * loaders. This is its guard.
 *
 * ⚠⚠ WHAT IS DIFFERENT HERE, AND WHY THE RULE IS DIFFERENT AGAIN.
 *
 * On Socrata the fix was the ORDER. On ArcGIS the order was already total and
 * the fix was a WITNESS. Here the order is also already total — measured
 * 2026-12-29, including the decisive probe of handing it `sort=record_date`
 * where all 811 rows of Table 5 tie, after which it still returned every row
 * exactly once over nine pages.
 *
 * ⛔⛔ The live defect was the other half of the fault: **the loop never ran.**
 * Table 5 holds ~811 rows against a hand-written `page[size]=900`, so the
 * paging code was dead, and every other federal read was a SINGLE request with
 * its own hand-picked cap — 200, 300, 400, 900 — that nothing compared to the
 * publisher's `total-count`. That is fault type (b) from
 * reference_paged_reads_need_total_order: *no paging loop at all, silently
 * capped*, the shape in which `verifyScRfa.mjs` once compared 1,000 of 1,170
 * rows and printed a tick.
 *
 * The invariant: a Fiscal Data read goes through `fetchFiscalDataAll`, and no
 * call site picks its own `page[size]`.
 */
describe('every Fiscal Data read goes through the guarded reader', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));

  /**
   * Every file that reads the Treasury Fiscal Data API. Derived, not listed.
   *
   * ⚠ Keyed on the SHAPE (the API host), never on a file name — the PostgREST
   * guard carries the scar from having been keyed on the cursor variable name
   * `from`, which left a whole unordered pager invisible rather than exempt.
   */
  function fiscalDataFiles() {
    const out = [];
    const dirs = [['scripts'], ['scripts', 'lib']];
    const fnDir = path.join(root, 'supabase', 'functions');
    if (existsSync(fnDir)) {
      for (const d of readdirSync(fnDir, { withFileTypes: true })) {
        if (d.isDirectory()) dirs.push(['supabase', 'functions', d.name]);
      }
    }
    for (const dir of dirs) {
      const d = path.join(root, ...dir);
      if (!existsSync(d)) continue;
      for (const f of readdirSync(d)) {
        if (!/\.(mjs|js|ts)$/.test(f)) continue;
        const rel = [...dir, f].join('/');
        // ⚠ The library and this test are the two places allowed to talk about
        // paging in the abstract. Everything else is a call site.
        if (rel.endsWith('lib/fiscalDataPagedRead.mjs')) continue;
        const raw = readFileSync(path.join(d, f), 'utf8');
        // ⚠⚠ STRIP COMMENTS FIRST. The loaders now explain in prose exactly
        // which `page[size]` they used to carry; a comment must never be read
        // as the code that sends it, in either direction.
        //
        // ⛔⛔ AND THE OBVIOUS STRIPPER IS WRONG HERE, WHICH COST A RUN. The
        // ArcGIS guard uses `/\/\/.*/g`, which is fine when the token being
        // derived on is `resultOffset`. The token here is a HOSTNAME, and
        // `https://…` contains `//` — so that regex deleted every URL in the
        // fleet and the derivation matched ZERO files. It did not fail loudly;
        // it passed every assertion below vacuously, which is precisely the
        // shape of guard this whole family of tests exists to refuse. The
        // vacuity check above is what caught it. Require that the `//` is not
        // preceded by a colon.
        const src = raw
          .replace(/(^|[^:])\/\/.*$/gm, '$1')
          .replace(/\/\*[\s\S]*?\*\//g, '');
        if (!/fiscaldata\.treasury\.gov/.test(src)) continue;
        out.push({ rel, src });
      }
    }
    return out;
  }

  it('finds the Fiscal Data readers at all, so this cannot pass vacuously', () => {
    const files = fiscalDataFiles();
    expect(files.length).toBeGreaterThan(0);
    // The four federal loaders, plus any registry data files that merely name
    // the host. Only the ones that actually fetch are asserted on below.
    expect(files.map((f) => f.rel).some((r) => r.includes('loadFederalAgencies'))).toBe(true);
  }, 30_000);

  it('⛔ no call site picks its own page[size]', () => {
    // ⭐ There is no exemption left, and there used to be one. The honest
    // single-row read ("what is the newest record_date?") is the only reason to
    // write `page[size]` by hand, and it now lives in `fetchFiscalDataLatest`
    // — which also owns the `sort` that makes "latest" mean anything. Three
    // call sites were spelling it out; a `page[size]=1` with no sort returns an
    // arbitrary row, not the newest one.
    for (const { rel, src } of fiscalDataFiles()) {
      const sized = src.match(/page(?:%5B|\[)size(?:%5D|\])/g) ?? [];
      expect(
        sized.length,
        `${rel} sets page[size] ${sized.length} time(s). A hand-picked cap that nothing ` +
        `compares to total-count is the silently-capped read this guard exists to remove — ` +
        `use fetchFiscalDataAll, or fetchFiscalDataLatest for a newest-row probe.`,
      ).toBe(0);
    }
  }, 30_000);

  /**
   * ⛔⛔ THE PER-FILE RULE WAS NOT ENOUGH, AND A MUTATION TEST IS WHAT SAID SO.
   *
   * The rule below used to be "this file calls the helper somewhere". Swapping
   * ONE guarded read in `loadFederalMTS.js` back to a bare
   * `(await (await fetch(url)).json()).data` passed it cleanly, because three
   * other reads in the same file still called the helper. That is the same
   * derivation gap `socrataOffsetOrdering.test.mjs` records as its rule #3 —
   * "find each helper … and check what every CALL passes there" — and it is why
   * the loaders now contain NO raw JSON read at all. `.json()` belongs to the
   * library; a federal loader that grows one has gone around the guard.
   *
   * ⚠ The legitimate non-API fetches in these files read HTML with `.text()`,
   * so this does not stand in their way.
   */
  it('⛔ no Fiscal Data loader reads JSON for itself — the per-file rule missed this', () => {
    for (const { rel, src } of fiscalDataFiles()) {
      expect(
        /\.json\s*\(\s*\)/.test(src),
        `${rel} calls .json() directly. Every Fiscal Data read goes through ` +
        `fiscalDataPagedRead.mjs, which checks the result against the publisher's own ` +
        `total-count; a raw read beside it is a call site with no witness.`,
      ).toBe(false);
    }
  }, 30_000);

  it('⛔ no call site pages page[number] by hand', () => {
    for (const { rel, src } of fiscalDataFiles()) {
      expect(
        /page(?:%5B|\[)number(?:%5D|\])/.test(src),
        `${rel} advances page[number] itself. Paging belongs to fetchFiscalDataAll, which `
        + `checks the result against the publisher's own total-count.`,
      ).toBe(false);
    }
  }, 30_000);

  it('every file that fetches the API uses the guarded reader', () => {
    for (const { rel, src } of fiscalDataFiles()) {
      // A data/registry file may NAME the host without fetching it.
      if (!/\bfetch\s*\(|fetchFiscalDataAll\s*\(/.test(src)) continue;
      expect(
        /fetchFiscalDataAll\s*\(/.test(src),
        `${rel} fetches ${'fiscaldata.treasury.gov'} without fetchFiscalDataAll`,
      ).toBe(true);
    }
  }, 30_000);
});

describe('assertFiscalDataReadIsWhole refuses each way a read goes wrong', () => {
  const rows = (ids) => ids.map((id) => ({ [CLASSIFICATION_ID]: String(id), v: 1 }));

  it('accepts a whole read', () => {
    expect(() => assertFiscalDataReadIsWhole('t', rows([1, 2, 3]), 3)).not.toThrow();
  });

  it('⛔ refuses a read that is short of the publisher’s count — the capped single request', () => {
    // This is the live shape: page[size]=900 against a table that grew past it.
    expect(() => assertFiscalDataReadIsWhole('t', rows([1, 2, 3]), 4))
      .toThrow(/publisher counts 4 rows but the read returned 3/);
  });

  it('⛔ refuses overlapping pages, where the COUNT is right and the membership is not', () => {
    expect(() => assertFiscalDataReadIsWhole('t', rows([1, 2, 2]), 3))
      .toThrow(/only 2 distinct/);
  });

  it('⛔ refuses rows with no witness field at all', () => {
    expect(() => assertFiscalDataReadIsWhole('t', [{ v: 1 }, { v: 2 }], 2))
      .toThrow(/came back with no classification_id/);
  });

  it('⛔ refuses a response carrying no total-count to check against', () => {
    expect(() => assertFiscalDataReadIsWhole('t', rows([1, 2]), NaN))
      .toThrow(/no numeric meta\['total-count'\]/);
  });

  it('⚠ checks the count alone where the endpoint has no key, rather than inventing one', () => {
    // v2/accounting/od/interest_expense has no classification_id. A guard that
    // demanded one would have to be switched off, and a switched-off guard is
    // worse than a narrower one.
    expect(() => assertFiscalDataReadIsWhole('t', [{ v: 1 }, { v: 2 }], 2, null)).not.toThrow();
    expect(() => assertFiscalDataReadIsWhole('t', [{ v: 1 }], 2, null))
      .toThrow(/publisher counts 2 rows but the read returned 1/);
  });
});

describe('fetchFiscalDataAll owns the paging', () => {
  /** A stub API holding `total` rows, served `pageSize` at a time. */
  const stub = (total, { pageSize = 500, duplicatePage2 = false } = {}) => {
    const calls = [];
    const impl = async (url) => {
      calls.push(url);
      const n = Number(/page%5Bnumber%5D=(\d+)/.exec(url)?.[1] ?? 1);
      const start = duplicatePage2 && n === 2 ? 0 : (n - 1) * pageSize;
      const data = [];
      for (let i = start; i < Math.min(start + pageSize, total) && data.length < pageSize; i += 1) {
        data.push({ [CLASSIFICATION_ID]: `c${i}` });
      }
      return { ok: true, json: async () => ({ data, meta: { 'total-count': String(total) } }) };
    };
    return { impl, calls };
  };

  it('reads a single page whole', async () => {
    const { impl, calls } = stub(100);
    const rows = await fetchFiscalDataAll('https://x/y?filter=a', { label: 't', fetchImpl: impl });
    expect(rows).toHaveLength(100);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('page%5Bsize%5D=500');
  });

  it('⭐ pages past its own page size — the loop that never ran in production', async () => {
    const { impl, calls } = stub(1200);
    const rows = await fetchFiscalDataAll('https://x/y?filter=a', { label: 't', fetchImpl: impl });
    expect(rows).toHaveLength(1200);
    expect(calls).toHaveLength(3);
  });

  it('⛔ refuses a caller that sets paging itself', async () => {
    const { impl } = stub(10);
    await expect(fetchFiscalDataAll('https://x/y?page%5Bsize%5D=900', { label: 't', fetchImpl: impl }))
      .rejects.toThrow(/already sets page\[size\] or page\[number\]/);
  });

  it('⛔ refuses a publisher that hands back the same page twice', async () => {
    const { impl } = stub(1000, { duplicatePage2: true });
    await expect(fetchFiscalDataAll('https://x/y?filter=a', { label: 't', fetchImpl: impl }))
      .rejects.toThrow(/distinct/);
  });

  it('⭐ fetchFiscalDataLatest sends the sort, so "latest" means something', async () => {
    const seen = [];
    const impl = async (url) => {
      seen.push(url);
      return { ok: true, json: async () => ({ data: [{ record_date: '2026-09-30' }] }) };
    };
    const row = await fetchFiscalDataLatest('https://x/y', { label: 't', fetchImpl: impl });
    expect(row.record_date).toBe('2026-09-30');
    expect(seen[0]).toContain('sort=-record_date');
    expect(seen[0]).toContain('page%5Bsize%5D=1');
  });

  it('⛔ fetchFiscalDataLatest refuses a caller that brings its own sort', async () => {
    const impl = async () => ({ ok: true, json: async () => ({ data: [{}] }) });
    await expect(fetchFiscalDataLatest('https://x/y?sort=record_date', { fetchImpl: impl }))
      .rejects.toThrow(/owns both/);
  });

  it('⛔ fetchFiscalDataLatest refuses an empty dataset rather than returning undefined', async () => {
    const impl = async () => ({ ok: true, json: async () => ({ data: [] }) });
    await expect(fetchFiscalDataLatest('https://x/y', { label: 't', fetchImpl: impl }))
      .rejects.toThrow(/returned no rows at all/);
  });

  it('⚠ cannot spin forever on a publisher that keeps returning rows', async () => {
    // Guarded on the PAGE NUMBER, not a row tally: a service that returned a
    // full page every time would otherwise run until memory went, and this
    // project has already lost one bulk load to memory pressure.
    const impl = async () => ({
      ok: true,
      json: async () => ({
        data: Array.from({ length: 500 }, (_, i) => ({ [CLASSIFICATION_ID]: `dup${i}` })),
        meta: { 'total-count': '5000' },
      }),
    });
    await expect(fetchFiscalDataAll('https://x/y?filter=a', { label: 't', fetchImpl: impl }))
      .rejects.toThrow();
  });
});
