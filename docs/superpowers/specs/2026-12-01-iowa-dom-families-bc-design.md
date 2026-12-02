# Iowa DOM families B and C — three-level trees by fund

**Status:** design, awaiting approval
**Date:** 2026-12-01
**Predecessor:** `2026-11-30-iowa-dom-statewide-design.md` (family A, shipped as PR #423)

---

## 1. Intent

Iowa is loaded today only as family A: a **flat, nine-leaf, all-funds** series
from datasets 925/928, FY2007-FY2018. A reader can see that Iowa City spent
$X, and nothing about what on, or out of which fund.

Families B and C load the publisher's **by-fund** datasets, which carry a real
three-level hierarchy — **fund → program → line item** — and therefore give
Iowa:

1. **Drill-down that works.** Family A's flat tree dims to empty on a leaf
   click (the Ohio AOS limitation). These have genuine structure.
2. **A General Fund scope, for the first time.** Family A could not derive one;
   the fund column here is explicit.
3. **`total_governmental` as well**, because the seven funds split cleanly into
   six governmental plus Proprietary.
4. **FY2013-FY2016 back.** Family A excludes those years on the Money Out side
   — the publisher's 925 export is missing ~$6.4B there. Dataset 926 is
   complete across that window, so the years return as a clearly-labelled
   **adopted** series.

### Why now

Iowa DOM has **not** repaired 925. Checked 2026-12-01: the catalogue still
reports `lastUpdated 2026-08-04T10:09:50` and 179,310 rows, byte-identical to
the copy pulled on 2026-11-30. The defect was reported to the publisher the
same morning this design was written, so a repair may come, but the FY2013-16
hole is live today and C does not depend on the publisher acting.

---

## 2. Goals

* Load 923/924 (actual, FY2019+) and 926/929 (adopted, FY2009+) as three-level
  trees at **three fund scopes**: `all_funds`, `general_fund`,
  `total_governmental`.
* Keep every figure cited to a stable publisher landing page.
* Refuse — loudly — the two publisher defects this design identifies, by rules
  that would catch the same class of defect in a future vintage.
* Stay methodologically comparable with family A, so Iowa's own series can be
  read together.

## 3. Non-goals

* **Repairing the publisher's data.** Where a year is defective it is excluded,
  not reconstructed, interpolated, or spliced from a neighbour.
* **A governmental-*operating* scope.** The files do not separate operating
  from capital within a fund, so `governmental_operating` (the Virginia value)
  is not derivable and must not be asserted.
* **Counties.** 936/938/939 are a separate, clean, wide-format job.
* Changing family A's existing rows.

## 4. Anti-goals — what would make this a failure even if it ran

* **Publishing a year whose dollars belong to a different year.** 923's FY2023
  slot holds FY2024's figures; loading it would state a wrong number for Iowa
  under a correct-looking label.
* **Publishing a year with an entire fund silently absent.** FY2027's
  Proprietary fund is zero in both adopted files; the rows are present, so every
  tree ties while the city is understated by roughly a third.
* **Creating a fork.** Loading the same measurement twice under two
  `data_source` strings (see §6.1) would put two different numbers on screen for
  one city-year with no way for a reader to choose.

---

## 5. Constraints

### 5.1 Disk IO is the binding constraint

Family A wrote 18,884 rows for roughly **17.5 GB** of Supabase read IO, against
a production database on a small compute size with a daily IO budget
(ev-cto decision 0038). This job writes **~46,100 rows per scope, ~138,300 in
total** — about 7.3x family A.

The naive extrapolation (~100 blocks/row) gives ~110 GB, but that figure was
measured on a **nine-leaf flat tree** and these trees are about three times
larger. **The estimate is not trustworthy and must not drive the schedule.**

> **Required first step:** build the loader, run **one pilot** — 926 FY2016
> `all_funds`, ~940 rows — over a genuine window, read
> `extensions.pg_stat_statements` (`shared_blks_read`, `temp_blks_written`)
> after it, and set the day-split from that measurement. Never extrapolate from
> a two-minute run.

The sweep is then split across days, one (family, scope) per day.

### 5.2 Source volume is not write volume

13,278,251 source rows collapse roughly **500:1** into city-year trees. Only
**7.8% of cells carry money**: the median city-year has **26 non-zero leaves**
(p95 48, max 123) out of 190-555 raw rows. Zero leaves are pruned (§7.4), so
payload stays near 3x family A's, not 20x.

### 5.3 Downloads

| id | title | rows | parts | size |
|---|---|---|---|---|
| 923 | City Actual Expenditures by Fund | 2,454,340 | 4 | 425 MB |
| 924 | City Actual Revenues by Fund | 3,651,911 | 5 | 628 MB |
| 926 | City Budget Expenditures by Fund | 3,792,643 | 5 | 637 MB |
| 929 | City Budget Revenues by Fund | 3,379,357 | 5 | 581 MB |

Cache in `_acfr-work/ia-dom/` (a junction to `G:`, which has ~5 TB free).
**Never** `_acfr-work/ia/` — that holds the Iowa state ACFR corpus.

⚠ `/datasets/<id>/rows.csv` 303-redirects to a signed Google URL expiring in
six hours and serves a **ZIP**. Cite `https://data.iowa.gov/catalog/dataset/<id>`
— never the download URL.

---

## 6. Approaches considered

Three were put up; **A was chosen.**

**A — three scopes on both families (chosen).** 138,300 rows. `all_funds` +
`general_fund` + `total_governmental` on B and C alike. Richest result; largest
IO exposure; roughly six load days. Chosen because the three scopes come from a
single parse — the marginal cost is writes alone — and `total_governmental` is
what makes Iowa comparable with the states TT already holds on that scope
(Colorado DOLA, Virginia APA).

**B — two scopes, `total_governmental` deferred.** 92,300 rows, ~4 days. Hits
the stated goal and defers the least-demanded scope. Rejected: the deferral
saves one day of IO and costs a second pass over the same files later.

**C — scopes concentrated on the actuals** (C at `all_funds` only, B at all
three). 70,500 rows, cheapest. Rejected: it buys the wrong thing. Iowa's General
Fund line would begin at FY2019 with no adopted history, when 926 can carry a
General Fund series back to **FY2009** — an 18-year run TT rarely has.

### 6.1 One decision that followed from a corrected fact

An earlier reading held that **923 is a different instrument from 925**,
disagreeing 4.5% with "only 2 of 939 cities tying", and family A's window stops
at FY2018 for that reason. **That is false.** The actuals overlap is
FY2019-FY2023, five years, not the single year it was measured on:

| FY | cities tying exactly | 923 statewide | 925 statewide | gap |
|---|---|---|---|---|
| 2019 | 940 / 941 | $6.410702B | $6.410711B | −0.00% |
| 2020 | 939 / 941 | $6.950746B | $6.946324B | +0.06% |
| 2021 | 940 / 940 | $7.343887B | $7.343887B | +0.00% |
| 2022 | 937 / 940 | $7.607945B | $7.607991B | −0.00% |
| 2023 | **2 / 939** | $8.284248B | $7.924603B | +4.54% |

⚠ **This table compares cities present in BOTH files.** 923 FY2021 carries 941
cities and 925 carries 940; the extra one is **CLUTIER ($225,924)**, which is
why the loader's own FY2021 total is $7,344,112,810 — that figure less CLUTIER
is $7,343,886,886, inside the rounding of the $7.343887B above. The two numbers
have different populations, not a discrepancy.

923 **is** the same filings at finer granularity, and the 4.5% was measured on
the one corrupted year. Consequences:

* There is **no 3-4% step at FY2019**. The A↔B boundary is a granularity change.
* ⛔ **Do not also extend family A from 925 into FY2019+.** B's three-level rows
  and A's flat rows would then carry identical numbers under two `data_source`
  strings. That is the fork named in §4.
* `FY_WINDOW` in `scripts/lib/iaDom.mjs` still states the false claim in a
  comment. Correct it in this PR.

C remains genuinely separate: 926 runs 12-18% above 925's `budget` column even
in years where 925 is complete (FY2012 $6.658B vs $5.939B), from a different
silver table.

---

## 7. The design

### 7.1 Year windows — deliberately four different arrays

| dataset | basis | window | excluded |
|---|---|---|---|
| 923 actual expenditure | `ACTUAL` | FY2019-2022, FY2024-2025 | **FY2023** (§8.1) |
| 924 actual revenue | `ACTUAL` | FY2019-2025 | — |
| 926 adopted expenditure | `ADOPTED` | FY2009-2026 | **FY2027** (§8.2) |
| 929 adopted revenue | `ADOPTED` | FY2009-2026 | **FY2027** (§8.2) |

⚠⚠ **These must not be collapsed into shared constants.** Family A was bitten by
exactly this: a tidier single window silently drops sound revenue years or
re-admits a defective expenditure year. Each array carries its reason inline.

### 7.2 Scopes

| scope | funds included | tree depth |
|---|---|---|
| `all_funds` | all 7 | fund → program → line item |
| `total_governmental` | all but `Proprietary Fund` | fund → program → line item |
| `general_fund` | `General Fund` only | program → line item |

`general_fund` is two levels because its root *is* the fund. This is a valid
shallower tree, not a defect — family A already writes a **one-level** flat tree
through the same `treasury_sync_city_budget` RPC, so varying depth is supported.
⚠ The builder should still confirm the `hierarchy` JSON the RPC stores renders
at both depths before the sweep, not after it.

⚠ `fund_scope` is part of the RPC's key (§9), which is what lets the three
scopes coexist for one (city, year, dataset) rather than overwriting each other.
**Three scopes of the same city-year are not a fork** — they are three different
declared measurements, each classified by its own registry entry. The fork risk
in §4 is a *duplicate* measurement under two source strings, which is a
different thing.

### 7.3 Exclusions — they map onto family A exactly

| dataset | category excluded |
|---|---|
| 923 | `Other Financing Uses` |
| 926 | `Transfers` |
| 924, 929 | `Other Financing Sources` |

⚠ The expenditure strings **differ between 923 and 926 for the same concept**. A
shared constant fails to exclude on one side.

The single `Other Financing Sources` category contains precisely family A's
three revenue exclusions — verified by line item: regular transfers in,
proceeds of debt, proceeds of capital asset sales (plus TIF transfers in). So
B and C stay comparable with A without a bespoke rule.

**Transfers are excluded at every scope, including `general_fund`.** Measured:
including them moves adopted General Fund revenue ÷ expenditure from 1.27-1.33
to **1.39-1.43** — *further* from balance. The ~1.3 ratio is therefore a
property of how Iowa cities budget their General Fund, not an artifact of the
exclusion, and must not be engineered away.

### 7.4 Tree construction

* Labels are the **publisher's own strings, verbatim**, never re-titled —
  including the publisher's typo `Micellaneous` in 924 (`Miscellaneous` in 929).
* **Zero and blank leaves are pruned.** Blank and explicit `0` both mean "no
  money"; the publisher flips between them by year in both directions (923/924
  switch blank→0 at FY2023; 926 goes the other way at FY2025, 152,372 blanks).
* ⚠ **Blank leaf *labels* are a different thing and must not be dropped.**
  923 and 924 carry blank `line_item` strings holding **$277M and $314M**
  outside the excluded categories. They get an explicit label; 926/929 have none.
* An **all-zero city-year is skipped**, never written as $0 (family A's rule).
* ⚠ 929 carries a phantom eighth fund, `"Debt Service"` (distinct from
  `"Debt Service Fund"`), 946 rows in FY2009-10 only, summing to $0. It must not
  become an empty fund node.

### 7.4b Root derivation and the tie

The root total for each (city, year, scope) is **re-derived from the publisher's
rows** — all rows for that scope, less the excluded category — while the tree is
built by summing its own pruned leaves. The two therefore arrive **by different
paths**, so the root-vs-leaves tie can actually fail.

⚠ Do not replace this with a database-side `total = Σ items` check. That is
fully tautological and proves nothing. (Family A learned this; see
`loadIaStatewide.mjs:145`.)

⚠ Pruning zero leaves must not change the root. It cannot, since the pruned
leaves are zero — but the tie is what proves it on every row.

### 7.4c Entity resolution — key on the code, never the name

Family A keys its 947 cities on the publisher's stable `city_code`, because
**9 cities are published under two spellings** and keying on name would sever
their history mid-series while every total still tied.

The by-fund datasets name that column four ways (§7.5). **Verified 2026-12-01 —
every code joins to family A's existing registry:**

| dataset | code column | distinct codes | matched to registry | distinct names |
|---|---|---|---|---|
| 923 | `city_id_code` | 942 | **942 (100%)** | 942 |
| 924 | `city_id_code` | 942 | **942 (100%)** | 942 |
| 926 | `city_code` | 946 | **946 (100%)** | **956** |
| 929 | `code` | 946 | **946 (100%)** | 949 |

⚠⚠ **Look at 926: 946 codes, 956 names.** Ten surplus spellings for the same
cities — the hazard is live in these files, not just in 925. `iaDomEntities.mjs`
needs no regeneration; the existing registry covers all four datasets.

### 7.5 Column descriptor table

Four datasets name the same things four ways. **One table, or they disagree
silently** — this is family A's `LEAF_KEY` trap fourfold.

| | leaf | mid | money | city id |
|---|---|---|---|---|
| 923 | `line_item` | `expenditure_program` | `expenditure_amount` | `city_id_code` |
| 924 | `revenue_line_item` | `revenue_type` | `revenue_amount` | `city_id_code` |
| 926 | `expense_line_item` | `expenditure_program` | `value` | `city_code` |
| 929 | `revenue_line_item` | `revenue_type` | `value` | **`code`** |

⚠ Program labels drift between 923 and 926 (`Business Type / Enterprise` vs
`Business Type/Enterprise`, `Culture and Recreation` vs `Culture & Recreation`).
⚠ 929 types `gnis_feature_id` as Integer where the others use String.

### 7.6 Reader-visible axes

* `basis`: `ACTUAL` for B, `ADOPTED` for C.
* `audit_grade`: a **considered `unknown`**, same as family A. Iowa Code ch. 11
  audits are filed with the **Auditor of State**; these datasets come from the
  **Department of Management** and carry no audit attestation.
* `fund_scope`: as §7.2, with registry evidence per entry.

---

## 8. The two defects this design refuses

Both were **corroborated before being recorded**, by independent legs that did
not see each other's work.

### 8.1 923's FY2023 slot holds FY2024's dollars

FY2023 and FY2024 are the same numbers: **935 of 938 cities identical to the
cent**, 305,834 of 306,048 leaf cells (99.9%), statewide apart by $598,622 on
$10.2B. Across **47 other year pairs in all four datasets the background
identity rate is 0.0-0.7%.**

**Which year is wrong — FY2023.** Three independent channels agree:

1. **Anchor regression** (blind sweep, raw files only, told nothing of the
   pattern): the shared vector fits FY2024 revenues at 0.1013 — own-year
   tightness, controls at ~0.09 — and FY2023 revenues at 0.1762, which is
   adjacent-year behaviour.
2. **925 as a third instrument:** 923 ties 925 exactly in FY2019-22 and breaks
   only at FY2023 (§6.1). 925's FY2023 of $7.9246B is the genuine figure.
3. **External, audited ACFRs** — ten cities via the Federal Audit Clearinghouse,
   never touching DOM: FY2023→FY2024 **+7.29%**, with every city's operating
   spend rising. The two 923 slots show ~0% growth, which is incompatible;
   taking 925's FY2023 as true implies +4.54%, the same sign and order.

Benign reading: the FY2023 slice of the export was most likely built from the
FY2024 snapshot — an off-by-one in a year parameter. **Nothing here is a claim
about any city's own books or its filed AFR.**

True FY2023 three-level detail is simply **absent** from 923.

### 8.2 926/929 FY2027 publish Proprietary as $0

FY2027 Proprietary is **$0.00 in both files** (926: $4,434,261,485 → 0; 929:
$4,409,967,122 → 0); 929's Permanent Fund is zero too. That is ~11.5 standard
deviations below the mean year-over-year move across the prior 18.

⚠⚠ **The rows are present and zero** — unlike 925's FY2013-16, where rows are
absent. 926 keeps all 15,040 Proprietary rows with **0 non-zero**, every
enterprise line item at full per-city row count (Sewer $601.7M→0, Water
$534.5M→0, Electric $359.9M→0). **A row-count completeness gate cannot catch
this and every tree still ties.**

Reappearance check: **negative.** Excluding Proprietary, FY2027 grows a normal
+0.59%/+3.19%; nothing was reclassified into the other funds.

**External leg — the cities' own adopted FY2027 books:** Cedar Rapids
$444,958,443; Ames $209,245,383; Des Moines $167,467,889; Davenport
$107,768,483; Iowa City $81,695,336. Five cities alone hold **>$1.0B** that DOM
publishes as zero. Iowa City's book reproduces **DOM's own Adopted Budget
Summary form, line 25 Enterprise = $81,695,336** — the figure was certified on
the state's form and the dataset shows $0.

Benign reading: FY2027 is the newest year in the extract and the enterprise
schedule is a separate page of the certified form; full scaffolding at zero is
the signature of a join returning nothing, not of a reporting change.

### 8.3 Neither defect produces a reader-facing banner

`src/data/figureFlags.ts` surfaces corroborated flags **on figures TT publishes**,
and `tests/figureFlags.test.ts` fails both ways — an unsurfaced loaded entry, and
a surfaced entry with nothing loaded.

Both defects here end in **exclusion**, so no figure reaches a reader and **no
`figureFlags.ts` entry is created.** This follows family A's FY2013-16
precedent, and the Milledgeville distinction holds: these are *structurally*
wrong figures — a year holding another year's dollars, a year with a whole fund
zeroed — where loading would make TT assert something the source never said.
That is the Dallas-$0-rollup case, not the Milledgeville case.

The corroboration is recorded in this document and in the Iowa memory file so
the reasoning survives; a builder must not add banner entries for excluded years
or the test will fail.

### 8.4 Both become rules, not year lists

* **Duplicate-year gate.** Refuse a year whose per-city totals are identical to
  an adjacent year's for more than **50%** of shared cities. Measured spread:
  0.0-0.7% background across 47 pairs, 99.7% for the one hit — the threshold
  sits in a gap two orders of magnitude wide.
* **Per-(fund, year) non-zero presence gate.** Refuse a year in which a fund has
  rows but **zero** non-zero cells, while carrying non-zero cells in adjacent
  years.

Both are fleet-wide rules. A future vintage that repeats either defect in a
different year is caught without anyone revisiting this document.

---

## 9. Execution notes carried from family A

* ⛔ Write path is **`treasury_sync_city_budget`**, not `_budget_tree`. It takes
  `p_source_url`/`p_source_date` as parameters and keys on
  **(muni, fy, dataset, fund_scope, basis)** — note `fund_scope` is in the key,
  which is what lets three scopes coexist.
* ⛔ `.schema('treasury')` is required on the never-overwrite lookup, and its
  **`error` must be checked** — `maybeSingle()` returns `data:null` both for
  "no row" and for failure.
* ⛔ **The RPC reports failure inside a successful call.** Use
  `classifySyncResult`; a transport-only check counts a refused write as written.
* ⛔⛔ Registry entries in `scripts/data/*Registry.mjs` are not enough — run
  `node --env-file=.env scripts/syncRegisteredFamilies.mjs` or the gate refuses
  on a stale DB mirror.
* ⛔⛔ **`ensureMunicipality()` runs before the write**, so a refused load strands
  orphan entities. Order matters.
* ⛔⛔ **Register created ids after every load**, then run plain
  `syncFrozenInvariantState.mjs` (never `--set-baseline`).
* ⚠ Loader code goes through the **Write tool**, not shell heredocs — quoted
  heredocs eat backslashes and these parsers carry regexes.
* ⚠ Test fixture paths: use `fileURLToPath`, never
  `new URL(...).pathname.replace(/^\//, '')`, which is correct only on Windows.

---

## 10. Left to the builder

* Module layout. Suggested: extend `scripts/lib/iaDom.mjs` with a
  `BY_FUND` descriptor table (§7.5) and a separate `loadIaDomByFund.mjs`,
  parameterised by dataset and scope.
* A multi-part ZIP reader. Family A's `assertSingleCsvZip` correctly refuses
  these; the new reader must take entry sizes from the **central directory**
  (the publisher streams, so local headers carry `0xFFFFFFFF`) and handle the
  ZIP64 extra field rather than clamping.
* Exact `data_source` strings and the four registry patterns, which must be
  byte-identical across `basisRegistry`, `fundScopeRegistry`,
  `auditGradeRegistry` and `fundScopeExpectations`.
* The label given to blank line items (§7.4).
* Pilot design and the resulting day-split (§5.1).

---

## 11. FY2023 — DECIDED: fill it (Chris, 2026-12-01)

**FY2023 will be a hole in family B.** Its three-level detail is unusable and
925 holds a clean flat FY2023 ($7.9246B, excl. transfers).

Options:

1. **Fill it** — load FY2023 alone at flat granularity from 925 under family A's
   `data_source`. ~940 rows, the existing merged loader, no new parsing. Iowa's
   Money Out then has no gap, with one year at lower detail. Costs: FY2023 must
   be added to the four **byte-identical** registry patterns that enumerate
   family A's years (`basisRegistry`, `fundScopeRegistry`, `auditGradeRegistry`,
   and the `fundScopeExpectations` entry), and
   `fundScopeExpectations['ia-dom-city-flat']` rises from **18,884** to ~19,824.
   The frozen-invariant state must be re-synced afterwards.
2. **Leave it empty** — B simply skips FY2023, and the reader sees a gap.

**Chosen: (1), approved by Chris 2026-12-01.** It is cheap, uses shipped code,
and a one-year granularity dip is a smaller harm to a reader than a missing
year. It is not a splice: 923 and 925 are the same measurement (§6.1), so the
flat FY2023 is continuous with the three-level years around it.

⚠ This is the **only** year family A takes from 925 beyond its existing window.
Do not let it become a precedent for extending A across FY2019-2022 — those
years belong to B, and duplicating them is the fork named in §4.

---

## 12. Not doing: contacting the publisher

Three findings in this document would be useful to Iowa DOM — §8.1, §8.2, and
the `transformSql` observation in §6/§5 that every defect originates upstream in
the silver tables rather than in the published views.

**No further outreach, by Chris's decision (2026-12-01).** A report covering the
FY2013-16 gap already went to the publisher on 2026-12-01; nothing more is sent
unless the work is *completely blocked*, which it is not — every defect here is
handled by exclusion and by the fleet-wide gates in §8.4.

⚠ A future session must not "helpfully" email these findings. If the publisher
repairs a dataset, that is detected by the `lastUpdated` check in §1, not by
correspondence.
