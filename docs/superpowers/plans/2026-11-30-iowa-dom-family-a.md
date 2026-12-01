# Iowa DOM — Family A (flat actuals) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Load 947 Iowa cities' actual revenue and expenditure from Iowa DOM datasets 925/928 — flat, all-funds, FY2007–2012 and FY2017–2018 — with every row cited and dated.

**Architecture:** A pure parsing/tree module (`lib/iaDom.mjs`) that every gate and test exercises offline; a fetcher that caches the publisher's ZIPs; a generated entity registry keyed on the publisher's `city_code`; and a loader that writes through `treasury_sync_city_budget`, which takes the citation as parameters. Mirrors `loadPaStatewide.mjs`, which solves the same shape.

**Tech Stack:** Node ESM (`.mjs`), vitest, `@supabase/supabase-js`, Node's built-in `fetch` and `node:zlib`.

**Spec:** `docs/superpowers/specs/2026-11-30-iowa-dom-statewide-design.md`

> **Scope note.** This plan is Family A only. Families B (923/924, 3-level actuals FY2019–23) and C (926/929, adopted FY2013–16) are a separate subsystem — different parser, ~13.3M source rows, streaming — and get their own plan, which depends on Tasks 1, 5 and 6 here.

## Global Constraints

- **NO SHEBANG** on any module a test imports — a `#!` breaks `npm test` on Windows.
- **Never aggregate** `treasury.budgets`, `treasury.budget_categories`, `treasury.transactions` in production. Use `pg_class.reltuples` for estimates.
- **`source_url` is the landing page**, never the download URL: `https://data.iowa.gov/catalog/dataset/925` (operating), `https://data.iowa.gov/catalog/dataset/928` (revenue). The `idh-be` URL redirects to a signed Google URL expiring in 6 hours (`X-Goog-Expires=21599`).
- **`source_date` must be non-null on every row.** A null `source_date` suppressed the source chip for 24,573 budgets fleet-wide.
- **Axis values:** `basis='actual'`, `fund_scope='all_funds'`, `derivation='derived'`, `fiscal_year_start_month=7`, `reporting_entity='unknown'`, `accounting_basis='unknown'`, `audit_grade='unknown'`. The last three are left unknown deliberately — see spec §8.3. Do not guess them.
- **Excluded leaves:** `Transfers Out Total` (operating); `Total Transfers In`, `Proceeds of Debt`, `Proceeds of Capital Asset Sales` (revenue). Leaves 9 and 9.
- **Fiscal-year windows, declared separately per dataset:** operating `[2007..2012] ∪ [2017..2018]`; revenue `[2007..2018]`. A single shared constant would re-admit FY2013–16.
- **`data_source` string format:** `Iowa DOM City Budget and Actual {Expenditures|Revenue} — {Expenditure by Function|Revenue by Source} (FY<year> actual, all funds, excl. transfers and financing sources)`.
- Branch from `main`, PR, never push direct. `docs/superpowers/` is gitignored but tracked — `git add -f`.

## Review Focus

Input classes the spec implies that no task's happy path exercises. Each has its test pinned to the task that owns the code.

1. **A duplicated `record_id` whose copies DISAGREE** — today all 8,661 agree, so a "pick the first" dedup passes silently; a future refresh with a real conflict would then publish one arbitrary value. Must hard-fail. *(Task 1)*
2. **A city re-spelled mid-series** — 9 `city_code`s publish two spellings (`LE GRAND`/`LEGRAND`). Keying on name forks the city and every total still ties. *(Task 6)*
3. **A city-year present in one dataset only** — 3 expenditure-only, 13 revenue-only. Must load the side that exists, never synthesise the other. *(Task 7)*
4. **A city-year whose leaves are all zero** — 24 operating, 31 revenue. A zero filing and a non-filing are indistinguishable; must be skipped and counted, never written as $0. *(Task 2)*
5. **A year in which zero checks ran** — a gate that measured nothing must fail, not pass. *(Task 8)*

---

### Task 1: Dedup and conflict detection

**Files:**
- Create: `scripts/lib/iaDom.mjs`
- Test: `tests/iaDom.test.mjs`

**Interfaces:**
- Produces: `dedupRows(rows: object[]) -> object[]` — collapses rows sharing `record_id`; throws `Error` naming the id when two copies differ on `budget` or `actual`.

- [ ] **Step 1: Write the failing tests**

```js
import { describe, it, expect } from 'vitest';
import { dedupRows } from '../scripts/lib/iaDom.mjs';

const row = (id, budget, actual) => ({ record_id: id, budget, actual });

describe('dedupRows', () => {
  it('collapses byte-identical copies — the FY2018 export shape', () => {
    const out = dedupRows([row('a', '1', '2'), row('a', '1', '2'), row('b', '3', '4')]);
    expect(out).toHaveLength(2);
  });

  it('THROWS when two copies of one record_id disagree', () => {
    expect(() => dedupRows([row('a', '1', '2'), row('a', '1', '999')]))
      .toThrow(/a/);
  });

  it('treats a differing budget as a conflict too, not only actual', () => {
    expect(() => dedupRows([row('a', '1', '2'), row('a', '99', '2')])).toThrow();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/iaDom.test.mjs -t dedupRows`
Expected: FAIL — cannot resolve `scripts/lib/iaDom.mjs`.

- [ ] **Step 3: Implement `dedupRows(rows)` in `scripts/lib/iaDom.mjs`**

No shebang. Keep a `Map` from `record_id` to the first row seen; on a repeat, compare `budget` and `actual` as strings and throw if either differs.

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/iaDom.test.mjs -t dedupRows`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add scripts/lib/iaDom.mjs tests/iaDom.test.mjs
git commit -m "feat(ia): dedup Iowa DOM rows on record_id, refusing value conflicts"
```

---

### Task 2: Leaf exclusion and the completeness gate

**Files:**
- Modify: `scripts/lib/iaDom.mjs`
- Test: `tests/iaDom.test.mjs`

**Interfaces:**
- Consumes: `dedupRows` (Task 1).
- Produces:
  - `EXCLUDED_LEAVES: { operating: Set<string>, revenue: Set<string> }`
  - `LEAF_COUNT = 9`
  - `classifyCityYear(rows, dataset) -> { status: 'ok'|'short'|'all_zero', leaves: object[] }`

- [ ] **Step 1: Write the failing tests**

```js
import { EXCLUDED_LEAVES, LEAF_COUNT, classifyCityYear } from '../scripts/lib/iaDom.mjs';

const OP = ['General Government','Public Safety','Public Works','Health and Social Services',
  'Culture and Recreation','Community and Economic Development','Debt Service',
  'Capital Projects','Business Type / Enterprise'];
const opRows = (vals) => OP.map((f, i) => ({ function: f, actual: String(vals[i] ?? 1) }));

describe('classifyCityYear', () => {
  it('excludes Transfers Out Total and keeps 9 operating leaves', () => {
    const rows = [...opRows([]), { function: 'Transfers Out Total', actual: '500' }];
    const { status, leaves } = classifyCityYear(rows, 'operating');
    expect(status).toBe('ok');
    expect(leaves).toHaveLength(LEAF_COUNT);
    expect(leaves.some((l) => l.function === 'Transfers Out Total')).toBe(false);
  });

  it('excludes BOTH financing inflows and transfers on the revenue side', () => {
    expect(EXCLUDED_LEAVES.revenue.has('Total Transfers In')).toBe(true);
    expect(EXCLUDED_LEAVES.revenue.has('Proceeds of Debt')).toBe(true);
    expect(EXCLUDED_LEAVES.revenue.has('Proceeds of Capital Asset Sales')).toBe(true);
  });

  it('reports SHORT when a function row is absent — the FY2020 four', () => {
    expect(classifyCityYear(opRows([]).slice(0, 8), 'operating').status).toBe('short');
  });

  it('reports ALL_ZERO when every leaf is zero, so it is skipped not written as $0', () => {
    expect(classifyCityYear(opRows(new Array(9).fill(0)), 'operating').status).toBe('all_zero');
  });

  it('keeps a negative leaf — a refund is real money', () => {
    const { status, leaves } = classifyCityYear(opRows([-18264, 1, 1, 1, 1, 1, 1, 1, 1]), 'operating');
    expect(status).toBe('ok');
    expect(leaves.some((l) => Number(l.actual) < 0)).toBe(true);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/iaDom.test.mjs -t classifyCityYear`
Expected: FAIL — `classifyCityYear` is not exported.

- [ ] **Step 3: Implement the three exports in `scripts/lib/iaDom.mjs`**

`classifyCityYear` drops excluded leaves first, then returns `short` if fewer than `LEAF_COUNT` remain, `all_zero` if every remaining `actual` is `0`, else `ok`. The leaf-name column is `function` for `operating` and `revenue_type` for `revenue`.

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/iaDom.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/lib/iaDom.mjs tests/iaDom.test.mjs
git commit -m "feat(ia): leaf exclusions plus short/all-zero classification"
```

---

### Task 3: Tree build and the tie check

**Files:**
- Modify: `scripts/lib/iaDom.mjs`
- Test: `tests/iaDom.test.mjs`

**Interfaces:**
- Consumes: `classifyCityYear` (Task 2).
- Produces:
  - `buildTree(leaves, dataset) -> { total: number, children: {name: string, amount: number}[] }`
  - `checkTree(tree) -> void` — throws when `total` differs from the sum of `children` by more than `0.5`, or when `children.length !== LEAF_COUNT`, or when any child is a known excluded leaf.

- [ ] **Step 1: Write the failing tests**

```js
describe('buildTree / checkTree', () => {
  it('sums leaves into the root and preserves publisher labels verbatim', () => {
    const { total, children } = buildTree(
      classifyCityYear(opRows([1, 2, 3, 4, 5, 6, 7, 8, 9]), 'operating').leaves, 'operating');
    expect(total).toBe(45);
    expect(children.map((c) => c.name)).toContain('Business Type / Enterprise');
  });

  it('REFUSES a tree containing an excluded leaf', () => {
    const tree = { total: 500, children: [{ name: 'Transfers Out Total', amount: 500 }] };
    expect(() => checkTree(tree)).toThrow(/Transfers Out Total/);
  });

  it('REFUSES a root that does not equal the sum of its children', () => {
    const tree = buildTree(classifyCityYear(opRows([]), 'operating').leaves, 'operating');
    tree.total += 1000;
    expect(() => checkTree(tree)).toThrow();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/iaDom.test.mjs -t buildTree`
Expected: FAIL — `buildTree` is not exported.

- [ ] **Step 3: Implement `buildTree` and `checkTree`**

Leaf order follows the publisher's own strings sorted alphabetically, so a reader sees a stable order; labels are copied verbatim and never re-titled.

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/iaDom.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/lib/iaDom.mjs tests/iaDom.test.mjs
git commit -m "feat(ia): tree build with an excluded-leaf and tie refusal"
```

---

### Task 4: Per-dataset fiscal-year windows

**Files:**
- Modify: `scripts/lib/iaDom.mjs`
- Test: `tests/iaDom.test.mjs`

**Interfaces:**
- Produces: `FY_WINDOW: { operating: number[], revenue: number[] }`, `inWindow(fy: number, dataset: string) -> boolean`.

- [ ] **Step 1: Write the failing tests**

```js
describe('FY_WINDOW', () => {
  it('admits FY2007-2012 and FY2017-2018 for operating', () => {
    for (const fy of [2007, 2012, 2017, 2018]) expect(inWindow(fy, 'operating')).toBe(true);
  });

  it('REFUSES FY2013-2016 for operating — the incomplete vintage', () => {
    for (const fy of [2013, 2014, 2015, 2016]) expect(inWindow(fy, 'operating')).toBe(false);
  });

  it('admits FY2013-2016 for revenue — that file is sound', () => {
    for (const fy of [2013, 2014, 2015, 2016]) expect(inWindow(fy, 'revenue')).toBe(true);
  });

  it('REFUSES FY2024 and FY2025 on both — they carry no actuals at all', () => {
    for (const ds of ['operating', 'revenue']) {
      expect(inWindow(2024, ds)).toBe(false);
      expect(inWindow(2025, ds)).toBe(false);
    }
  });

  it('declares the two windows as SEPARATE arrays, not one shared constant', () => {
    expect(FY_WINDOW.operating).not.toBe(FY_WINDOW.revenue);
    expect(FY_WINDOW.operating).not.toContain(2014);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/iaDom.test.mjs -t FY_WINDOW`
Expected: FAIL.

- [ ] **Step 3: Implement `FY_WINDOW` and `inWindow`**

Two literal arrays. Revenue stops at 2018 in this plan because FY2019+ belongs to Family B; add a comment saying so, so nobody "fixes" the gap.

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/iaDom.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/lib/iaDom.mjs tests/iaDom.test.mjs
git commit -m "feat(ia): separate fiscal-year windows per dataset"
```

---

### Task 5: The fetcher

**Files:**
- Create: `scripts/fetchIowaDom.mjs`
- Test: `tests/iaDomFetch.test.mjs`

**Interfaces:**
- Produces:
  - `DATASET_IDS = { operating: 925, revenue: 928 }`
  - `LANDING_URL = { operating: 'https://data.iowa.gov/catalog/dataset/925', revenue: 'https://data.iowa.gov/catalog/dataset/928' }`
  - `downloadUrl(id: number) -> string`
  - `assertSingleCsvZip(buf: Buffer) -> string` — throws unless `buf` is a ZIP containing exactly one `.csv`; returns that entry name.
  - `fetchDatasetMeta(id: number) -> { lastUpdated: string }` — reads the catalogue entry at `https://idh-be.iowa.gov/api/v1/datasets?limit=2000` and writes `_acfr-work/ia-dom/<id>.meta.json`. This is where Task 7's `sourceDate` comes from; the loader must never call `new Date()` for it.

- [ ] **Step 1: Write the failing tests**

```js
import { DATASET_IDS, LANDING_URL, downloadUrl, assertSingleCsvZip } from '../scripts/fetchIowaDom.mjs';

describe('fetchIowaDom', () => {
  it('cites the stable landing page, never the expiring download URL', () => {
    expect(LANDING_URL.operating).toBe('https://data.iowa.gov/catalog/dataset/925');
    expect(LANDING_URL.operating).not.toMatch(/idh-be|storage\.googleapis/);
  });

  it('REFUSES a payload that is not a ZIP, despite the .csv path', () => {
    expect(() => assertSingleCsvZip(Buffer.from('fiscal_year,city_code\n2023,x\n'))).toThrow();
  });

  it('builds the documented download URL', () => {
    expect(downloadUrl(925)).toBe('https://idh-be.iowa.gov/api/v1/datasets/925/rows.csv');
  });

  it('writes a dataset lastUpdated that the loader can stamp as source_date', async () => {
    const meta = await fetchDatasetMeta(925);
    expect(meta.lastUpdated).toMatch(/^\d{4}-\d{2}-\d{2}/);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/iaDomFetch.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement the fetcher**

No shebang. `main()` follows redirects, writes `_acfr-work/ia-dom/<id>.zip`, and calls `assertSingleCsvZip`. Detect the ZIP by the `PK\x03\x04` magic bytes — the endpoint serves `application/zip` under a `.csv` path and has been observed answering both with a 303 and with the bytes directly, so handle both.

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/iaDomFetch.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/fetchIowaDom.mjs tests/iaDomFetch.test.mjs
git commit -m "feat(ia): fetch datasets 925/928 and assert the ZIP shape"
```

---

### Task 6: The entity registry, keyed on `city_code`

**Files:**
- Create: `scripts/buildIaDomEntities.mjs`, `scripts/data/iaDomEntities.mjs`
- Test: `tests/iaDomEntities.test.mjs`

**Interfaces:**
- Consumes: the fetched CSVs (Task 5).
- Produces: `IA_DOM_ENTITIES: { cityCode: string, name: string, gnisFeatureId: string, county: string }[]`, `IA_STATE = 'IA'`, `iaEntityByCityCode(code) -> entity | undefined`.

- [ ] **Step 1: Write the failing tests**

```js
import { IA_DOM_ENTITIES, iaEntityByCityCode } from '../scripts/data/iaDomEntities.mjs';

describe('IA_DOM_ENTITIES', () => {
  it('holds all 947 cities the publisher names', () => {
    expect(IA_DOM_ENTITIES).toHaveLength(947);
  });

  it('is keyed on city_code, which is unique', () => {
    expect(new Set(IA_DOM_ENTITIES.map((e) => e.cityCode)).size).toBe(947);
  });

  it('carries ONE name per code for the 9 re-spelled cities', () => {
    // 27G247 publishes both DECATUR and DECATUR CITY; keying on name forks it.
    expect(iaEntityByCityCode('27G247')).toBeDefined();
    expect(typeof iaEntityByCityCode('27G247').name).toBe('string');
  });

  it('records every alternate spelling so a rename is absorbed, not forked', () => {
    const e = iaEntityByCityCode('64G609');           // LE GRAND / LEGRAND
    expect(e.aliases.length).toBeGreaterThanOrEqual(1);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/iaDomEntities.test.mjs`
Expected: FAIL — the registry does not exist.

- [ ] **Step 3: Implement `buildIaDomEntities.mjs` and generate the registry**

Reads both CSVs, groups by `city_code`, takes the most recent year's spelling as `name` and every other distinct spelling as `aliases`. Writes `scripts/data/iaDomEntities.mjs` as a literal array, committed. Re-runnable and deterministic — sort by `cityCode`.

- [ ] **Step 4: Run to verify it passes**

Run: `node scripts/buildIaDomEntities.mjs && npx vitest run tests/iaDomEntities.test.mjs`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add scripts/buildIaDomEntities.mjs scripts/data/iaDomEntities.mjs tests/iaDomEntities.test.mjs
git commit -m "feat(ia): entity registry keyed on the publisher's city_code"
```

---

### Task 7: Planning a year

**Files:**
- Create: `scripts/loadIaStatewide.mjs`
- Test: `tests/iaStatewide.test.mjs`

**Interfaces:**
- Consumes: `dedupRows`, `classifyCityYear`, `buildTree`, `checkTree`, `inWindow` (Tasks 1–4); `IA_DOM_ENTITIES` (Task 6).
- Produces:
  - `sourceNameFor({ dataset, fiscalYear }) -> string`
  - `planYear(dir: string, year: number, dataset: string) -> { rows: PlannedRow[], skipped: {cityCode, reason}[], checksRun: number }`
  - `PlannedRow = { cityCode, municipalityName, fiscalYear, datasetType, total, children, sourceName, sourceUrl, sourceDate, axes }`
  - `AXES = { basis: 'actual', fund_scope: 'all_funds', derivation: 'derived', fiscal_year_start_month: 7, reporting_entity: 'unknown', accounting_basis: 'unknown', audit_grade: 'unknown' }`
  - `sourceDate` is the publisher's `lastUpdated` for the dataset, captured by the fetcher into `_acfr-work/ia-dom/<id>.meta.json` — never `new Date()`, which would re-date every row on each run.

- [ ] **Step 1: Write the failing tests**

```js
import { sourceNameFor, planYear } from '../scripts/loadIaStatewide.mjs';

describe('sourceNameFor', () => {
  it('names the scope and both exclusions, as PA and MI do', () => {
    expect(sourceNameFor({ dataset: 'operating', fiscalYear: 2023 })).toBe(
      'Iowa DOM City Budget and Actual Expenditures — Expenditure by Function '
      + '(FY2023 actual, all funds, excl. transfers and financing sources)');
  });
});

describe('planYear', () => {
  it('skips a city-year present in only one dataset, never synthesising the other', async () => {
    const { rows, skipped } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(rows.every((r) => r.children.length === 9)).toBe(true);
    expect(skipped.every((s) => typeof s.reason === 'string')).toBe(true);
  });

  it('counts the checks it ran, so a no-op year can be refused', async () => {
    const { checksRun } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(checksRun).toBeGreaterThan(0);
  });

  it('REFUSES a year outside the dataset window', async () => {
    await expect(planYear(FIXTURE_DIR, 2014, 'operating')).rejects.toThrow(/window/i);
  });
});

describe('AXES', () => {
  it('declares all_funds — the revenue file includes enterprise, measured at 1.082', () => {
    expect(AXES.fund_scope).toBe('all_funds');
  });

  it('declares derived — the root is published rows LESS the excluded leaves', () => {
    expect(AXES.derivation).toBe('derived');
  });

  it('starts the fiscal year in July, read from fiscal_year_end_date not hardcoded', async () => {
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(rows[0].axes.fiscal_year_start_month).toBe(7);
  });

  it('leaves audit_grade and accounting_basis UNKNOWN — no evidence exists yet', () => {
    expect(AXES.audit_grade).toBe('unknown');
    expect(AXES.accounting_basis).toBe('unknown');
  });

  it('carries a sourceDate on every planned row, or the chip will not render', async () => {
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(rows.every((r) => r.sourceDate)).toBe(true);
  });
});
```

Build `FIXTURE_DIR` as a small committed CSV under `tests/fixtures/ia/` — three cities, one of them revenue-only, one short, one sound.

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/iaStatewide.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement `sourceNameFor` and `planYear`**

`planYear` reads the dataset's CSV, dedups, filters to the year, rejects immediately if `inWindow` is false, then classifies each city-year and builds a tree for the `ok` ones. Every `short`/`all_zero`/unknown-code city lands in `skipped` with a reason; none is written.

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/iaStatewide.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/loadIaStatewide.mjs tests/iaStatewide.test.mjs tests/fixtures/ia
git commit -m "feat(ia): plan a year, refusing out-of-window and short trees"
```

---

### Task 8: Writing, stamping, and the no-op refusal

**Files:**
- Modify: `scripts/loadIaStatewide.mjs`
- Modify: `scripts/data/registeredSourceFamilies` source (whatever `npm run sync:families` reads)
- Test: `tests/iaStatewide.test.mjs`

**Interfaces:**
- Consumes: `planYear` (Task 7), `ensureMunicipality`/`assertNoNewForks` from `scripts/lib/ensureMunicipality.mjs`.
- Produces: `commitYear(db, dir, year, dataset) -> { written: number, stamped: number }`.

- [ ] **Step 1: Write the failing tests**

```js
describe('commitYear', () => {
  it('REFUSES a year in which zero checks ran', async () => {
    await expect(commitYear(fakeDb, EMPTY_FIXTURE_DIR, 2018, 'operating'))
      .rejects.toThrow(/no checks/i);
  });

  it('stamps every written row with BOTH source_url and source_date', async () => {
    const { written, stamped } = await commitYear(fakeDb, FIXTURE_DIR, 2018, 'operating');
    expect(stamped).toBe(written);
    expect(fakeDb.stamps.every((s) => s.source_url && s.source_date)).toBe(true);
  });

  it('passes the publisher city_code as sourceEntityKey so a rename cannot fork', async () => {
    await commitYear(fakeDb, FIXTURE_DIR, 2018, 'operating');
    expect(fakeDb.ensureCalls.every((c) => c.sourceEntityKey)).toBe(true);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/iaStatewide.test.mjs -t commitYear`
Expected: FAIL.

- [ ] **Step 3: Implement `commitYear`**

Calls `ensureMunicipality(db, { name, state: 'IA', entityType: 'city', source: 'Iowa DOM', sourceEntityKey: cityCode })`, writes via `treasury_sync_city_budget`, passing `p_source_url` and `p_source_date` as parameters (no separate stamp step), and `p_fund_scope`/`p_basis` because they are in the RPC's target key. Throws when `checksRun === 0`. Register both `data_source` families before the first write, or the registry-refusal gate rejects it.

- [ ] **Step 4: Run to verify it passes, and the family mirror is in step**

Run: `npx vitest run tests/iaStatewide.test.mjs && npm run verify:registry-mirror`
Expected: PASS, and the mirror check reports no drift.

- [ ] **Step 5: Commit**

```bash
git add scripts/loadIaStatewide.mjs tests/iaStatewide.test.mjs scripts/data
git commit -m "feat(ia): commit a year via treasury_sync_city_budget, with a no-op refusal"
```

---

### Task 9: The pilot wave

**Files:**
- Modify: `scripts/loadIaStatewide.mjs` (add `--pilot`)
- Create: `scripts/data/iaDomCreatedIds.json`

**Interfaces:**
- Consumes: `commitYear` (Task 8).
- Produces: a `--pilot` flag loading 6 cities for FY2018 only.

- [ ] **Step 1: Run the pilot as a dry run**

Run: `node scripts/fetchIowaDom.mjs && node scripts/loadIaStatewide.mjs --pilot --dry-run`
Expected: 6 cities × 2 datasets planned; every tree 9 leaves; zero refusals. Pilot cities: Des Moines, Cedar Rapids, Davenport, Iowa City, plus two under 2,000 population to exercise the small-city path — name which two in the PR.

- [ ] **Step 2: Commit the pilot**

Run: `node --env-file=.env scripts/loadIaStatewide.mjs --pilot --commit`
Expected: 12 budget rows written and stamped; created ids recorded to `scripts/data/iaDomCreatedIds.json`.

- [ ] **Step 3: Verify against the LIVE API, not the database**

Find the city route the app already uses for an Iowa city page (`src/data/dataLoader.ts` / `src/data/entityQueries.ts` name it), then request Des Moines FY2018 for `operating` and for `revenue` and read `data_source_info` out of each response.

Expected: `data_source_info` **non-null on all four**, carrying both the name and the landing-page URL. **This is the pilot's acceptance test and the only one that matters.** Every database-side gate was green while 24,573 budgets rendered no source chip, because each gate read the database. Ask the API what it *serves*, not the database what it *stores*.

- [ ] **Step 4: Check the IO budget**

Run the `extensions.pg_stat_statements` query from `CLAUDE.md` and record `shared_blks_read` / `temp_blks_written` in the PR.

- [ ] **Step 5: Commit and open the PR**

```bash
git add scripts/loadIaStatewide.mjs scripts/data/iaDomCreatedIds.json
git commit -m "feat(ia): pilot wave — 6 cities, FY2018, verified against the live API"
```

---

### Task 10: The statewide sweep

**Files:**
- Modify: `scripts/data/iaDomCreatedIds.json` (one entry per wave)

- [ ] **Step 1: Sweep operating, newest year first, one commit each**

Run, for `fy` in `2018, 2017, 2012, 2011, 2010, 2009, 2008, 2007`:
`node --env-file=.env scripts/loadIaStatewide.mjs --year <fy> --dataset operating --commit`
Expected per year: ~940 budget rows written and stamped, 0 refusals. **One year per commit** — a killed multi-year load leaves a wrong `total_budget` published.

- [ ] **Step 2: Sweep revenue, FY2007–2018**

Run the same for `--dataset revenue` across `2007..2018`.
Expected: ~940 rows per year, 9 leaves each.

- [ ] **Step 3: Verify totals, forks and the frozen invariant**

Run: `npm run verify:totals && npm run check:forks && npm run verify:frozen`
Expected: totals tie; **zero new forks** (the 9 re-spelled cities must not appear); frozen invariant unmoved at `62587 / 60098de6`.

- [ ] **Step 4: Confirm the counts match these measured figures**

Measured from the publisher's files on 2026-11-30, after dedup, the window and both gates:

| dataset | window | budget rows | line items | skipped all-zero | skipped short |
|---|---|---|---|---|---|
| operating | FY2007–12, FY2017–18 (8 yrs) | **7,556** | **68,004** | 9 | 0 |
| revenue | FY2007–2018 (12 yrs) | **11,328** | **101,952** | 25 | 0 |
| **total** | | **18,884** | **169,956** | 34 | 0 |

A different count is a defect to explain before merging, not a number to adopt.

⚠ These supersede the spec's §2 figures, which were computed before Family B existed and assumed Family A ran to FY2023. Family A stops at FY2018 because FY2019+ belongs to Family B, and the two must not be spliced (spec §8A.2).

⚠ **`skipped short` is 0 here and that is expected** — every short city-year lives in FY2013–16 or FY2020, both outside this window. The gate still runs; it is guarding Family B and any future refresh, not this data.

- [ ] **Step 5: Commit and open the PR**

```bash
git add scripts/data/iaDomCreatedIds.json
git commit -m "feat(ia): statewide sweep — 947 cities, family A"
```
