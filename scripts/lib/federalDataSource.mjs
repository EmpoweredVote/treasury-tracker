/**
 * Claiming the `treasury.data_sources` row a federal year's tree hangs off.
 *
 * ⛔⛔⛔ A FEDERAL YEAR CAN BE RE-SOURCED, AND THE OLD CODE COULD NOT SEE THAT.
 * The function lens has two loaders now — OMB's account-level file
 * (`api_type: 'xlsx_download'`) and the Monthly Treasury Statement
 * (`api_type: 'fiscal-data-api'`) — because OMB publishes a closed year months
 * after Treasury does. Each loader looked its data_source up INCLUDING
 * api_type, so each was blind to the other's row.
 *
 * ⚠⚠ The failure that creates is silent and late. FY2026 is read from the MTS
 * in December; OMB publishes it in the spring; somebody runs the OMB loader;
 * its lookup misses the MTS row, inserts a second data_source, and the US
 * entity now has TWO `operating` budgets for FY2026. Each loader's pre-delete
 * clears budgets by its OWN `data_source_id`, so neither removes the other's —
 * which is precisely why the duplicate would survive and why no existing gate
 * would have caught it at write time.
 *
 * ⭐ THE KEY IS (municipality, dataset_type, dataset_id). api_type is not part
 * of the identity of a year; it is a fact about where this year was read from
 * TODAY, and it is expected to change when a better publisher catches up. A
 * handover updates the row in place, so `budgets.data_source_id` keeps
 * pointing at the same source and the pre-delete sweeps the superseded tree.
 */

/**
 * Decide what to do with the data_source rows already matching a year.
 *
 * @param existing rows already matching (municipality, dataset_type, dataset_id)
 * @param want     the row this loader intends to write
 * @returns {{action:'insert'|'update', id:string|null, handover:{from:string,to:string}|null}}
 */
export function planDataSourceClaim(existing, want) {
  const rows = existing ?? [];

  // ⛔ The caller filters; this only refuses to paper over a bad filter. A plan
  // built from rows belonging to another year or another lens would hand back
  // an id that silently re-points a different dataset.
  for (const r of rows) {
    if (r.dataset_type != null && r.dataset_type !== want.dataset_type) {
      throw new Error(`planDataSourceClaim: row ${r.id} has dataset_type '${r.dataset_type}', wanted '${want.dataset_type}'`);
    }
    if (r.dataset_id != null && r.dataset_id !== want.dataset_id) {
      throw new Error(`planDataSourceClaim: row ${r.id} has dataset_id '${r.dataset_id}', wanted '${want.dataset_id}'`);
    }
  }

  if (rows.length > 1) {
    // Already duplicated. Picking one here is how it would stay duplicated.
    throw new Error(
      `planDataSourceClaim: ${rows.length} data_sources already match `
      + `${want.dataset_type}/${want.dataset_id} (${rows.map((r) => `${r.id}:${r.api_type}`).join(', ')}). `
      + 'Resolve by hand — one of these has a published tree hanging off it.',
    );
  }

  if (rows.length === 0) return { action: 'insert', id: null, handover: null };

  const row = rows[0];
  const handover = row.api_type !== want.api_type
    ? { from: row.api_type, to: want.api_type }
    : null;
  return { action: 'update', id: row.id, handover };
}

/**
 * The DB half: read the matching rows, decide, write, and report the handover
 * so the run SAYS when a year changed publisher rather than doing it quietly.
 */
export async function claimDataSource(supabase, want) {
  const { data: existing, error } = await supabase.schema('treasury').from('data_sources')
    .select('id, api_type, name, dataset_type, dataset_id')
    .eq('municipality_id', want.municipality_id)
    .eq('dataset_type', want.dataset_type)
    .eq('dataset_id', want.dataset_id);
  if (error) throw new Error(`data_source lookup: ${error.message}`);

  const plan = planDataSourceClaim(existing, want);
  if (plan.handover) {
    console.log(`  ⭐ HANDOVER: this year was last read from '${plan.handover.from}', now '${plan.handover.to}'.`);
    console.log('     Taking the existing data_source over in place, so the superseded tree is');
    console.log('     swept by the pre-delete rather than left beside the new one.');
  }

  const q = supabase.schema('treasury').from('data_sources');
  const { data: ds, error: wErr } = plan.action === 'update'
    ? await q.update(want).eq('id', plan.id).select().single()
    : await q.insert(want).select().single();
  if (wErr) throw new Error(`data_source ${plan.action}: ${wErr.message}`);
  if (!ds?.id) throw new Error(`data_source ${plan.action} returned no row`);
  return { ...ds, _plan: plan };
}
