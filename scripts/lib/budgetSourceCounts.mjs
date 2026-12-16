// How scripts read treasury.budget_source_counts() (migration 20261216120000_budget_source_counts.sql).

/**
 * The jsonb object treasury.budget_source_counts() returns, as a Map. Refuses anything that is not
 * {string: non-negative integer}, so a changed function cannot feed the partition gate a wrong total.
 */
export function sourceCountsFromRpc(obj) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error(`budget_source_counts: expected an object, got ${JSON.stringify(obj)?.slice(0, 80)}`);
  }
  const counts = new Map();
  for (const [src, n] of Object.entries(obj)) {
    if (!Number.isSafeInteger(n) || n < 0) throw new Error(`budget_source_counts: bad count for ${src}: ${n}`);
    counts.set(src, n);
  }
  return counts;
}
