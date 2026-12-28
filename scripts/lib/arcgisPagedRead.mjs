/**
 * Paging an ArcGIS FeatureServer layer, with a witness.
 *
 * ⭐ THE POINT OF THIS FILE IS THE WITNESS, NOT THE ORDER.
 *
 * This is the ArcGIS half of the invariant that
 * `tests/pagedReadOrdering.test.mjs` defends over PostgREST (`.range()`) and
 * `tests/socrataOffsetOrdering.test.mjs` over Socrata (`$offset`). All three
 * transports page by a numeric offset, and on all three a non-total sort order
 * lets the publisher break ties differently between the request for page N and
 * the request for page N+1 — so one row comes back twice and another is never
 * read. The two cancel: the ROW COUNT stays exactly right while the row SET is
 * wrong, a different wrong set each run. That is why this class of bug has now
 * been found seven times in this repo and never once by a count.
 *
 * ── ⚠⚠ WHAT WAS MEASURED HERE, 2026-12-28 ─────────────────────────────────
 *
 * `scripts/loadLACountySalaries.js` pages `resultOffset` over
 * `orderByFields: 'Department,Position_Title'`, which is nowhere near unique:
 * about 218 distinct pairs per 2,000-row page, so ties straddle essentially
 * every page boundary. On Socrata that exact shape lost rows. On this service
 * it does not, and the reason is worth writing down:
 *
 *   FY2024, the loader's own ordering   111,819 rows  111,819 distinct OBJECTID
 *   FY2025, the loader's own ordering   112,113 rows  112,113 distinct OBJECTID
 *   FY2024, orderByFields=Year          111,819 rows  111,819 distinct OBJECTID
 *            (every row a tie)          and OBJECTID ascending on 111,818 of
 *                                       111,818 adjacent steps
 *
 * The third probe is the one that settles it: handed a sort key that
 * distinguishes nothing, the service still returned every row exactly once, in
 * OBJECTID order. It appends its own `uniqueIdField` to the sort underneath, so
 * the order is total by construction. Within the loader's ordering, OBJECTIDs
 * ascend inside every tie group (1,781 tie-pairs on a sampled page, 0
 * inversions). Both years' paged sums equal the server-side `outStatistics`
 * sum to the dollar.
 *
 * ⚠⚠ SO WHY GUARD A READ THAT MEASURES CLEAN? Because that tie-break is the
 * SERVICE's implementation detail, not a promise in the request — and the
 * loader did not ask for OBJECTID at all, so if the behaviour ever changed,
 * nothing here could notice. The count would still match `returnCountOnly`,
 * the load would still report success, and the published total would be
 * plausible and wrong. That is precisely how occurrence #7 survived months of
 * green cron runs. Asking for one more field turns a service-side assumption
 * into something the loader checks for itself, every run.
 */

/** The layer's `uniqueIdField` — ArcGIS maintains it; it is the total order. */
export const OBJECT_ID = 'OBJECTID';

/**
 * `outFields` with the object id in it, however the caller spells the rest.
 *
 * ⚠ A paged read that does not SELECT the id cannot be checked. Keep this at
 * the one place the field list is built, so a later edit to the list cannot
 * quietly drop the witness.
 */
export function withObjectId(fields) {
  const list = Array.isArray(fields) ? fields : String(fields).split(',');
  const trimmed = list.map((f) => String(f).trim()).filter(Boolean);
  return trimmed.includes(OBJECT_ID) ? trimmed : [OBJECT_ID, ...trimmed];
}

/**
 * Refuse a paged ArcGIS read that is not whole.
 *
 * ⭐ THE DIAGNOSTIC IS DISTINCT IDS, NOT THE ROW COUNT — see the header. The
 * count is the thing that stays right while the data goes wrong.
 *
 * `expectedTotal` is the publisher's own `returnCountOnly` answer, taken
 * before the first page. Three distinct failures are possible and all three
 * are refused here:
 *
 *   • pages overlapping     distinct < rows read
 *   • a short read          rows read < expectedTotal (a page loop that
 *                           stopped early publishes a partial total — see
 *                           reference_interrupted_bulk_load_publishes_a_partial_total)
 *   • a missing witness     rows carrying no OBJECTID at all, which is what a
 *                           dropped `outFields` entry looks like from here
 *
 * ⚠ There is no "small read" exemption. Unlike Socrata's `:id`, OBJECTID costs
 * nothing extra to ask for and is present on every layer, so a one-page read
 * is checked too: `expectedTotal` makes a short read detectable in a way the
 * distinct count alone is not.
 */
export function assertArcgisPagedReadIsWhole(label, rows, expectedTotal) {
  const ids = rows.map((r) => r?.[OBJECT_ID]);
  const missing = ids.filter((id) => id === undefined || id === null).length;
  if (missing > 0) {
    throw new Error(
      `Refusing to load ${label}: ${missing.toLocaleString()} of ${rows.length.toLocaleString()} ` +
      `rows came back with no ${OBJECT_ID}, so the paged read cannot be checked at all. ` +
      `Ask for it in outFields (see withObjectId) — an unwitnessed paged read is exactly ` +
      `the shape that published a wrong, unreproducible total seven times before.`,
    );
  }

  const distinct = new Set(ids).size;
  if (distinct !== rows.length) {
    throw new Error(
      `Refusing to load ${label}: the paged read returned ${rows.length.toLocaleString()} rows ` +
      `carrying only ${distinct.toLocaleString()} distinct ${OBJECT_ID} values, so ` +
      `${(rows.length - distinct).toLocaleString()} row(s) were read twice and as many were ` +
      `never read at all. The COUNT would have looked right either way — only the membership ` +
      `is wrong — so this would have published a plausible, unreproducible total. The service ` +
      `tie-breaks on ${OBJECT_ID} underneath its orderByFields; if that has changed, page by ` +
      `${OBJECT_ID} explicitly.`,
    );
  }

  if (Number.isFinite(expectedTotal) && rows.length !== expectedTotal) {
    throw new Error(
      `Refusing to load ${label}: the publisher counts ${expectedTotal.toLocaleString()} rows ` +
      `but the paged read returned ${rows.length.toLocaleString()}. A loop that stops short ` +
      `publishes a partial total that looks like a real one.`,
    );
  }

  console.log(
    `  ${rows.length.toLocaleString()} rows, ${distinct.toLocaleString()} distinct ${OBJECT_ID} ` +
    `— the paged read is whole`,
  );
}
