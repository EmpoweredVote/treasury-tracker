/**
 * Reading api.fiscaldata.treasury.gov whole, with a witness.
 *
 * ⭐ THE POINT OF THIS FILE IS THE WITNESS, NOT THE ORDER.
 *
 * This is the Treasury Fiscal Data half of the invariant that
 * `tests/pagedReadOrdering.test.mjs` defends over PostgREST (`.range()`),
 * `tests/socrataOffsetOrdering.test.mjs` over Socrata (`$offset`) and
 * `scripts/lib/arcgisPagedRead.mjs` over ArcGIS (`resultOffset`). Every one of
 * those transports pages by a number, and on every one a non-total sort order
 * lets the publisher break ties differently between the request for page N and
 * the request for page N+1 — so one row comes back twice and another is never
 * read. The two cancel: the ROW COUNT stays exactly right while the row SET is
 * wrong, a different wrong set each run. That is why this class of bug has been
 * found seven times in this repo and never once by a count.
 *
 * ── ⚠⚠ WHAT WAS MEASURED HERE, 2026-12-29 ─────────────────────────────────
 *
 * `scripts/loadFederalAgencies.js` paged MTS Table 5 like this, with no `sort`
 * anywhere in it:
 *
 *   baseUrl = …/mts_table_5?filter=record_date:eq:<d>&page[size]=900
 *   for (let page = 2; rows.length < totalCount; page++)
 *     fetch(`${baseUrl}&page[number]=${page}`)
 *
 * Measured against the live API on record_date 2026-09-30:
 *
 *   page[size]=900, the loader's own shape    811 rows, 1 page, 811 distinct
 *   page[size]=100, NO sort (loop forced)     811 rows, 9 pages, 811 distinct
 *   page[size]=100, sort=record_date          811 rows, 9 pages, 811 distinct
 *            (EVERY ROW TIES)
 *
 * …and the three runs returned the SAME MEMBERSHIP. The third probe is the one
 * that settles it, exactly as it was for ArcGIS: handed a sort key on which all
 * 811 rows tie, the service still returned every row exactly once. It appends
 * its own total order underneath, so paging is whole by construction.
 *
 * ⚠⚠ SO WHY GUARD A READ THAT MEASURES CLEAN? Two reasons, and the second is
 * the one that nearly bit.
 *
 * 1. That tie-break is the SERVICE's implementation detail, not a promise in
 *    the request. If it changed, the count would still reach `total-count`, the
 *    load would still report success, and the published tree would be plausible
 *    and wrong — precisely how occurrence #7 survived months of green runs.
 *
 * 2. ⛔⛔ **THE LOOP NEVER RAN, AND THAT IS NOT REASSURING — IT IS THE OTHER
 *    HALF OF THE FAULT.** Table 5 holds ~811 rows against a hard-coded
 *    `page[size]=900`, so `rows.length < totalCount` is false on the first
 *    check and the paging code has never executed in production. Every other
 *    federal read is a SINGLE request with its own hand-picked size — 200, 300,
 *    400, 900 — and nothing anywhere compares that number to the publisher's
 *    `total-count`. That is fault type (b) from
 *    reference_paged_reads_need_total_order: *no paging loop at all, silently
 *    capped*, which is how `verifyScRfa.mjs` shipped a check that compared
 *    1,000 of 1,170 rows and printed a tick.
 *
 *    Measured 2026-12-29, every federal read is inside its cap today:
 *
 *      T5  count 811  cap 900     T9  count 33  cap 200 / 300
 *      T3  count  57  cap 400     interest_expense  count 38  cap 900
 *
 *    T5 has sat at 809–815 for eight fiscal years, so the margin is ~10% and
 *    not trending. It is a margin, though, not a guarantee, and nothing checks
 *    it. ⭐ THAT IS WHAT THIS FILE REMOVES: the caller no longer picks a cap,
 *    and the read is compared to the publisher's own count every time.
 */

/** The MTS classification tables' row key — unique within one `record_date`. */
export const CLASSIFICATION_ID = 'classification_id';

/** `page[size]` this module uses. The caller does not get to choose. */
const PAGE_SIZE = 500;

/** A caller must not pre-set paging; that is the whole point. */
const CALLER_SET_PAGING = /page(%5B|\[)(size|number)(%5D|\])/i;

/**
 * Refuse a Fiscal Data read that is not whole.
 *
 * ⭐ THE DIAGNOSTIC IS DISTINCT IDS AND THE PUBLISHER'S OWN COUNT — never the
 * row count on its own, which is the thing that stays right while the data goes
 * wrong.
 *
 * Three distinct failures, all refused here:
 *
 *   • pages overlapping   distinct < rows read
 *   • a short or capped   rows read !== the publisher's `total-count`; this is
 *     read                the one that catches a single request whose
 *                         `page[size]` is smaller than the table
 *   • a missing witness   rows carrying no `key` at all, which is what a
 *                         renamed or absent id field looks like from here
 *
 * ⚠ `key` is optional because not every Fiscal Data endpoint has a classifier:
 * `v2/accounting/od/interest_expense` has none, and inventing one would be
 * worse than checking the count alone. Where there is no key, the count check
 * still catches the capped read, which is the failure that is actually live.
 */
export function assertFiscalDataReadIsWhole(label, rows, totalCount, key = CLASSIFICATION_ID) {
  if (!Number.isFinite(totalCount)) {
    throw new Error(
      `Refusing to load ${label}: the response carried no numeric meta['total-count'], so ` +
      `there is nothing to check the read against. An unwitnessed paged read is exactly the ` +
      `shape that published a wrong, unreproducible total seven times before.`,
    );
  }

  if (rows.length !== totalCount) {
    throw new Error(
      `Refusing to load ${label}: the publisher counts ${totalCount.toLocaleString()} rows but ` +
      `the read returned ${rows.length.toLocaleString()}. Either a page loop stopped short, or ` +
      `a single request was capped by its own page[size] — and a read that stops short ` +
      `publishes a partial total that looks exactly like a real one.`,
    );
  }

  if (!key) {
    console.log(`  ${rows.length.toLocaleString()} rows, matching the publisher's count — the read is whole`);
    return;
  }

  const ids = rows.map((r) => r?.[key]);
  const missing = ids.filter((id) => id === undefined || id === null).length;
  if (missing > 0) {
    throw new Error(
      `Refusing to load ${label}: ${missing.toLocaleString()} of ${rows.length.toLocaleString()} ` +
      `rows came back with no ${key}, so the read cannot be checked for overlap at all. If the ` +
      `publisher renamed that field, name the new one — do not drop the witness.`,
    );
  }

  const distinct = new Set(ids).size;
  if (distinct !== rows.length) {
    throw new Error(
      `Refusing to load ${label}: the read returned ${rows.length.toLocaleString()} rows carrying ` +
      `only ${distinct.toLocaleString()} distinct ${key} values, so ` +
      `${(rows.length - distinct).toLocaleString()} row(s) were read twice and as many were never ` +
      `read at all. The COUNT would have looked right either way — only the membership is wrong — ` +
      `so this would have published a plausible, unreproducible total. The service appends its own ` +
      `total order underneath; if that has changed, page by ${key} explicitly.`,
    );
  }

  console.log(
    `  ${rows.length.toLocaleString()} rows, ${distinct.toLocaleString()} distinct ${key} ` +
    `— the read is whole`,
  );
}

/**
 * Read every row a Fiscal Data query matches, and prove it.
 *
 * ⭐ PAGING IS NO LONGER SOMETHING A CALLER CAN GET WRONG, which is the lesson
 * #502 drew on the Socrata side: there, `fetchAll()` stopped taking an order at
 * all rather than taking one a caller could forget. Here the caller passes a
 * query with NO paging on it; this function owns `page[size]` and
 * `page[number]`, reads until the publisher's own `total-count` is satisfied,
 * and refuses anything else.
 *
 * ⚠ `url` must carry no `page[size]` / `page[number]`. A caller that sets one
 * is reintroducing the hand-picked cap this module exists to remove, so it is
 * refused rather than quietly overridden.
 */
export async function fetchFiscalDataAll(url, { label, key = CLASSIFICATION_ID, fetchImpl = fetch } = {}) {
  const name = label ?? url;
  if (CALLER_SET_PAGING.test(url)) {
    throw new Error(
      `Refusing to read ${name}: the URL already sets page[size] or page[number]. Pass the query ` +
      `without paging — a hand-picked page size that nothing compares to total-count is the ` +
      `silently-capped read this module exists to remove.`,
    );
  }

  const base = `${url}${url.includes('?') ? '&' : '?'}page%5Bsize%5D=${PAGE_SIZE}`;

  const read = async (pageNumber) => {
    const target = pageNumber === 1 ? base : `${base}&page%5Bnumber%5D=${pageNumber}`;
    const res = await fetchImpl(target);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${target}`);
    return res.json();
  };

  const first = await read(1);
  const totalCount = Number(first?.meta?.['total-count']);
  const rows = [...(first?.data ?? [])];

  // ⚠ The guard on the loop is the PAGE NUMBER, not a row tally. A publisher
  // that returned the same page forever would otherwise spin until memory ran
  // out — and this project has already had one bulk load killed by memory
  // pressure (reference_interrupted_bulk_load_publishes_a_partial_total).
  const maxPages = Number.isFinite(totalCount) ? Math.ceil(totalCount / PAGE_SIZE) + 1 : 2;
  for (let pageNumber = 2; rows.length < totalCount && pageNumber <= maxPages; pageNumber += 1) {
    const d = await read(pageNumber);
    const batch = d?.data ?? [];
    if (!batch.length) break;
    rows.push(...batch);
  }

  assertFiscalDataReadIsWhole(name, rows, totalCount, key);
  return rows;
}

/**
 * The newest row of a dataset — "what is the latest `record_date`?".
 *
 * ⭐ THIS IS THE ONE HONEST SINGLE-ROW READ, and it lives here so that it
 * cannot be written without its sort. `page[size]=1` with NO sort does not
 * return "the latest" — it returns whichever row the publisher happened to put
 * first, which is the same undefined-order fault as an unsorted page, wearing
 * its smallest possible mask. Three call sites were spelling this by hand.
 *
 * ⚠ Returns the row, never an array, and throws if the dataset is empty: a
 * caller reaching for `.data[0]` of an empty response gets `undefined` and
 * publishes it.
 */
export async function fetchFiscalDataLatest(url, { label, fetchImpl = fetch } = {}) {
  const name = label ?? url;
  if (CALLER_SET_PAGING.test(url) || /[?&]sort=/.test(url)) {
    throw new Error(
      `Refusing to read ${name}: pass the query without sort or paging — this helper owns both, ` +
      `because a "latest row" read that forgets its sort silently returns an arbitrary row.`,
    );
  }
  const target = `${url}${url.includes('?') ? '&' : '?'}sort=-record_date&page%5Bsize%5D=1`;
  const res = await fetchImpl(target);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${target}`);
  const body = await res.json();
  const row = body?.data?.[0];
  if (!row) throw new Error(`Refusing to use ${name}: the dataset returned no rows at all.`);
  return row;
}
