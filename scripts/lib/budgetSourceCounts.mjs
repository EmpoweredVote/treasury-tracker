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

/**
 * The jsonb array treasury.budget_axis_source_counts() returns, folded into the Map stampBudgetAxes.mjs plans from:
 *   data_source -> { rows, years: Map('fy|startMonth' -> rows), current: { basis: Map, reporting_entity: Map } }
 * Each element is [data_source, fiscal_year, fiscal_year_start_month, basis, reporting_entity, rows]. Refuses any
 * other shape, so a changed function cannot feed the gate a wrong total.
 */
export function axisCountsFromRpc(arr) {
  if (!Array.isArray(arr)) {
    throw new Error(`budget_axis_source_counts: expected an array, got ${JSON.stringify(arr)?.slice(0, 80)}`);
  }
  const counts = new Map();
  for (const el of arr) {
    if (!Array.isArray(el) || el.length !== 6) {
      throw new Error(`budget_axis_source_counts: bad group ${JSON.stringify(el)?.slice(0, 120)}`);
    }
    const [source, fy, startMonth, basis, reportingEntity, n] = el;
    if (!Number.isSafeInteger(n) || n < 1) {
      throw new Error(`budget_axis_source_counts: bad count for ${source}: ${n}`);
    }
    if (!counts.has(source)) {
      counts.set(source, { rows: 0, years: new Map(), current: { basis: new Map(), reporting_entity: new Map() } });
    }
    const g = counts.get(source);
    g.rows += n;
    // ⚠ Keyed by (fiscal_year, start month): the unclosed-year rule cannot be answered by the year alone.
    // See scripts/lib/fiscalYearClosed.mjs.
    const fyKey = `${fy}|${startMonth ?? ''}`;
    g.years.set(fyKey, (g.years.get(fyKey) ?? 0) + n);
    g.current.basis.set(basis, (g.current.basis.get(basis) ?? 0) + n);
    g.current.reporting_entity.set(reportingEntity, (g.current.reporting_entity.get(reportingEntity) ?? 0) + n);
  }
  return counts;
}
