# Iowa DOM Counties Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Load Iowa DOM datasets 936/937/938/939 — all 99 Iowa counties, actual and adopted, revenue and expenditure — into Treasury Tracker as drillable trees keyed on `county_fips_code`.

**Architecture:** A declarative column map per dataset names the root, each parent and its children, the contra columns, and the columns excluded as non-revenue/non-expenditure. One generic reader walks a wide (pivoted) row through that map and emits a tree. Parent-equals-sum-of-children falls out as a single gate that runs on every parent of every row.

**Tech Stack:** Node 22 ESM, vitest, `@supabase/supabase-js`, the existing `treasury_sync_city_budget` RPC.

**Spec:** `docs/superpowers/specs/2026-12-02-iowa-dom-counties-design.md`

## Global Constraints

- **Never** run `count(*)`, `sum()`, `count(distinct …)` or any unfiltered aggregate on `treasury.budgets`, `treasury.budget_categories`, `treasury.transactions`. Use `pg_class.reltuples` for estimates.
- **Never** page an RPC that scans a whole table with `.range()` — page by key.
- A script a test imports carries **NO SHEBANG** (Vite's shebang strip breaks on CRLF — `tests/waSao.test.mjs` enforces this).
- A test must **never** read gitignored `cache/`.
- `treasury.budgets` has **both** `basis` and `accounting_basis`. `stampBudgetAxes.mjs` writes `basis`.
- `EXPECTED_ROWS` and `EXPECTED_BASIS_ROWS` are **measured after the last write, never predicted**, in house style: rows / DISTINCT ids / strings / entities, with `rows == DISTINCT ids`.
- Registry patterns must be **byte-identical** across `fundScopeRegistry`, `basisRegistry`, `auditGradeRegistry` (`npm run verify:registry-parity`).
- Identity key is **`county_fips_code`**. `county_number` is unstable (`01` vs `1`, 108 values for 99 counties in 938) and must never be used for lookup.
- **A blank money cell is `0`, never a reason to skip a row.** `refunded_debt_escrow` is blank for all 99 counties in 939 FY2005–2007; read as 0, all 2,277 rows tie.
- **A skipped check is not a passed check.** The tie gate reports its own check count and that count must equal `rows × parents` exactly. The prototype's "100% clean" hid 297 unperformed checks.
- **Store the publisher's figure at every level; derive nothing.** Every parent is a published column. On the twelve rows of spec §5.4 the stored parent will not equal its children — that is true to source and intended.
- ⚠⚠ **Daily Disk IO budget is the binding scheduling constraint, not row count.** Family A cost ~17.5 GB for 18,884 rows. Run one measured pilot, read `extensions.pg_stat_statements`, split across days from the measurement. Never predict it.
- Branch and open a PR; never push to `main`. Never merge the PR.
- Citation is `https://data.iowa.gov/catalog/dataset/<id>`. The presigned archive URL expires and must never be cited.
- Frozen-figure invariant: 62,587 rows / digest `60098de6`.

## Review Focus

Five input classes the spec implies that no task's happy path exercises. Each has its test pinned to the task that owns the code.

1. **A money cell that is blank, not zero.** A county that filed no value for a category. A blank must become `0` and still let its parent tie — not `NaN`, not a dropped node that makes the parent fail. *(Task 2)*
2. **`county_fips_code` losing its leading zero or arriving as a number.** `19001` read as the number `19001` still matches, but a FIPS beginning `0` would not — and a numeric coercion anywhere in the chain silently changes the key. The key must be read and compared as a trimmed string. *(Task 5)*
3. **A county-year where every category is zero.** Indistinguishable from "did not file". The city loader refuses to write `$0` rather than assert a county spent nothing; counties must behave the same. *(Task 6)*
4. **A county present in one dataset but absent from another.** The four files have four different FY windows; a per-dataset coverage check must not demand a county appear in a year its dataset does not cover. *(Task 4)*
5. **A negative parent.** A county whose contra deductions exceed its gross levy makes `net_current_property_taxes` negative. It must survive pruning and tie, not be dropped as falsy. *(Task 3)*

---

## File Structure

| File | Responsibility |
|------|----------------|
| `scripts/fetchIaDomCounty.mjs` (new) | Download the four archives; record `lastUpdated` and `zipBytes` per dataset |
| `scripts/lib/iaDomCounty.mjs` (new) | Descriptors, column maps, FY windows, `money`, `unpivot`, `buildCountyTree`, gates |
| `scripts/buildIaDomCountyEntities.mjs` (new) | Generate the county registry from the publisher's own files. **No shebang.** |
| `scripts/data/iaDomCountyEntities.mjs` (generated) | 99 counties keyed on `county_fips_code`, with aliases |
| `scripts/data/iaDomCountyFamilies.mjs` (new) | The four registry patterns, defined once, imported by all three axis registries |
| `scripts/loadIaDomCounty.mjs` (new) | Dry-run and `--commit` load through `treasury_sync_city_budget` |
| `scripts/data/fundScopeRegistry.mjs` · `basisRegistry.mjs` · `auditGradeRegistry.mjs` | +4 entries each, imported from the families module |
| `scripts/data/fundScopeExpectations.mjs` · `scripts/stampBudgetAxes.mjs` | +4 `EXPECTED_ROWS` / `EXPECTED_BASIS_ROWS` keys |

---

### Task 1: Fetch the four county archives

**Files:**
- Create: `scripts/fetchIaDomCounty.mjs`
- Test: `tests/iaDomCountyFetch.test.mjs`

**Interfaces:**
- Produces: `COUNTY_IDS = Object.freeze([936, 937, 938, 939])`; `CATALOG_URL`; `DEFAULT_DIR`; `countyRowsUrl(id: number) -> string`; `fetchCountyMeta(id: number, dir?: string) -> Promise<{lastUpdated: string, zipBytes: number}>`

- [ ] **Step 1: Write the failing tests**

```js
test('countyRowsUrl builds the publisher URL for each county dataset', () => {
  expect(countyRowsUrl(936)).toBe('https://idh-be.iowa.gov/api/v1/datasets/936/rows.csv');
});

test('countyRowsUrl refuses a dataset that is not a county dataset', () => {
  expect(() => countyRowsUrl(923)).toThrow(/not a county dataset/);
});

test('fetchCountyMeta binds lastUpdated to the bytes it describes', async () => {
  // meta written for a 500-byte archive must not be accepted beside a 900-byte one
  await expect(readCountyMeta(936, dirWithMismatchedZip)).rejects.toThrow(/zipBytes/);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run tests/iaDomCountyFetch.test.mjs`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the fetcher**

Model it on `scripts/fetchIaDomByFund.mjs`. ⚠ The catalogue endpoint **301-redirects to the same URL with a trailing slash and returns 0 bytes without `-L`/redirect following** — `fetch` follows by default, but any curl-based diagnostic must pass `-L`. Write the `.zip` **before** the `.meta.json`, and record `zipBytes` so a stale date cannot sit beside fresh bytes.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/iaDomCountyFetch.test.mjs`
Expected: PASS.

- [ ] **Step 5: Fetch the real archives and record their sizes in the commit message**

Run: `node scripts/fetchIaDomCounty.mjs`
Expected: four `.zip` + four `.meta.json`. Sizes are ~229KB/268KB/204KB/402KB.

- [ ] **Step 6: Commit**

```bash
git add scripts/fetchIaDomCounty.mjs tests/iaDomCountyFetch.test.mjs
git commit -m "feat(ia): fetch the four Iowa DOM county datasets"
```

---

### Task 2: The declarative column maps

**Files:**
- Create: `scripts/lib/iaDomCounty.mjs`
- Test: `tests/iaDomCountyMap.test.mjs`

**Interfaces:**
- Produces: `COUNTY_DATASETS` (descriptor per id: `{id, title, landingUrl, side, basis, axis, keyCol, root, parents, contra, excluded}`); `money(raw) -> number`; `FY_WINDOW_COUNTY`; `inWindowCounty(id, fy) -> boolean`

The maps' exact contents are in spec §5.3 and §8.4. `side` is `'revenue'` for 936/937 and `'operating'` for 938/939; `basis` is `'actual'` for 936/938 and `'adopted'` for 937/939; `keyCol` is `'county_fips_code'` for **all four**.

- [ ] **Step 1: Write the failing tests**

```js
test('every mapped column exists in the real file, for all four datasets', () => {
  for (const id of COUNTY_IDS) {
    const header = readHeader(id);               // from the fetched archive
    for (const col of mappedColumns(COUNTY_DATASETS[id])) expect(header).toContain(col);
  }
});

test('every numeric column in the real file is mapped or explicitly excluded', () => {
  // This is the gate against a publisher adding a column we silently ignore.
  for (const id of COUNTY_IDS) expect(unmappedNumericColumns(id)).toEqual([]);
});

test('money reads a blank cell as 0, not NaN', () => {
  expect(money('')).toBe(0);
  expect(money(null)).toBe(0);
  expect(money(undefined)).toBe(0);
});

test('money refuses a cell that is not a number', () => {
  expect(() => money('n/a')).toThrow(/not a number/);
});

test('939 FY2005-2007 blank refunded_debt_escrow reads as 0 and the row still ties', () => {
  // The column did not exist before FY2008: blank for all 99 counties in each of the 3 years.
  // Read as 0, all 2,277 rows of 939 tie. A single map is correct for all 23 years.
  const row = realRow(939, 'ADAIR', 2005);
  expect(row.refunded_debt_escrow).toBe('');
  expect(money(row.refunded_debt_escrow)).toBe(0);
});

test('FY2027 is out of window for 939 and FY2026 is out of window for 937', () => {
  expect(inWindowCounty(939, 2027)).toBe(false);
  expect(inWindowCounty(937, 2026)).toBe(false);
  expect(inWindowCounty(939, 2026)).toBe(true);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run tests/iaDomCountyMap.test.mjs`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the descriptors, maps and `money`**

`money` follows `scripts/lib/iaDomByFund.mjs:379` exactly. `FY_WINDOW_COUNTY` starts with **936: 2010–2025, 937: 2010–2025, 938: 2010–2025, 939: 2005–2026** — 937's FY2026 and 939's FY2027 are excluded pending Task 8's measurement, each with a comment saying so.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/iaDomCountyMap.test.mjs`
Expected: PASS, including "every numeric column is mapped" on all four real files.

- [ ] **Step 5: Commit**

```bash
git add scripts/lib/iaDomCounty.mjs tests/iaDomCountyMap.test.mjs
git commit -m "feat(ia): declarative column maps for the four county datasets"
```

---

### Task 3: Build a tree from one wide row

**Files:**
- Modify: `scripts/lib/iaDomCounty.mjs`
- Test: `tests/iaDomCountyTree.test.mjs`

**Interfaces:**
- Consumes: `COUNTY_DATASETS`, `money` from Task 2
- Produces: `buildCountyTree(row: Record<string,string>, descriptor) -> {total: number, children: {name, amount, children}[]}`; `NODE_LABELS` (column → reader-facing label)

- [ ] **Step 1: Write the failing tests**

```js
test('builds the four-level revenue tree for one county-year', () => {
  const t = buildCountyTree(adairFy2025Row, COUNTY_DATASETS[936]);
  const sub = t.children.find((c) => c.name === 'Subtotal revenues');
  const net = sub.children.find((c) => c.name === 'Net current property taxes');
  expect(net.children.map((c) => c.name)).toEqual([
    'Taxes levied on property', 'Less: uncollected delinquent', 'Less: credits to taxpayers',
  ]);
});

test('contra columns are stored as negatives so children sum to their parent', () => {
  const net = netNodeFor(adairFy2025Row);
  expect(net.children[1].amount).toBeLessThan(0);
  expect(sum(net.children.map((c) => c.amount))).toBeCloseTo(net.amount, 2);
});

test('a contra column already published negative is not double-negated', () => {
  // 3 of 1,345 rows publish these already negative; normalise by direction, not by assuming a sign
  const net = netNodeFor(rowWithNegativeContra);
  expect(net.children[1].amount).toBeLessThan(0);
  expect(sum(net.children.map((c) => c.amount))).toBeCloseTo(net.amount, 2);
});

test('a negative parent survives pruning', () => {   // Review Focus 5
  const net = netNodeFor(rowWhereDeductionsExceedLevy);
  expect(net.amount).toBeLessThan(0);
  expect(net.children).toHaveLength(3);
});

test('an excluded column never appears anywhere in the tree', () => {
  const names = allNodeNames(buildCountyTree(adairFy2026BudgetRow, COUNTY_DATASETS[937]));
  expect(names).not.toContain('Beginning fund balances');
  expect(names).not.toContain('Total resources');
});

test('a column that is a parent is never emitted as a leaf', () => {
  const t = buildCountyTree(adairFy2025Row, COUNTY_DATASETS[936]);
  expect(leafNames(t)).not.toContain('Subtotal revenues');
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run tests/iaDomCountyTree.test.mjs`
Expected: FAIL — `buildCountyTree` is not defined.

- [ ] **Step 3: Implement `buildCountyTree` and `NODE_LABELS`**

`total` is read from the descriptor's `root` column — the publisher's own grand total — while children are built from the map, so the Task 4 tie can genuinely fail. Labels are hand-written reader-facing English (`mental_health_id_dd` → `Mental health, ID & DD`), not title-cased column names.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/iaDomCountyTree.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/lib/iaDomCounty.mjs tests/iaDomCountyTree.test.mjs
git commit -m "feat(ia): build county trees from wide rows, contra lines as negatives"
```

---

### Task 4: The gates

**Files:**
- Modify: `scripts/lib/iaDomCounty.mjs`
- Test: `tests/iaDomCountyGates.test.mjs`

**Interfaces:**
- Produces: `tieGate(rows, descriptor) -> {checked: number, failures: {county, fy, parent, delta}[]}`; `KNOWN_TIE_FAILURES`; `coverageGate(byFy) -> {fy, count}[]`; `identityGate(writtenFips) -> {duplicates: string[], count: number}`; `COUNTY_COUNT = 99`

- [ ] **Step 1: Write the failing tests**

```js
test('the tie gate reproduces exactly the twelve known publisher failures', () => {
  const found = [936, 938].flatMap((id) => tieGate(realRows(id), COUNTY_DATASETS[id]).failures);
  expect(found).toHaveLength(12);
  expect(found.map((f) => `${f.county} FY${f.fy}`)).toContain('MONTGOMERY FY2012');
});

test('both budgeted datasets tie perfectly', () => {
  for (const id of [937, 939]) expect(tieGate(realRows(id), COUNTY_DATASETS[id]).failures).toEqual([]);
});

test('a NEW tie failure blocks, a known one does not', () => {
  expect(blockingTieFailures(withOneInjectedFailure)).toHaveLength(1);
  expect(blockingTieFailures(realRows(936))).toEqual([]);
});

test('the tie gate performs every check and says how many it ran', () => {
  // 297 checks were silently skipped by the prototype. A gate that declines a check fails.
  const r = tieGate(realRows(939), COUNTY_DATASETS[939]);
  expect(r.checked).toBe(2277 * 2);          // rows x parents, exactly
  expect(r.failures).toEqual([]);
});

test('the coverage gate flags a year that does not hold 99 counties', () => {
  expect(coverageGate({ 2024: 99, 2025: 98 })).toEqual([{ fy: 2025, count: 98 }]);
});

test('the coverage gate does not demand a county in a year its dataset omits', () => {  // Review Focus 4
  expect(coverageGate(coverageFor(936))).toEqual([]);   // 936 is FY2010-2025 only
});

test('the identity gate catches two FIPS codes resolving to one entity', () => {
  expect(identityGate(['19001', '19001']).duplicates).toEqual(['19001']);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run tests/iaDomCountyGates.test.mjs`
Expected: FAIL — `tieGate` is not defined.

- [ ] **Step 3: Implement the gates**

`KNOWN_TIE_FAILURES` is the twelve rows of spec §5.4, each as `{dataset, county, fy, parent}` with its Δ in a comment. Tolerance is `$1.00`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/iaDomCountyGates.test.mjs`
Expected: PASS — 12 known failures found, 0 blocking.

- [ ] **Step 5: Commit**

```bash
git add scripts/lib/iaDomCounty.mjs tests/iaDomCountyGates.test.mjs
git commit -m "feat(ia): county tie, coverage and identity gates"
```

---

### Task 5: The county entity registry

**Files:**
- Create: `scripts/buildIaDomCountyEntities.mjs` (**no shebang**), `scripts/data/iaDomCountyEntities.mjs` (generated), `scripts/seedIaCounties.mjs`
- Test: `tests/iaDomCountyEntities.test.mjs`

⚠ **`ensureMunicipality` cannot create these.** It passes no `geoid`, so counties minted through it
land with `geoid` NULL and `population` 0. `scripts/seedIaCounties.mjs` follows
`scripts/seedHiCounties.mjs` — a direct upsert carrying `geoid`, `geoid_basis`, `population` and
`population_year`. The loader looks entities up and **never creates them**.

**Interfaces:**
- Produces: `IA_COUNTY_ENTITIES` (frozen array of `{fips, name, aliases, countyNumber}`); `iaEntityByFips(fips: string) -> entity | undefined`; `buildCountyEntities(dir?) -> entity[]`

- [ ] **Step 1: Write the failing tests**

```js
test('the registry holds exactly 99 counties', () => {
  expect(IA_COUNTY_ENTITIES).toHaveLength(99);
});

test('every FIPS is a 5-digit string beginning 19', () => {   // Review Focus 2
  for (const e of IA_COUNTY_ENTITIES) expect(e.fips).toMatch(/^19\d{3}$/);
});

test('lookup is by trimmed string and a numeric key does not silently match', () => {
  expect(iaEntityByFips(' 19001 ')).toBeUndefined();   // caller must trim; a bare Map.get must not guess
  expect(iaEntityByFips('19001').name).toBe('Adair County');
});

test('both published spellings resolve to one county', () => {
  const adair = iaEntityByFips('19001');
  expect(adair.aliases).toEqual(expect.arrayContaining(['ADAIR', 'Adair']));
});

test('no FIPS maps to two names and no name maps to two FIPS', () => {
  expect(new Set(IA_COUNTY_ENTITIES.map((e) => e.name)).size).toBe(99);
});

test('county_number is recorded but is NOT the key', () => {
  // 938 publishes counties 1-9 as both "01" and "1"; keying on it forks 9 counties
  expect(IA_COUNTY_ENTITIES.every((e) => typeof e.countyNumber === 'string')).toBe(true);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run tests/iaDomCountyEntities.test.mjs`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the generator and generate the file**

Model on `scripts/buildIaDomEntities.mjs`. Read all four archives; key on `county_fips_code` read as a **trimmed string**; `name` is the house form `Adair County` (title-case the publisher's spelling, append ` County`); keep every raw spelling in `aliases`. Sorted by FIPS so a rebuild with unchanged input produces an unchanged file.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/iaDomCountyEntities.test.mjs`
Expected: PASS — 99 counties.

- [ ] **Step 5: Commit**

```bash
git add scripts/buildIaDomCountyEntities.mjs scripts/data/iaDomCountyEntities.mjs tests/iaDomCountyEntities.test.mjs
git commit -m "feat(ia): county entity registry keyed on county_fips_code"
```

---

### Task 6: The loader (dry run)

**Files:**
- Create: `scripts/loadIaDomCounty.mjs`
- Test: `tests/iaDomCountyLoad.test.mjs`

**Interfaces:**
- Consumes: everything from Tasks 2–5
- Produces: `dataSourceString(descriptor, fiscalYear) -> string`; `axesFor(descriptor) -> object`; `planCountyYear(rows, descriptor, fy) -> {rows: object[], skipped: object[]}`

- [ ] **Step 1: Write the failing tests**

```js
test('the data_source string names the dataset, axis, year and basis', () => {
  expect(dataSourceString(COUNTY_DATASETS[936], 2025))
    .toBe('Iowa DOM County Actual Revenues by Type — Revenue by Type (FY2025 actual, total governmental)');
});

test('fund_scope is total_governmental and basis follows the dataset', () => {
  expect(axesFor(COUNTY_DATASETS[936])).toMatchObject({ fund_scope: 'total_governmental', basis: 'actual' });
  expect(axesFor(COUNTY_DATASETS[939])).toMatchObject({ basis: 'adopted' });
});

test('fiscal_year_start_month is 7', () => {
  expect(axesFor(COUNTY_DATASETS[936]).fiscal_year_start_month).toBe(7);
});

test('an all-zero county-year is skipped, never written as $0', () => {   // Review Focus 3
  const { rows, skipped } = planCountyYear([allZeroCountyRow], COUNTY_DATASETS[936], 2025);
  expect(rows).toHaveLength(0);
  expect(skipped[0].reason).toBe('all_zero');
});

test('an unregistered FIPS refuses the whole run and strands no entity', () => {
  expect(() => commitCountyYear([unknownFipsRow], COUNTY_DATASETS[936], 2025))
    .toThrow(/unregistered county FIPS/);
});

test('a fiscal year outside the window refuses rather than loading', () => {
  expect(() => planCountyYear(rowsFy2027, COUNTY_DATASETS[939], 2027)).toThrow(/out of window/);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run tests/iaDomCountyLoad.test.mjs`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the loader**

Model on `scripts/loadIaDomByFund.mjs`. Reuse `toDbNode` from it. Writes through `treasury_sync_city_budget` with the argument shape at `scripts/loadIaDomByFund.mjs:534-548`. ⚠ **The RPC reports failure inside a successful call** — check `classifySyncResult`, not just the transport error. ⚠ Refuse on unregistered FIPS **before** the all-zero skip, so a typo cannot be absorbed as a skip.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/iaDomCountyLoad.test.mjs`
Expected: PASS.

- [ ] **Step 5: Dry-run the full sweep and read the gate report**

Run: `node scripts/loadIaDomCounty.mjs --dataset 936` (no `--commit`)
Expected: 99 counties × 16 years planned, 12 known tie failures reported, 0 blocking.

- [ ] **Step 6: Commit**

```bash
git add scripts/loadIaDomCounty.mjs tests/iaDomCountyLoad.test.mjs
git commit -m "feat(ia): county loader with dry-run gate report"
```

---

### Task 7: Registry families and the three axis registries

**Files:**
- Create: `scripts/data/iaDomCountyFamilies.mjs` (**no shebang**)
- Modify: `scripts/data/fundScopeRegistry.mjs`, `scripts/data/basisRegistry.mjs`, `scripts/data/auditGradeRegistry.mjs`
- Test: `tests/iaDomCountyRegistry.test.mjs`

**Interfaces:**
- Produces: `COUNTY_FAMILIES` — four entries keyed `ia-dom-county-rev-actual`, `ia-dom-county-rev-adopted`, `ia-dom-county-exp-actual`, `ia-dom-county-exp-adopted`, each `{pattern: RegExp, scope, basis, auditGrade}`

- [ ] **Step 1: Write the failing tests**

```js
test('each pattern matches its own data_source strings and no other family', () => {
  for (const [name, fam] of Object.entries(COUNTY_FAMILIES)) {
    expect(sampleStringsFor(name).every((s) => fam.pattern.test(s))).toBe(true);
    expect(sampleStringsFor(name).some((s) => otherPatterns(name).some((p) => p.test(s)))).toBe(false);
  }
});

test('years are ENUMERATED, so an out-of-window year is not adopted', () => {
  expect(COUNTY_FAMILIES['ia-dom-county-exp-adopted'].pattern.test(stringFor(939, 2027))).toBe(false);
});

test('no county pattern matches any CITY data_source string', () => {
  for (const fam of Object.values(COUNTY_FAMILIES)) {
    expect(cityDataSourceSamples().some((s) => fam.pattern.test(s))).toBe(false);
  }
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run tests/iaDomCountyRegistry.test.mjs`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the families module and import it into all three registries**

Model on `scripts/data/iaDomByFundFamilies.mjs`: define once, import three times, so the byte-identical rule is structural rather than tested for. ⚠ **Enumerate years**, never `FY\d{4}` — excluded years would otherwise be adopted silently.

- [ ] **Step 4: Run tests and the parity check**

Run: `npx vitest run tests/iaDomCountyRegistry.test.mjs && npm run verify:registry-parity`
Expected: PASS; parity `JS == PG` on all axes.

- [ ] **Step 5: Commit**

```bash
git add scripts/data/iaDomCountyFamilies.mjs scripts/data/fundScopeRegistry.mjs scripts/data/basisRegistry.mjs scripts/data/auditGradeRegistry.mjs tests/iaDomCountyRegistry.test.mjs
git commit -m "feat(ia): registry families for the four county datasets"
```

---

### Task 8: Resolve scope, FY2026 and FY2027 — by measurement

**Files:**
- Modify: `scripts/lib/iaDomCounty.mjs` (`FY_WINDOW_COUNTY`, and `axesFor` if §8.1 is overturned)
- Modify: `docs/superpowers/specs/2026-12-02-iowa-dom-counties-design.md` (record what was measured)

This task writes nothing to production. It answers three questions the design deliberately left open, each with evidence.

- [ ] **Step 1: Verify the fund scope against a published ACFR**

Pick one county with a findable ACFR (Polk is the largest). Compare its published `total_expenditures_other_uses` for a year to that ACFR's governmental-funds total **and** its government-wide total. Expected: the DOM figure matches **governmental funds**, confirming `total_governmental`. If it matches government-wide instead, change `axesFor` to `all_funds` and say so in the spec.

- [ ] **Step 2: Measure 937 FY2026 and 939 FY2026/FY2027 for the published-but-not-real defect**

For each candidate year, compare against the prior year per county: count counties whose figure is identical to the cent, and count categories that are $0 across all 99 counties. The city precedent is 926/929 FY2027, where Proprietary was $0.00 across rows that were all present.
Expected: a year is admitted only if no category is uniformly zero and the identical-to-prior-year rate sits in the ordinary background.

- [ ] **Step 3: Record the answers in `FY_WINDOW_COUNTY` with their evidence**

Each admitted or excluded year gets a comment naming the measurement, in the style of `FY_WINDOW_BY_FUND`.

- [ ] **Step 4: Run the suite**

Run: `npm test`
Expected: PASS — the Task 2 window tests now assert the measured answer.

- [ ] **Step 5: Commit**

```bash
git add scripts/lib/iaDomCounty.mjs docs/superpowers/specs/2026-12-02-iowa-dom-counties-design.md tests/iaDomCountyMap.test.mjs
git commit -m "feat(ia): measure county fund scope and the FY2026/FY2027 windows"
```

---

### Task 9: Production load, measured expectations, partition gates

**Files:**
- Modify: `scripts/data/fundScopeExpectations.mjs`, `scripts/stampBudgetAxes.mjs`, `package.json`

- [ ] **Step 0: Seed the 99 county entities, then measure one pilot year's Disk IO**

Run the Hawaii-pattern seed (spec §8.6a), then load **one** dataset-year with `--commit` and read
`extensions.pg_stat_statements` (`shared_blks_read`, `temp_blks_written`) after it.
Expected: 99 counties exist with non-null `geoid` and a real `population`. The pilot's measured
cost — not an estimate — decides how many datasets run per day.

- [ ] **Step 1: Load each dataset, one at a time, reading the gate report before the next**

Run: `node scripts/loadIaDomCounty.mjs --dataset 936 --commit` (then 937, 938, 939)
Expected: every year-slot reports 99 counties; 0 blocking gate hits; 0 conflicts.

- [ ] **Step 2: Verify coverage before measuring anything**

Run: `npm run verify:ia-roster`
Expected: empty. ⚠ The loader writes county by county with no transaction and no completion marker; a partial year is individually correct and ties. This check is what makes a partial load visible.

- [ ] **Step 3: Measure the four entries in house style**

Measure rows / DISTINCT ids / strings / entities per `data_source` family, with `rows == DISTINCT ids` in every group. **Measure after the last write; never predict.**

- [ ] **Step 4: Record the measured numbers in both expectation maps**

Add the four keys to `EXPECTED_ROWS` in `fundScopeExpectations.mjs` and to `EXPECTED_BASIS_ROWS` in `stampBudgetAxes.mjs`. ⚠ A key absent from `EXPECTED_BASIS_ROWS` defaults to **0** and the gate refuses every row — this is how family A sat unstamped through a whole PR.

- [ ] **Step 5: Run both partition gates and verify the frozen invariant**

Run: `node scripts/classifyFundScope.mjs && node scripts/stampBudgetAxes.mjs && npm run verify:frozen-invariant`
Expected: all four county entries green on both axes; 0 unscoped; invariant unmoved at 62,587 rows / digest `60098de6`.

- [ ] **Step 6: Register the created rows**

Run: `node scripts/registerCreatedRows.mjs --pending`
Expected: the registered count equals the measured row count exactly.

- [ ] **Step 7: Run the full suite and commit**

```bash
npm test && npm run lint
git add scripts/data/fundScopeExpectations.mjs scripts/stampBudgetAxes.mjs package.json
git commit -m "feat(ia): measured partition-gate expectations for the four county families"
```

---

### Task 10: Negative children are listed, not drawn

**Files:**
- Modify: `src/data/icicleLevels.ts`
- Modify: the methodology/explanatory copy shown with a municipal tree (model: `src/components/federal/MethodologyPanel.tsx`)
- Test: `src/data/icicleLevels.test.ts`

**Interfaces:**
- Produces: `buildIcicleLevels` unchanged in signature; a segment for a non-positive child carries `width: 0` and a flag the renderer uses to list rather than draw it.

⚠ `buildIcicleLevels` is shared by **every** tree in the app. Prove it inert before proving it correct.

- [ ] **Step 1: Write the failing tests**

```ts
it('is unchanged for a tree whose children are all positive', () => {
  // The regression guard. Run FIRST and keep it first.
  expect(buildIcicleLevels(positiveMunicipalTree, path, total)).toEqual(snapshotBeforeChange);
});

it('gives a negative child zero width and marks it as not drawn', () => {
  const level = levelFor(netPropertyTaxTree, ['Net current property taxes']);
  const credits = level.segments.find((s) => s.category.name === 'Less: credits to taxpayers');
  expect(credits.width).toBe(0);
  expect(credits.isDrawn).toBe(false);
});

it('normalises widths over the positive children only, so they fill the level', () => {
  const level = levelFor(netPropertyTaxTree, ['Net current property taxes']);
  const drawn = level.segments.filter((s) => s.isDrawn);
  expect(sum(drawn.map((s) => s.width))).toBeCloseTo(100, 6);
});

it('keeps the negative amount available to the reader', () => {
  const credits = segmentFor('Less: credits to taxpayers');
  expect(credits.category.amount).toBeLessThan(0);   // listed with its real figure
});

it('handles a level whose children are ALL non-positive without dividing by zero', () => {
  expect(() => buildIcicleLevels(allNegativeChildren, path, total)).not.toThrow();
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run src/data/icicleLevels.test.ts`
Expected: FAIL — negative widths, `isDrawn` undefined.

- [ ] **Step 3: Implement the change**

Normalise over the sum of **positive** children; a non-positive child gets `width: 0` and
`isDrawn: false`. ⚠ Guard the all-non-positive case — the current `childrenSum > 0 ? … : pathCat.amount`
fallback at `src/data/icicleLevels.ts:68` is the place to extend, not to replace.

- [ ] **Step 4: Write the reader-facing copy**

Model on `MethodologyPanel.tsx` ("Negative money isn't hidden"). ⚠ Describe the deduction; never
call the county or the publisher wrong.

- [ ] **Step 5: Run the suite and the journeys**

Run: `npm test && npm run e2e`
Expected: PASS — in particular the inert-for-positive-trees test and every existing icicle journey.

- [ ] **Step 6: Commit**

```bash
git add src/data/icicleLevels.ts src/data/icicleLevels.test.ts src/components/
git commit -m "feat(ui): list negative tree children instead of drawing them as slices"
```

---

### Task 11: Link the 947 Iowa cities to their counties

**Files:**
- Create: `scripts/linkIaCountyIds.mjs`
- Test: `tests/iaCountyLinks.test.mjs`

**Interfaces:**
- Consumes: `IA_COUNTY_ENTITIES` (Task 5); the existing city registry's `county` field
- Produces: `countyIdForCity(cityCountyName: string) -> fips | undefined`

- [ ] **Step 1: Write the failing tests**

```js
test('every one of the 947 cities resolves to one of the 99 counties', () => {
  const unresolved = IA_DOM_ENTITIES.filter((c) => !countyIdForCity(c.county));
  expect(unresolved).toEqual([]);
});

test('county names match case-insensitively and ignore surrounding space', () => {
  expect(countyIdForCity(' adair ')).toBe('19001');
});

test('a city whose county name is unknown refuses rather than linking to nothing', () => {
  expect(() => countyIdForCity('NOT A COUNTY')).toBeUndefined();
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run tests/iaCountyLinks.test.mjs`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the linker**

Model on `scripts/linkMiCountyIds.mjs`. Resolve by normalised county name (trim + upper), write
`county_id` on the 947 cities. ⚠ Refuse the run if **any** city is unresolved — a partial link is
how a county page silently shows some of its cities.

- [ ] **Step 4: Run it, then refresh the geofence**

Run: `node scripts/linkIaCountyIds.mjs --commit`, then the child-county refresh.
Expected: 947 cities linked, 0 unresolved. ⚠ The geofence refresh has **timed out at 30s** before
(`reference_geofence_child_county_refresh`) — drive it in bounded batches, never one call.

- [ ] **Step 5: Verify a county page lists its cities**

Expected: Polk County shows its constituent cities; spot-check one small county too.

- [ ] **Step 6: Commit**

```bash
git add scripts/linkIaCountyIds.mjs tests/iaCountyLinks.test.mjs
git commit -m "feat(ia): link 947 Iowa cities to their counties"
```

---

## Self-Review

**Spec coverage.** §2 goals → Tasks 1–11. §8.9 negative rendering → Task 10. §8.10 flagging (gate report only, **no `figureFlags` entries in this PR**) → Task 4. §8.11 city links + geofence → Task 11. §8.6a seed path → Task 5. §2 goals → Tasks 1–9. §4 anti-goals → #1 Task 5 + Task 4 identity gate; #2 Task 3 "parent never emitted as a leaf"; #3 Task 3 excluded-column test; #4 Task 8 step 1; #5 Task 8 step 2. §5.3 maps → Task 2. §5.4 twelve rows → Task 4. §6 identity → Task 5. §8.1–8.8 → Tasks 2, 6, 8. §9 gates → Tasks 4, 9. No gap found.

**Type consistency.** `COUNTY_DATASETS`, `buildCountyTree`, `iaEntityByFips`, `tieGate`, `inWindowCounty`, `FY_WINDOW_COUNTY` are each defined in one task and referenced by the same name in later tasks.

**Proportion.** Plan is comparable in length to the spec, with assertions rather than function bodies.

**Known deviation from the city precedent, recorded deliberately:** counties produce **one** fund scope, so there is no scope loop, and `SCOPES`/`fundInScope` have no county equivalent.
