# Iowa DOM Families B and C Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Load Iowa's by-fund datasets (923/924 actual, 926/929 adopted) as three-level fund → program → line-item trees at three fund scopes, and fill family A's FY2023 gap.

**Architecture:** One streaming multi-part ZIP reader, one descriptor table holding the four datasets' divergent column names, and one loader parameterised by `--dataset` and `--scope`. Two fleet-wide gates refuse the publisher's known defects by rule rather than by year list. The sweep is staged across days against a measured IO budget.

**Tech Stack:** Node ESM (`.mjs`), vitest (`npm test`), Supabase RPC `treasury_sync_city_budget`.

**Spec:** `docs/superpowers/specs/2026-12-01-iowa-dom-families-bc-design.md`

## Global Constraints

- **Branch:** `git fetch origin && git switch -c feat/iowa-dom-families-bc origin/main`. Never push to `main`.
- **Every commit message ends with** `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.
- **No shebang** on any module a test imports — a `#!` breaks `npm test` on Windows.
- **Loader/parser source goes through the Write tool**, never shell heredocs (quoted heredocs eat backslashes; these files carry regexes).
- **Cache dir** is `_acfr-work/ia-dom/`. Never `_acfr-work/ia/`.
- **Cite** `https://data.iowa.gov/catalog/dataset/<id>`. Never the signed download URL (expires in 6h).
- **`source_date`** comes from the publisher's `lastUpdated`, never `new Date()`.
- **Registry patterns must be byte-identical** across `basisRegistry`, `fundScopeRegistry`, `auditGradeRegistry`; `npm run verify:registry-parity` enforces it.
- **Fund scope values** are exactly `all_funds`, `general_fund`, `total_governmental` (mirrored by a CHECK constraint).
- **Test fixture paths** use `fileURLToPath`, never `new URL(...).pathname.replace(/^\//, '')`.

## Review Focus

Input classes the spec implies that no task's happy path exercises. Each has a test assigned below.

1. **Negative money cells** — measured, up to −$31.4M across 30 rows in 923 FY2021. Zero-pruning must not drop negatives and the tie must survive them. *(Task 3)*
2. **A fund string outside the known seven** — 929 carries a phantom `"Debt Service"`; `total_governmental` is defined as "not Proprietary", so an unrecognised fund would be swept silently into it. *(Task 3)*
3. **A city in one dataset but not its counterpart** — rosters drift 938–946 across the four files. A missing counterpart must not produce a half-written row. *(Task 6)*
4. **A blank leaf *label* in a non-excluded category** — $277M in 923, $314M in 924. Must be labelled, never dropped. *(Task 3)*
5. **The duplicate year moving in a future vintage** — the gate must catch FY2025 as readily as FY2023, with no code change. *(Task 4)*

---

### Task 1: Multi-part ZIP streaming reader

**Files:**
- Create: `scripts/lib/iaDomZip.mjs`
- Test: `tests/iaDomZip.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `streamParts(zipPath: string): Generator<{name: string, header: string[], records: Generator<string[]>}>` — one entry per CSV part, in name order. Each part carries **its own header row**. Also `csvRecords(text: string): Generator<string[]>`.

Family A's `readZippedCsv` reads exactly one CSV and refuses these by design; it stays untouched. Entry sizes come from the **central directory** (the publisher streams, so local headers carry `0xFFFFFFFF`), resolving the ZIP64 extra field (tag `0x0001`) rather than clamping. Today every entry is STORED (method 0); deflate is handled, not assumed away.

- [ ] **Step 1: Write the failing tests**

```js
describe('streamParts', () => {
  it('yields every CSV part, each with its own header', () => { /* 2-part fixture → 2 entries, both headers parsed */ });
  it('parses quoted fields containing commas', () => { /* a city name with a comma must not shift columns */ });
  it('THROWS when a CSV entry cannot be sized', () => { /* ZIP64 sentinel with no 0x0001 extra field */ });
});
```

Build the fixture in-test with `node:zlib`/manual ZIP bytes, or check in a small `tests/fixtures/iaDomParts.zip`. Resolve its path with `fileURLToPath`.

- [ ] **Step 2: Run to verify it fails** — `npx vitest run tests/iaDomZip.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `streamParts` and `csvRecords` in `scripts/lib/iaDomZip.mjs`**

RFC-4180 scan handling quoted fields and doubled quotes; strip a leading BOM per part. Generators throughout — a 637 MB file must never be materialised as row objects.

- [ ] **Step 4: Run to verify it passes** — `npx vitest run tests/iaDomZip.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** — `feat(ia): streaming multi-part ZIP reader for the by-fund datasets`

---

### Task 2: Dataset descriptors and fiscal-year windows

**Files:**
- Create: `scripts/lib/iaDomByFund.mjs`
- Test: `tests/iaDomByFund.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `BY_FUND: Readonly<Record<923|924|926|929, Descriptor>>` where `Descriptor = { id, title, landingUrl, side: 'operating'|'revenue', basis, codeCol, leafCol, midCol, moneyCol, finCategory, axis }`; `FY_WINDOW_BY_FUND: Readonly<Record<number, readonly number[]>>`; `inWindowByFund(id: number, fy: number): boolean`.

Exact values from spec §7.1, §7.3, §7.5:

| id | codeCol | midCol | leafCol | moneyCol | finCategory | basis |
|---|---|---|---|---|---|---|
| 923 | `city_id_code` | `expenditure_program` | `line_item` | `expenditure_amount` | `Other Financing Uses` | ACTUAL |
| 924 | `city_id_code` | `revenue_type` | `revenue_line_item` | `revenue_amount` | `Other Financing Sources` | ACTUAL |
| 926 | `city_code` | `expenditure_program` | `expense_line_item` | `value` | `Transfers` | ADOPTED |
| 929 | `code` | `revenue_type` | `revenue_line_item` | `value` | `Other Financing Sources` | ADOPTED |

Windows: `923: [2019,2020,2021,2022,2024,2025]` (FY2023 excluded), `924: [2019..2025]`, `926` and `929`: `[2009..2026]` (FY2027 excluded). **Four separate arrays**; each carries its exclusion reason in a comment.

- [ ] **Step 1: Write the failing tests**

```js
it('gives each dataset its OWN column names', () => { /* 923.leafCol==='line_item' && 926.leafCol==='expense_line_item' */ });
it('gives 923 and 926 DIFFERENT financing categories for the same concept', () => { /* 'Other Financing Uses' vs 'Transfers' */ });
it('excludes FY2023 from 923 but NOT from 924', () => { /* inWindowByFund(923,2023)===false; inWindowByFund(924,2023)===true */ });
it('excludes FY2027 from BOTH 926 and 929', () => {});
it('does not share one window object between datasets', () => { /* windows are distinct arrays */ });
```

- [ ] **Step 2: Run to verify it fails** — `npx vitest run tests/iaDomByFund.test.mjs`.
- [ ] **Step 3: Implement the descriptor table and windows in `scripts/lib/iaDomByFund.mjs`**
- [ ] **Step 4: Run to verify it passes.**
- [ ] **Step 5: Commit** — `feat(ia): dataset descriptors and per-dataset FY windows for families B/C`

---

### Task 3: Scopes, tree construction and the tie

**Files:**
- Modify: `scripts/lib/iaDomByFund.mjs`
- Test: `tests/iaDomByFund.test.mjs`

**Interfaces:**
- Consumes: `BY_FUND` (Task 2).
- Produces: `SCOPES: readonly ['all_funds','general_fund','total_governmental']`; `KNOWN_FUNDS: ReadonlySet<string>` (the seven); `fundInScope(fund: string, scope: string): boolean`; `buildFundTree(rows: string[][], ix: Record<string,number>, descriptor, scope): {total: number, children: {name: string, children: {name: string, items: {name: string, amount: number}[]}[]}[]}`; `checkFundTree(tree, descriptor, scope): void` (throws); `BLANK_LEAF_LABEL: string`.

Rules from spec §7.2–§7.4b:
- `all_funds` = all seven; `total_governmental` = all but `Proprietary Fund`; `general_fund` = `General Fund` only, and its tree is **two levels** (program → line item) because its root *is* the fund.
- The financing category is excluded at **every** scope.
- Zero **and blank** money cells are pruned as leaves. Negative cells are **not** zero and are kept.
- A blank leaf **label** becomes `BLANK_LEAF_LABEL`, never dropped.
- The root is **re-derived from the rows** less the excluded category, while the tree sums its own pruned leaves — two paths, so `checkFundTree`'s tie can actually fail. Do not replace it with a DB-side `total = Σ items`.

- [ ] **Step 1: Write the failing tests**

```js
it('builds fund → program → line item for all_funds', () => {});
it('builds a TWO-level tree for general_fund', () => {});
it('drops Proprietary Fund for total_governmental but keeps it for all_funds', () => {});
it('excludes the financing category at EVERY scope', () => { /* incl. general_fund */ });
it('prunes zero and blank leaves but KEEPS negative ones', () => { /* Review Focus 1 */ });
it('ties when negative leaves are present', () => { /* Review Focus 1 */ });
it('labels a blank leaf label rather than dropping it', () => { /* Review Focus 4; its amount survives in the total */ });
it('THROWS on a fund string outside the known seven', () => { /* Review Focus 2: phantom "Debt Service" must not be swept into total_governmental */ });
it('THROWS when the root does not equal the sum of its leaves', () => {});
it('THROWS when the tree carries the excluded financing category', () => {});
```

- [ ] **Step 2: Run to verify it fails.**
- [ ] **Step 3: Implement `fundInScope`, `buildFundTree`, `checkFundTree`**

Labels are the publisher's strings verbatim, sorted for stable reading order, never re-titled — including 924's `Micellaneous`. An unrecognised fund raises rather than defaulting into a scope.

- [ ] **Step 4: Run to verify it passes.**
- [ ] **Step 5: Commit** — `feat(ia): scope filtering, three-level tree build and a non-tautological tie`

---

### Task 4: The two fleet-wide gates

**Files:**
- Modify: `scripts/lib/iaDomByFund.mjs`
- Test: `tests/iaDomByFund.test.mjs`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `DUPLICATE_YEAR_THRESHOLD = 0.5`; `duplicateYearGate(totalsByFy: Map<number, Map<string, number>>): {fy: number, against: number, share: number}[]`; `fundPresenceGate(nonZeroByFy: Map<number, Map<string, number>>): {fy: number, fund: string}[]`.

Both return the **offending** years; an empty array means clean. Measured basis (spec §8.4): background adjacent-year per-city identity is 0.0–0.7% across 47 pairs; the single real hit is 99.7%. The threshold sits in a gap two orders of magnitude wide.

`fundPresenceGate` flags a (fund, year) that has rows but **zero** non-zero cells while that fund carries non-zero cells in an adjacent year — the FY2027 Proprietary shape, which a row-count check cannot see because the rows are present and every tree ties.

- [ ] **Step 1: Write the failing tests**

```js
it('flags a year whose per-city totals are >50% identical to a neighbour', () => {});
it('does NOT flag ordinary adjacent years at the measured 0-0.7% background', () => {});
it('catches the duplicate wherever it sits — FY2025 as readily as FY2023', () => { /* Review Focus 5 */ });
it('ignores city-years that are zero on BOTH sides when computing the share', () => {});
it('flags a fund with rows but zero non-zero cells beside a non-zero neighbour', () => {});
it('does NOT flag a fund that is legitimately tiny but non-zero', () => { /* Permanent Fund, ~$0.01B */ });
it('returns an empty array for a clean file', () => {});
```

- [ ] **Step 2: Run to verify it fails.**
- [ ] **Step 3: Implement both gates.**
- [ ] **Step 4: Run to verify it passes.**
- [ ] **Step 5: Commit** — `feat(ia): duplicate-year and fund-presence gates, measured against the fleet`

---

### Task 5: Fetcher

**Files:**
- Create: `scripts/fetchIaDomByFund.mjs`
- Test: `tests/iaDomByFundFetch.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `DATASET_IDS_BY_FUND`, `LANDING_URL_BY_FUND`, `assertMultiPartCsvZip(buf: Buffer): string[]`, `fetchByFundDataset(id, dir?)`, `fetchByFundMeta(id, dir?)`.

⚠ **Order is load-bearing** (family A's lesson): the ZIP lands **first**, then the metadata. The other way round, a failed download leaves old bytes beside a new `lastUpdated` and every row is stamped with a date the publisher never asserted for them.

- [ ] **Step 1: Write the failing tests**

```js
it('accepts a multi-part payload and returns every CSV entry name', () => {});
it('THROWS when the payload is not a ZIP (magic bytes, not the extension)', () => {});
it('cites the catalogue landing page, never the signed download URL', () => {});
```

- [ ] **Step 2: Run to verify it fails.**
- [ ] **Step 3: Implement the fetcher**, writing `<id>.zip` then `<id>.meta.json` into `_acfr-work/ia-dom/`.
- [ ] **Step 4: Run to verify it passes.**
- [ ] **Step 5: Commit** — `feat(ia): multi-part aware fetcher for datasets 923/924/926/929`

---

### Task 6: The loader

**Files:**
- Create: `scripts/loadIaDomByFund.mjs`
- Test: `tests/iaDomByFundLoad.test.mjs` (pure helpers only — no DB in unit tests)

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces: CLI `node --env-file=.env scripts/loadIaDomByFund.mjs --dataset <923|924|926|929> --scope <scope> [--fy N] [--dry-run]`; exported pure helper `dataSourceString(descriptor, fy, scope): string`.

`data_source` format, extending family A's shape:

```
Iowa DOM <title> — <axis> (FY<year> <actual|adopted>, <all funds|general fund|total governmental>, excl. transfers and financing sources)
```

Entity join: key on the descriptor's `codeCol` against `iaEntityByCityCode` from `scripts/data/iaDomEntities.mjs`. **Never on the name** — 926 carries 946 codes under 956 names; keying on name forks ten cities while every total still ties. The registry needs no regeneration (verified: 100% join on all four).

Non-negotiables carried from family A:
- `.schema('treasury')` on the never-overwrite lookup, and **check its `error`** — `maybeSingle()` returns `data:null` both for "no row" and for failure.
- Use `classifySyncResult`; the RPC reports failure **inside** a successful call.
- `ensureMunicipality()` runs before the write, so a refused load strands orphan entities — resolve the entity first, but only create after the write is accepted.
- Skip all-zero city-years; never write $0.
- Run both gates over the parsed file **before** any write, and abort the run on a hit.

- [ ] **Step 1: Write the failing tests**

```js
it('builds the data_source string with the exact scope wording', () => {});
it('resolves a city by CODE, not by name', () => { /* two spellings, one code → one entity */ });
it('skips a city-year present in this dataset but absent from its counterpart', () => { /* Review Focus 3: no half-row */ });
it('refuses the whole run when a gate returns a hit', () => {});
```

- [ ] **Step 2: Run to verify it fails.**
- [ ] **Step 3: Implement the loader.**
- [ ] **Step 4: Run to verify it passes**, then `npm test` for the whole suite.
- [ ] **Step 5: Commit** — `feat(ia): by-fund loader for families B and C at three scopes`

---

### Task 7: Registry entries for B and C

**Files:**
- Modify: `scripts/data/basisRegistry.mjs`, `scripts/data/fundScopeRegistry.mjs`, `scripts/data/auditGradeRegistry.mjs`, `scripts/data/fundScopeExpectations.mjs`

**Interfaces:**
- Consumes: `dataSourceString` (Task 6) — patterns must match what the loader writes.
- Produces: registry ids `ia-dom-by-fund-actual` and `ia-dom-by-fund-adopted`.

One pattern per family, **byte-identical across the three axis registries**, enumerating the fiscal years to the loaded window so an out-of-window string cannot be classified. `audit_grade` is a considered `unknown` with evidence (ch. 11 audits go to the Auditor of State; these come from the Department of Management). Each entry carries its `document` and `figures` evidence.

- [ ] **Step 1: Write the failing test** — extend `tests/auditGradeRegistry.test.mjs` / `tests/budgetAxesRegistry.test.mjs` so every scope string the loader can emit classifies to the intended value, and an out-of-window year classifies to `unknown`.
- [ ] **Step 2: Run to verify it fails.**
- [ ] **Step 3: Add the entries.**
- [ ] **Step 4: Verify** — `npm test`, then `npm run verify:registry-parity`. Expected: PASS, patterns byte-identical.
- [ ] **Step 5: Commit** — `feat(ia): register the by-fund families on all four axes`

---

### Task 8: Fill family A's FY2023 gap

**Files:**
- Modify: `scripts/lib/iaDom.mjs` (the `FY_WINDOW.operating` array and its comment), the four registries from Task 7
- Test: `tests/iaDom.test.mjs`

Spec §11. 925 holds a clean flat FY2023 ($7,924,602,718 excl. transfers). This is the **only** year family A takes beyond its existing window — FY2019–2022 belong to B, and duplicating them is the fork named in §4.

⚠ The comment above `FY_WINDOW` currently states the false claim that 923 is a different measurement from 925. Correct it here (spec §6.1).

- [ ] **Step 1: Write the failing tests**

```js
it('admits FY2023 to the operating window', () => { expect(inWindow(2023, 'operating')).toBe(true); });
it('still REFUSES FY2013-FY2016', () => {});
it('does NOT admit FY2019-FY2022 — those belong to family B', () => {});
it('classifies the FY2023 family-A source string as actual / all_funds', () => {});
```

- [ ] **Step 2: Run to verify it fails.**
- [ ] **Step 3: Add FY2023 to `FY_WINDOW.operating`, update the four registry patterns, and correct the comment.**
- [ ] **Step 4: Run to verify it passes** — `npm test` and `npm run verify:registry-parity`.
- [ ] **Step 5: Commit** — `feat(ia): fill family A's FY2023 gap from 925; correct the 923-vs-925 comment`

---

### Task 9: Pilot run and IO measurement

**Files:** none (operational). Records its result in the plan and the spec.

⚠⚠ **This task gates Task 10 and must not be skipped.** Every IO figure in the spec rests on family A's ~100 blocks/row, measured on a **nine-leaf flat tree**; these trees are roughly three times larger. The spec's ~110 GB estimate is explicitly untrustworthy.

- [ ] **Step 1: Fetch the four datasets** — `node scripts/fetchIaDomByFund.mjs` (~2.3 GB into `_acfr-work/ia-dom/`; `G:` has ~5 TB free).
- [ ] **Step 2: Run the pilot** — `node --env-file=.env scripts/loadIaDomByFund.mjs --dataset 926 --scope all_funds --fy 2016` (~940 rows, and FY2016 is one of the recovered years).
- [ ] **Step 3: Measure** — read `extensions.pg_stat_statements` (`shared_blks_read`, `temp_blks_written`) **after the run, over a genuine window**. Record blocks/row.
- [ ] **Step 4: Verify the written rows** — confirm ~940 budgets, 0 uncited, 0 wrong axes, trees tie, and the live API returns non-null `data_source_info` for two cities. **Ask the API what it serves, not the DB what it stores.**
- [ ] **Step 5: Set the day-split** from the measurement and write it into this task before proceeding. **Stop and report to Chris if the projection exceeds the daily IO budget** — that is a scope decision, not an execution one.

#### Measurement (2026-12-01, 926 FY2016 `all_funds`, 944 rows written in 3m23s)

Window 22:56:14→22:59:45 UTC. Statement `-7609420310654380442`
(`treasury_sync_city_budget` via PostgREST), baseline taken at 22:50.

| | ours (944 rows) | family A (18,884 rows, same statement) | ratio |
|---|---|---|---|
| `shared_blks_read` | 55,331 → **58.6/row** | 359,322 → 19.0/row | **3.08x** |
| `shared_blks_dirtied` | 53,509 → **56.7/row** | 237,383 → 12.6/row | **4.51x** |
| `shared_blks_hit` | 898,361 → 951.7/row | 7,904,685 → 418/row | 2.28x |
| `temp_blks_written` | **0** | 0 | — |

Whole-instance diff over the same window was 58,531 read / 55,021 dirtied, so
the loader's own lookups and all background traffic together add ~3,200 blocks:
**the RPC is essentially the whole cost.**

**0.901 MB/row** (read + dirtied, at 8 KB/block). The spec's "about three times
larger" is right for reads and **low for writes**.

- Full sweep (138,300 rows): **~122 GB** of measured block traffic.
- Family A's own footprint on this instrument was **4.55 GB** — and it was
  reported as **17.5 GB** of billed Disk IO, a 3.85x gap (WAL, index
  maintenance, checkpointer). On that ratio the sweep is **~470 GB billed**.
- **5,175 of our rows cost what all 18,884 of family A's did.** This number is
  instrument-independent: the billed/measured gap cancels out of the ratio.

**⛔ The spec's 12-day split (one family+scope per day) puts 16,992 rows —
~15 GB measured, ~3.3x family A's entire load — into a single day.** Referred
to Chris under Step 5's own instruction; the day-split below is a recommendation,
not yet an approved schedule.

Recommended: cap a day at **~5,200 rows** (one family-A footprint), giving
923 and 924 one day per scope and splitting 926/929 into three day-parts of six
fiscal years each → **~27 days**. At 2x family A per day, ~14 days.

---

### Task 10: The staged sweep

**Files:** none (operational).

Twelve runs — four datasets × three scopes — ~46,100 rows per scope, ~138,300 total. One (dataset, scope) group per day per Task 9's split.

- [ ] **Step 1: Run one group**, in the order `all_funds`, `general_fund`, `total_governmental`, finishing all four datasets at a scope before moving on, so a halt leaves a coherent scope rather than a partial one.
- [ ] **Step 2: Verify the group** — row counts against the spec's §5.1 expectation, 0 uncited, 0 wrong axes, no forks (`npm run check:forks`).
- [ ] **Step 3: Register the created ids** — `node --env-file=.env scripts/registerCreatedRows.mjs --milestone iowa-dom-by-fund --pending`, then **plain** `syncFrozenInvariantState.mjs`. ⚠ Never `--set-baseline` to make a failing check pass.
- [ ] **Step 4: Re-check IO** after the first full group and compare with Task 9's projection. Revise the split if it is off.
- [ ] **Step 5: Repeat** for the remaining groups, then open the PR with "Data this needs from the API" and the two refused years documented.

#### Schedule (Chris chose ~2x family A per day, 2026-12-01)

Cap **~10,400 rows/day** (~11 fiscal years). Scope order is `all_funds` →
`general_fund` → `total_governmental`, finishing all four datasets at a scope
before moving on.

| day | group | rows | status |
|---|---|---|---|
| pilot | 926 `all_funds` FY2016 | 944 | ✅ 2026-12-01 |
| 1 | 926 `all_funds` FY2009-15, FY2017-20 | 10,381 | ✅ 2026-12-01 |
| 2 | 926 `all_funds` FY2021-26 + 923 `all_funds` FY2019-25 | ~10,400 | |
| 3-4 | 929 `all_funds` (18 FY) | ~16,990 | |
| 5 | 924 `all_funds` (7 FY) | ~6,610 | |
| 6-9 | `general_fund`, all four datasets | ~46,260 | |
| 10-14 | `total_governmental`, all four datasets | ~46,260 | |

**Measured after day 1:** 0.788 MB/row (50.0 read + 50.9 dirtied blocks), vs
the pilot's 0.901 — the pilot paid a cold-cache premium on its single year.
Day 1 cost **7.99 GB**, **1.76x** family A's entire load. 10,381 calls for
10,381 rows: 1:1, no retries. Remaining ~127,000 rows ≈ 98 GB over 13 days.
**Split not revised.**

---

## Self-Review

**Spec coverage.** §5.1 IO → Tasks 9, 10. §5.3 downloads → Task 5. §6.1 corrected fact → Tasks 2, 8. §7.1 windows → Task 2. §7.2 scopes → Task 3. §7.3 exclusions → Task 3. §7.4 tree/pruning/labels → Task 3. §7.4b tie → Task 3. §7.4c entity join → Task 6. §7.5 descriptors → Task 2. §7.6 axes → Task 7. §8.1/§8.2 defects → Task 2 (windows) + Task 4 (gates). §8.3 no banner entries → covered by *not* adding them; Task 7's test asserts out-of-window years classify `unknown`. §8.4 rules → Task 4. §9 execution notes → Task 6 and Task 10. §11 FY2023 → Task 8. §12 no outreach → no task, correctly.

**Gaps found and fixed:** §8.3 originally had no task; its guarantee is now asserted in Task 7's test rather than left implicit.

**Type consistency.** `fundInScope`, `buildFundTree`, `checkFundTree`, `duplicateYearGate`, `fundPresenceGate`, `streamParts`, `dataSourceString`, `inWindowByFund` are each named once and used under that name throughout. `BY_FUND` descriptor field names are fixed in Task 2 and consumed unchanged in Tasks 3, 5, 6.

**Review Focus coverage.** 1 and 2 and 4 → Task 3 tests; 3 → Task 6 test; 5 → Task 4 test. ZIP64/part-count change → Task 1 test.

**Proportion.** Plan is shorter than the spec; code blocks are test names and assertions only, with no function bodies.
