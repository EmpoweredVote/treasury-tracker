#!/usr/bin/env node
/**
 * Emit the FY2011 Nebraska county audit documents as a TSV, for the paced
 * fetcher to walk.
 *
 * ⭐ WHY FY2011 AND WHY COUNTIES
 *
 * FY2011 is the LAST year the APA's query publishes figures (TRAP 3 in
 * scripts/lib/neApaExport.mjs) and the FIRST year its county report links are
 * at 100%. That overlap is the only place in this source where a document and
 * a known-correct figure for the same entity-year both exist. It is therefore
 * the only place an extractor aimed at FY2012+ can be VALIDATED rather than
 * trusted — see .planning/NE-FY2012-PDF-RECON.md.
 *
 * Counties, because the corpus probe measured them as the most machine-
 * readable slice (83-92% born-digital against 54% overall).
 *
 * ⚠ This reads the CACHED export bytes. It does not hit the APA. Re-fetch with
 * scripts/loadNeApa.mjs if the cache is cold.
 *
 * Usage:  node scripts/neApaDocList.mjs <fy> > cache/ne-<fy>/doc-list.tsv
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseExport } from './lib/neApaExport.mjs';

const FY = Number(process.argv[2] ?? 2011);

const EXPORT_CSV = path.join('cache', 'ne-apa', `Counties-${FY}.csv`);

function main() {
  if (!fs.existsSync(EXPORT_CSV)) {
    console.error(
      `Missing ${EXPORT_CSV}. The cached FY${FY} Counties export is the input ` +
      'here; run the loader once to populate cache/ne-apa/.');
    process.exitCode = 1;
    return;
  }
  const text = fs.readFileSync(EXPORT_CSV, 'utf8');
  const { entities } = parseExport(text, { subtype: 'Counties', fiscalYear: FY });

  const missing = entities.filter((e) => !e.reportUrl);
  if (missing.length) {
    // Not fatal: a county with no link simply has no document to extract from.
    console.error(`⚠ ${missing.length} of ${entities.length} counties have no report link.`);
  }

  process.stdout.write('name\tfy\turl\n');
  for (const e of entities) {
    if (!e.reportUrl) continue;
    process.stdout.write(`${e.name}\t${e.fiscalYear}\t${e.reportUrl}\n`);
  }
  console.error(`${entities.length - missing.length} documents listed.`);
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main();
