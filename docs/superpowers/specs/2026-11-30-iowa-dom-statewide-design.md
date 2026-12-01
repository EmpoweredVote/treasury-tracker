# Iowa DOM statewide load — design

**Date:** 2026-11-30
**Status:** design, approved by Chris 2026-11-30 (series + counties + rollout)
**Branch:** `feat/iowa-dom-statewide`

---

## 1. Intent, and why

Treasury Tracker holds **one** Iowa entity today — the state node. Iowa is one of
twenty states in that position, and it is the best remaining candidate for a
whole-state batch: the Iowa Department of Management publishes every city's
budget-form filing as free, no-key, machine-readable bulk data, with revenue and
expenditure, budget and actual, back to FY2007.

This load puts **947 Iowa cities** on the map in one campaign, with both Money In
and Money Out, every figure cited to a URL a reader can open.

The reason Iowa was chosen over the larger prize: Illinois collects 9,200+ AFRs a
year but publishes them only as PDFs. Illinois is a scraping project. Iowa is a
download. Details in `reference_iowa_dom_local_budgets`.

---

## 2. Goals

1. **947 Iowa cities, actual figures**, as two dataset types: `operating`
   (expenditure by function, **FY2007–2012 and FY2017–2023**) and `revenue`
   (revenue by source, **FY2007–2023**). The operating gap is §8.1.
2. **28,324 budget rows** — **12,265 operating** (FY2007–12 + FY2017–23, per §8.1)
   + **16,059 revenue** (FY2007–23) — carrying **254,916 line items**
   (110,385 + 144,531), every one of them sourced.

   These are the counts *after* every gate: dedup, the §8.1 year exclusion, and
   the completeness gate, which skips **4 operating** city-years (the FY2020
   cities) and **1 revenue** city-year. The revenue file is otherwise exactly
   9.00 leaves per row across all 17 years — that single short row is the only
   one in 16,060, and it is skipped rather than written short.
3. **Every row cited to a resolving URL with a `source_date`**, so the source
   chip actually renders for a reader.
4. **No entity forked**, using the publisher's own stable id.
5. The axis values (`fund_scope`, `basis`, `accounting_basis`, `audit_grade`,
   `reporting_entity`, `derivation`) are **read from evidence or left `unknown`** —
   never guessed.

## 3. Non-goals

- **Iowa counties.** Budget-only, no actuals anywhere in the file, wide format
  with publisher total columns. Deferred to a second pass (§9).
- **Adopted (budget) figures.** The source carries them for all of FY2007–2025;
  this load takes `actual` only (§6.1).
- **FY2024 and FY2025.** They have `budget` on 100% of rows and `actual` on zero.
- Townships, school districts, special districts, enterprise-fund detail,
  salaries, transactions.
- Backfilling `geoid`. Handled by the existing geoid backfill, which runs after
  entities exist.

## 4. Anti-goals — what would make this a failure even if it ran green

- **A budget figure published as an actual.** Iowa's actuals lag two fiscal years.
  A loader that takes "the latest fiscal year" publishes FY2025 *budgets* as
  spending. This is the single most likely way this load lies to a reader.
- **Iowa cities reading ~30% larger than their peers** because internal transfers
  were counted as money moving (§6.2).
- **Rows cited to a link that 404s.** The download URL is signed and expires in
  six hours (§6.6).
- **A second "Des Moines"** created by a publisher re-spelling (§6.5).
- **A partial load left live.** A killed sweep publishes a wrong `total_budget`
  that looks authoritative — LA FY2026 shipped at $6.83B against a true $14.21B.

## 5. Constraints

| Constraint | Source |
|---|---|
| Never aggregate `treasury.budgets` and the other big tables in production | `CLAUDE.md` |
| Branch from `main`, PR, never push direct | `feedback_prs_not_direct_pushes_to_main` |
| Work inline; no subagents unless asked | `feedback_no_research_subagents` |
| Public data only; $0 API spend | `feedback_api_cost_threshold` |
| Gates run on `pg_cron`, not GitHub Actions | `reference_gates_run_on_pg_cron_not_ci` |
| A new `data_source` family must be registered, or the write is refused | `#317` registry-refusal gate |

---

## 6. Approaches considered

Three ways to roll this out were put to Chris. The **module shape** was not among
them — it follows PA DCED, which is the closest existing analogue (flat,
form-based, `all_funds`, financing excluded), and that is recorded here as my call
rather than a choice Chris made.

| | Approach | Verdict |
|---|---|---|
| **A** | **Pilot wave (~6 cities), then statewide sweep, one year per commit** | **CHOSEN** |
| B | Straight statewide sweep, year-at-a-time, no pilot | Rejected |
| C | One transactional all-years load | Dropped |

**A — chosen.** Load ~6 cities first (Des Moines, Cedar Rapids, Davenport, Iowa
City, plus two sub-2,000 towns to exercise the small-city path), prove the tie and
the rendered source chip against the live API, then sweep FY2007–2023 one year per
commit. Costs an extra PR; buys finding a shape defect at 6 cities rather than 947.
This is the GA/MI/PA pattern.

**B — rejected.** Faster to full coverage, and the source is uniform enough that
the pilot may be ceremony. Rejected because a defect that only shows in small
cities would surface after ~17,000 rows were already live, and a killed sweep
leaves a wrong published total behind it.

**C — dropped as unsafe.** 19 years × 947 cities in a single transaction is the
exact shape of the interrupted-bulk-load incident.

### 6.1 Series: `actual` only, FY2007–FY2023 *(Chris, 2026-11-30)*

Iowa publishes `budget` and `actual` for the same city-year, and TT already models
that axis — `budgets.basis` holds `adopted`/`actual`, and `chooseDisplaySeries`
groups by `(fund_scope, basis)`. Loading both was a live option.

Rejected because TT holds only **165** `adopted` rows fleet-wide. A full Iowa
adopted load would make Iowa ~99% of that population, in the same column that was
found inverted across **106 sources / 91,001 line items** in PR #91/#92. The
asymmetry is not worth doubling the load for.

**Consequence, stated plainly:** Iowa's newest figure will be FY2023 while states
whose publisher files faster look two years more current. That is honest — FY2024
and FY2025 actuals do not exist yet anywhere — but it will look like a gap, and
the pick-up notes should say so.

### 6.2 Transfers and financing inflows are excluded *(Chris, 2026-11-30)*

`Transfers Out Total` (expenditure) and `Total Transfers In` (revenue) are internal
movements between a city's own funds, counted on both sides of the same books.

**Measured, FY2023:** they are equal to the dollar in **908 of 940** cities. Des
Moines files $275,206,974 on both sides against a $917.5M row sum — 30% of the
city's apparent spending is money that never left.

**Debt proceeds go with them.** PA and MI exclude *financing sources and uses*,
which in GASB terms covers debt proceeds as well as transfers. Measured FY2023
statewide, `Proceeds of Debt` + `Proceeds of Capital Asset Sales` are
**$1,043,814,729 of $8,456,197,145 — 12.3% of Money In**, and excluding them moves
revenue ÷ expenditure from **1.082 to 1.023** across 938 cities. Money In and Money
Out balancing to within 2.3% is what you would expect if the two files describe the
same operating activity, so this is evidence, not merely consistency with PA.

`Capital Projects` and `Debt Service` **stay** on the expenditure side: they are
real outflows, not financing uses.

**Excluded leaves:** `Transfers Out Total` (expenditure); `Total Transfers In`,
`Proceeds of Debt`, `Proceeds of Capital Asset Sales` (revenue).

Named in the `data_source` string as **`excl. transfers and financing sources`**,
following the convention PA and MI already use.

### 6.3 `fund_scope` is `all_funds`, and the source decides it

This was tested, not assumed. Across 938 cities, FY2023 actual:

| ratio | median |
|---|---|
| revenue ÷ expenditure, **including** the enterprise function | **1.082** |
| revenue ÷ expenditure, **excluding** it | 1.669 |

The revenue file therefore **includes enterprise revenue**, folded into
`Charges for Service` and its neighbours, with no removable subtotal. A
`total_governmental` scope could be derived on the expenditure side (drop
`Business Type / Enterprise`) but **not** on the revenue side, and shipping a
governmental Money Out against an all-funds Money In would be two incomparable
scopes in one city.

So: **`all_funds` on both sides**, which is exactly PA DCED's municipal finding.
MI's two-scope split is not available here. A `fundScopeRegistry` entry records
this evidence.

### 6.4 The tree is flat, and stays flat

Ten expenditure functions, twelve revenue types, one level. Grouping them under
invented parents ("Public Services" over Public Safety + Public Works) would be
structure the publisher does not publish. Iowa is a flat source and a leaf click
will dim to empty, as with Ohio AOS — a known limitation, not a defect to design
around.

Leaves after the §6.2 exclusions: **9 expenditure functions, 9 revenue types.**

⭐ That symmetry is itself a check. Revenue measures **exactly 9.00** leaves per
budget row across all 17 years. Expenditure measures **8.51** — and the shortfall
is entirely §7.2.2.

### 6.5 Entity identity keys on the publisher's `city_code`

`ensureMunicipality` accepts a publisher's own stable unit id, and that is "the
only thing here that PREVENTS a fork rather than catching one afterwards." Iowa
publishes `city_code` (e.g. `82G770`) on every row of both files.

MN forked **Marine on Saint Croix** and **Birchwood** for want of exactly this, and
in both cases nothing failed — every total tied and each half looked complete.
Iowa passes `source: 'Iowa DOM'` + `sourceEntityKey: city_code` from the first row
loaded. `assertNoNewForks()` still runs at the end of each year.

**This is not precautionary — measured over both files, it prevents nine real
forks.** Nine `city_code`s are published under more than one spelling across the
17 years, and **no city name maps to more than one code**:

| `city_code` | spellings published |
|---|---|
| `27G247` | `DECATUR` / `DECATUR CITY` |
| `64G609` | `LE GRAND` / `LEGRAND` |
| `55G524` | `LU VERNE` / `LUVERNE` |
| `66G629` | `SAINT ANSGAR` / `ST ANSGAR` |
| `49G459` | `SAINT DONATUS` / `ST DONATUS` |
| *(4 more)* | |

A name-keyed load would sever nine cities' histories mid-series, and — as in
Minnesota — every total would still tie and each half would look complete.

`entity_type` is `city` throughout — an existing value, so none of the six
`entity_type` declarations need to move.

### 6.6 Citation: the landing page, never the download URL

`https://idh-be.iowa.gov/api/v1/datasets/925/rows.csv` 303-redirects to a signed
`storage.googleapis.com` URL carrying `X-Goog-Expires=21599` — **six hours**. That
is the shape that shipped 227 rows with a link dead in 30 seconds.

`source_url` is the stable landing page, verified HTTP 200 on 2026-11-30:

- operating → `https://data.iowa.gov/catalog/dataset/925`
- revenue → `https://data.iowa.gov/catalog/dataset/928`

**`source_date` must be set on every row.** The MA family carried `source_url` on
all 16,826 rows and `source_date` on none; one `&&` in the API's
`dataSourceInfoFor` then cost **24,573 budgets / 746 families** their source chip,
with every database-side gate green. A figure can be cited and still be uncited to
the reader. The pilot's acceptance test asks the **live API** what it serves, not
the database what it stores.

### 6.7 ⛔ CORRECTED — write path is `treasury_sync_city_budget`

⚠⚠ **THIS SECTION WAS WRONG AS APPROVED AND IS CORRECTED HERE.** It named
`treasury_sync_budget_tree`. Every statewide loader in the repo — PA, MI, GA and
FL — uses **`treasury_sync_city_budget`**, which was verified against
`pg_proc` during execution. It matters in two directions:

* It takes **`p_source_url` and `p_source_date` as PARAMETERS**, so there is no
  insert-then-stamp step and no window in which a row exists uncited. The
  stamping hazard this section worried about does not arise on this path.
* ⚠⚠ Its target key is `(municipality, fiscal_year, dataset_type, **fund_scope**,
  **basis**)`. Omitting either axis defaults it to `unknown`, matches nothing,
  and INSERTS A DUPLICATE of every row on each re-run. That same key is what
  keeps families A, B and C beside one another rather than over one another.

The original text follows, struck through in effect — read it as history, not
instruction.

#### ~~Write path: `treasury_sync_budget_tree`, insert-then-stamp~~ (superseded)

The majority path (262 files vs 65), matching PA and MI. It RAISEs on refusal and
writes `sync_logs` and `data_sources.sync_status`. It takes **no `source_url`
parameter and never writes one**, so the loader inserts, then stamps `source_url`
and `source_date` in the same run. A row that fails to stamp is a failed load, not
a warning.

### 6.8 Axis values

| axis | value | basis for it |
|---|---|---|
| `dataset_type` | `operating` / `revenue` | two files |
| `basis` | `actual` | §6.1 |
| `fund_scope` | `all_funds` | measured, §6.3 |
| `fiscal_year_start_month` | `7` | **read from `fiscal_year_end_date` in the file** (June 30), not hardcoded |
| `reporting_entity` | `primary_government` | city budget form; confirm against the Form 635 instructions before stamping |
| `derivation` | **`derived`** | `budgets.derivation` is one column per budget row, constrained to `published`/`derived`. Iowa's root is the published rows **less the transfer row** (§6.2), so the row is derived even though every leaf is published verbatim. |
| `accounting_basis` | **`unknown` until evidence** | §8 |
| `audit_grade` | **`unknown` until evidence** | §8 |

---

## 7. What gets built

```
scripts/fetchIowaDom.mjs          pull datasets 925/928, unzip, split by city_code
scripts/data/iaDomEntities.mjs    the 947-city registry, built from the files
scripts/buildIaDomEntities.mjs    builds the above; re-runnable
scripts/lib/iaDom.mjs             parsing, tree spec, transfer exclusion, in-file checks
scripts/loadIaStatewide.mjs       --pilot | --year <fy> --dry-run | --commit
tests/iaDom.test.mjs              tree spec, transfer exclusion, edge cases
```

Fetch is separate from load so the gates can re-run against a cached artifact;
a single-pass loader re-downloads 65 MB per run and cannot be re-gated offline.
No shebang on any module a test imports — a `#!` breaks `npm test` on Windows.

**Note on the ZIP.** Both endpoints serve `application/zip` despite the `.csv`
path, and a request without `-L` has been observed returning both a 303 and the
bytes directly. The fetcher must handle both and must assert it got a ZIP
containing exactly one CSV, rather than trusting the extension.

**Two mechanical prerequisites**, settled here so the builder does not discover
them at write time:

- **Register the family first.** The registry-refusal gate (#317) refuses a write
  whose `data_source` family is unregistered. The two Iowa families must exist in
  `treasury.registered_source_families` before the pilot writes a row.
- **Tree payload shape.** Iowa's tree is flat, so `p_tree` is simply
  `[{n, a}, …]` — one entry per leaf, no `c` array. `toRpcTree` in
  `scripts/loadPaStatewide.mjs` shows the nested form for sources that have
  one. Do not re-derive it from `salaries`, which is a different shape again.

### 7.1 Gates — what must pass before a row is written

1. **ACTUAL PRESENT** — a city-FY with a blank `actual` is **skipped, never
   written as $0**. 18,810 expenditure and 22,561 revenue source rows are blank.
2. **FISCAL YEAR WINDOW, per dataset** — `revenue` FY2007–2023; `operating`
   FY2007–2012 and FY2017–2023 (§8.1). A row outside its dataset's window is
   refused, so neither a later FY2024 refresh can silently publish budgets as
   actuals, nor can the excluded operating years creep back in through a re-run.
   The two windows are **declared separately and asserted separately** — a single
   shared window constant would quietly re-admit FY2013–16.
2b. **TREE COMPLETE** — an `operating` city-year must carry all **9** functions
   and a `revenue` city-year all **9** types, after dedup. A short tree is
   skipped and counted, never written. This runs on every year, not only the
   excluded ones (§8.1): FY2020 has 4 cities that fail it.
3. **TREE TIES** — the sum of written leaves equals the declared root total
   exactly. Not tautological here: the root is computed by a different path
   (published rows less the transfer row) than the leaf insert.
4. **TRANSFER ROW ABSENT** — assert the transfer leaf is not among the written
   children. A regression here inflates every Iowa city by ~30%.
5. **REGISTRY** — the row's `city_code` must be a city `iaDomEntities` knows.
6. **STAMPED** — every written row has a non-null `source_url` **and**
   `source_date`.
7. **A GATE THAT MEASURED NOTHING FAILS.** A year in which zero checks ran is
   refused, not passed.

### 7.2 ⛔ Two defects in the publisher's expenditure file

Both found by measuring the file before writing any loader. **The revenue file
(928) is clean on both counts** — exactly 12 rows per city in every one of the 19
years, and not one duplicate `record_id`.

#### 7.2.1 FY2018 expenditure is exported twice — dedup on `record_id`

FY2018 carries **18,071 rows for 941 cities — 19.2 per city**, against exactly
10.00 in every other year. **8,661 `record_id`s appear twice.**

**Dedup on `record_id` is provably lossless: of those 8,661 duplicated ids,
the number carrying conflicting `budget`/`actual` values is ZERO.** They are
byte-identical copies, e.g. `2018_42G388_Business Type / Enterprise`
(Ackley, budget 858,520 / actual 892,144) emitted twice.

This is the Frisco/Plano shape, where $39.08M of apparent "dedup loss" was a day
exported twice and dedup was right. A loader that sums rows per `(city, function)`
without deduping **doubles FY2018 for roughly 866 of 941 Iowa cities**.

**Requirement:** dedup on `record_id` at parse time, assert zero value conflicts
while doing it (a conflict is a hard failure, not a pick-one), and assert exactly
10 functions / 12 revenue types per city-year afterwards.

#### 7.2.2 FY2013–FY2016 expenditure is materially incomplete — ⏳ UNDER CORROBORATION

Rows per city fall to **7.14–8.45** in FY2013–FY2016 while every city is still
present, so **functions are missing, not cities**:

| FY | cities missing ≥1 of the 9 non-transfer functions | median missing |
|---|---|---|
| 2012 | 0 of 947 | — |
| **2013** | **512 of 947** | 3 |
| **2014** | **940 of 946** | 3 |
| **2015** | **940 of 946** | 2 |
| **2016** | **641 of 942** | 3 |
| 2017 | 0 of 942 | — |

**It is not sparse encoding of zeros.** Those same years still carry 1,761–2,144
explicitly zero-valued rows. Zeros are present *and* rows are absent, so an absent
row is not an implied zero.

The statewide effect, 9 functions, transfers excluded:

| FY | statewide actual | change |
|---|---|---|
| 2012 | $5,804,651,179 | |
| 2013 | $5,066,771,425 | −12.7% |
| 2014 | $4,124,802,091 | −18.6% |
| 2015 | $4,023,638,948 | −2.5% |
| 2016 | $4,483,738,724 | +11.4% |
| 2017 | $6,154,199,797 | **+37.3%** |

Iowa city spending did not fall 31% and recover 37%. Loaded as filed, every Iowa
city would show a four-year spending crater that never happened, **and every tree
would tie**, because the tree sums its own incomplete leaves. Worse, the revenue
file is complete for those years, so Money In would hold steady while Money Out
collapsed — presenting a fabricated ~$1.8B/yr surplus.

⏳ **No conclusion is recorded here yet.** Per the Milledgeville rule, a claim
about a government's published figures needs independent corroboration before TT
asserts it: one leg from the raw files, one from external published sources,
neither shown the other's work. Both are running. **This section is an
OBSERVATION, not a flag**, and TT asserts nothing about these years until the legs
converge — or, if they do not, the disagreement itself gets recorded.

The decision that follows from it (§8.1) is Chris's.

### 7.3 Edge cases, measured — each needs a defined answer

| case | count | proposed handling |
|---|---|---|
| city-FY where every leaf is `0` | 24 operating, 31 revenue | Write? A zero filing and a non-filing are indistinguishable here. **Builder decides and documents**; default is to skip and report, following PA's "never written as $0". |
| duplicate `record_id` | 8,661, all FY2018 expenditure | Dedup; assert zero value conflicts (§7.2.1). |
| city-year missing a function row | FY2013–16, up to 6 of 9 | Those years are excluded from `operating` (§8.1). The gate must still **fire on any other year** — FY2020 has 4 such cities, and a silent 8-of-9 tree elsewhere is the same defect at smaller scale. |
| city-FY with a **negative** leaf | 18 operating, 51 revenue | Keep as published — a negative refund is real — but assert the root still ties and flag any city whose root goes negative. |
| city-FY present on one side only | 3 expenditure-only, 13 revenue-only | Load the side that exists. Do not synthesise the other. |

### 7.4 Rollout

- **PR 1 — pilot.** `--pilot`: Des Moines, Cedar Rapids, Davenport, Iowa City, and
  two sub-2,000 towns, FY2023 only. Acceptance: all seven gates green, and the
  **live API** returns a rendered source chip for each.
- **PR 2…n — the sweep.** `--year <fy> --commit`, FY2023 backwards to FY2007, one
  year per commit, each verifiable and revertible on its own.
- Record created ids per wave (`scripts/data/iaDomCreatedIds.json`), as GA/FL/AK
  do, so a wave can be rolled back exactly.
- After the first run, check `extensions.pg_stat_statements`
  (`shared_blks_read`, `temp_blks_written`), per `CLAUDE.md`.

---

## 8. Open questions

### 8.1 ✅ FY2013–FY2016 expenditure — EXCLUDED (Chris, 2026-11-30)

**Decision: FY2013–FY2016 is excluded from the `operating` dataset.**

The reasoning that supports it: the Milledgeville rule protects a *real published
figure that looks odd*, and my judgement about plausibility has no standing
against one. A row that omits 3 of 9 functions is not that — TT would be asserting
a total the source never stated, which is the Dallas $0 rollup case, where refusal
is right.

**Revenue keeps all 17 years.** The revenue file is complete and clean for
FY2013–16 — exactly 12 rows per city, no duplicates — and the project's own rule
is not to drop good data. My call, stated so it can be corrected: a reader will
see Iowa Money In continuous across FY2007–2023 and Money Out with a four-year
hole. That asymmetry is honest (one file is sound and the other is not) but it is
visible, and the source-level note has to explain it rather than leave a reader to
infer that cities took in money and spent none.

⚠ **This decision was taken before the corroboration legs reported.** That is
Chris's call to make and it is recorded as made. But the legs are still running,
and if either contradicts the §7.2.2 measurement — in particular if the missing
money turns out to **reappear** under another category or in an adjacent year, the
reappearance check the Milledgeville rule makes mandatory — this decision should
be revisited rather than treated as closed. Findings get appended here either way,
including a null result.

⚠ **Excluding is the destructive direction here.** Four years × ~940 cities of
publisher data will be absent from TT with no reader-visible trace unless the
source-level note carries it. Whatever note ships must say which years are missing
from Money Out and why, in plain prose — not only in this document.

#### The rule is a year exclusion AND a per-city completeness gate

Both, because neither alone is right.

A **per-city completeness gate** (skip any city-year not carrying all 9 functions)
is the data-driven form, and it is self-maintaining: it would catch a future
FY2026 with the same defect without anyone editing a year list. It also catches
**4 cities in FY2020** that the year rule misses entirely.

But it cannot replace the year exclusion, because of what it would leave behind:

| FY | complete city-years it would keep | statewide total of those |
|---|---|---|
| 2013 | 435 of 947 | $3,700,983,454 |
| **2014** | **6 of 946** | **$498,861,274** |
| **2015** | **6 of 946** | **$4,805,630** |
| 2016 | 301 of 942 | $1,389,289,162 |

Six cities is not a fiscal year. Publishing FY2015 Iowa as **$4.8M** — against a
true figure near $6B — would be far more misleading than publishing nothing, and
TT does render cross-city and state-level views that would pick it up.

**So: FY2013–16 is excluded by year for `operating`, and the completeness gate
runs on every remaining year.** The gate is not merely belt-and-braces; FY2020's
4 cities are a live instance of the same defect at small scale.

⚠ The cost is **748 complete city-years** in FY2013 and FY2016 that are provably
sound and will not be loaded. If that is worth recovering, FY2013 and FY2016 could
be admitted under the completeness gate alone while FY2014–15 stay excluded —
reader-facing copy would then have to explain a year where some cities have Money
Out and others do not. Not recommended, but it is a real option and the decision
belongs to Chris, not to this document.

### 8.2 ✅ Debt proceeds — RESOLVED, excluded (Chris, 2026-11-30)

Raised because the design cited PA/MI's "excl. financing sources and uses" while
keeping debt proceeds, which that category covers. **Decision: exclude them.**
Folded into §6.2; no longer open.

### 8.3 Axis values left `unknown`, deliberately

**`audit_grade`.** Iowa Code ch. 11 splits by population much as Minnesota's does:
cities of **2,000+** require an annual audit; cities under 2,000 get examinations,
with a required fiscal-year examination at **$1M+** budgeted gross expenditures.
That is the branching shape `auditGradeRegistry` already supports.

**But the branch may not apply to this dataset at all.** Minnesota's case worked
because the OSA *Reporting Form* must be accompanied by the audit, and the OSA
report names its exceptions. Iowa's filing goes to the **Department of Management**
as a budget form; the audit goes to the **Auditor of State**, a different agency.
Nothing yet shows DOM compiles from, or reconciles against, the audit.

**Therefore: no `auditGradeRegistry` entry, and all 32,110 rows stay `unknown`,
until someone reads the Form 635 instructions and establishes it.** An entry is
created when its evidence is, never before. `unknown` means nobody has looked, and
that is the correct outcome rather than a gap to be filled by guessing. If the
evidence lands and is weak, the mixed-source rule takes the weaker branch —
`self_reported_unaudited`.

Note also: the population needed to resolve such a branch is **not in the DOM
file** (unlike MN, which publishes it), so it would come from TT's own census
population — weaker evidence than the publisher's own classification.

**`accounting_basis`.** Iowa city budget filings are near-certainly cash or
modified cash, but "near-certainly" is not evidence. `unknown` until the Form 635
instructions say it.

Neither blocks the load. Both are honest-`unknown` axes that a later PR can grade,
exactly as MN's 21,794 rows were graded a week after they landed.

---

## 8A. SCOPE EXPANSION — the by-fund datasets (Chris, 2026-11-30)

Found after the design was approved, by listing the publisher's full 440-dataset
catalogue instead of the four datasets the landing pages advertise. **Six Iowa
city/county datasets exist that this design did not know about**, and two of them
are materially better than 925/928.

| id | dataset | shape | years | rows |
|---|---|---|---|---|
| **923** | City **Actual** Expenditures **by Fund** | fund → program → line item | **FY2019–2025** | 2,454,340 |
| **924** | City **Actual** Revenues **by Fund** | fund → type → line item | **FY2019–2025** | 3,651,911 |
| **926** | City **Budget** Expenditures by Fund | fund → program → line item | **FY2009–2027** | 3,792,643 |
| **929** | City **Budget** Revenues by Fund | fund → type → line item | **FY2009–2027** | 3,379,357 |
| **936** | County **Actual** Revenues by Type | wide | **FY2010–** | 1,584 |
| **938** | County **Actual** Expenditures by Service Area | wide | **FY2010–** | 1,584 |

⚠⚠ **§9's claim that Iowa counties are budget-only is WRONG and is corrected
here.** It was reached from dataset 939 alone. **936 and 938 carry county
ACTUALS back to FY2010.** Counties remain deferred, but for sequencing, not for
want of data.

Funds (7): General Fund, Special Revenue, Capital Projects, Debt Service,
Permanent, Proprietary, TIF Special Revenue. **A General Fund scope is therefore
available** for FY2019+, which 925/928 cannot give at any year.

### 8A.1 ⛔⛔ 923 IS NOT A LONGER 925 — THE TWO DISAGREE

Measured FY2023, the one year both cover, 939 cities in common:

| comparison | statewide | exact city matches |
|---|---|---|
| 925 all functions vs 923 all programs | $9,589,958,252 vs $10,211,904,430 | **2 / 939** |
| 925 excl. transfers vs 923 excl. Other Financing Uses | $7,924,602,718 vs $8,284,247,657 | **2 / 939** |

A **4.5% statewide gap**, and the per-city agreement is essentially nil. Des Moines
FY2023 shows where it lives:

| program | 925 | 923 | diff |
|---|---|---|---|
| Business Type / Enterprise | 168,906,410 | 107,139,384 | **−61,767,026** |
| Capital Projects | 101,716,526 | 134,571,963 | **+32,855,437** |
| Transfers Out Total / Other Financing Uses | 275,206,974 | 314,194,608 | +38,987,634 |
| Community and Economic Development | 31,979,664 | 35,097,394 | +3,117,730 |
| **total** | **917,524,920** | **942,117,319** | **+24,592,399** |

These are different measurements of the same year, not a relabelling: the two
largest differences point in **opposite directions**, so no single reclassification
explains them. (923's Proprietary Fund totals $110,747,663, close to its own
Business Type figure of $107,139,384 — while 925 reports $168,906,410 for the same
concept.) The mechanism is **not established**, and this design does not guess at
it.

### 8A.2 ⭐⭐ THE RULE THAT FOLLOWS: THREE FAMILIES, NEVER SPLICED

**Splicing 925 (FY2007–18) onto 923 (FY2019+) would put a 3–4% step at FY2019 that
is an artifact of changing datasets**, exactly the severed-series failure where a
LABEL, not the money, broke a city's history. So:

| family | source | basis | fund_scope | years | tree |
|---|---|---|---|---|---|
| **A** | 925 / 928 | `actual` | `all_funds` | FY2007–2012, FY2017–2018 | flat, 9 leaves |
| **B** | 923 / 924 | `actual` | `all_funds` **and** `general_fund` | FY2019–2023 | 3-level |
| **C** | 926 / 929 | `adopted` | `all_funds` | **FY2013–2016 only** | 3-level |

`chooseDisplaySeries` groups by `(fund_scope, basis)`, so A and B are **already**
kept apart on the `fund_scope` axis for the General Fund cut — but **not** for
`all_funds`, where they would merge. **Family B's all_funds series must therefore
be registered as a distinct `data_source` family and the display logic checked
against a real Iowa city before this ships.** If it cannot be kept separate, load
B's `general_fund` cut only and leave `all_funds` to A.

⚠ **Do not present A and B as one line on a chart.** Whatever the UI does, the
source string must make the change of instrument visible at FY2019.

### 8A.3 ✅ FY2013–2016 RECOVERED — as adopted, from 926

The ask was to recover the missing years. **The actuals are not recoverable**:
923 begins FY2019, the catalogue holds no city AFR dataset, and Iowa's legacy
Local Budget &amp; AFR system exposes no bulk export (its public page carries one
county/levy search form, no viewstate, and returned no reports to a direct POST).

**But 926 covers them, and it is complete.** Measured: **exactly 42 (fund ×
program) cells for all 946 cities in every year FY2012–2017**, FY2013/14/15/16
included — zero missing cells, against 925's 8,657. Its totals are smooth and
continuous with the actual series on either side:

| FY | 926 budget | 925 actual |
|---|---|---|
| 2012 | 6,658,171,972 | 6,851,329,885 |
| **2013** | **6,851,139,777** | *(broken)* |
| **2014** | **6,675,111,510** | *(broken)* |
| **2015** | **6,842,356,142** | *(broken)* |
| **2016** | **7,166,027,341** | *(broken)* |
| 2017 | 7,305,938,623 | 7,374,911,325 |

So the gap years ship as **family C — `basis='adopted'`, explicitly labelled**, and
929 loads alongside 926 so the adopted series is coherent on both sides rather than
pairing adopted spending against actual revenue. 928's actual revenue keeps its own
unbroken FY2007–2023 run.

⚠ **This reverses nothing about §8.1.** FY2013–16 *actuals* stay excluded. What
changes is that the years are no longer blank.

### 8A.4 Still to verify before building family B

- **923/924 report populated `actual` for FY2024 and FY2025**, where 925/928 are
  100% blank. One of the two is wrong about what those years contain. **Family B
  stops at FY2023 until this is resolved** — publishing a budget as an actual is
  this design's first anti-goal.
- 923's per-program row counts are uneven (Public Works 56,340; Debt Service
  5,634), so line-item depth varies by program. The tree builder must not assume a
  fixed depth.
- 926 runs to FY2027 and FY2027 totals $7.59B against FY2026's $11.98B — partial
  filing. Irrelevant to family C's FY2013–16 window, but a trap for any later
  extension.
- Row volume: families B and C read ~13.3M source rows across four files, against
  395k for family A. Fetch, parse and load must stream; none of these files can be
  held in memory.

## 9. The deferred second pass — counties

99 counties, FY2005–FY2027, 2,277 rows, dataset 939. Not in this load.

When it is picked up:

- ⛔ **The file carries publisher totals in the same row as the data** —
  `sub_total_expenditures`, `total_expenditures`, `total_requirements` sit beside
  the nine service areas. Loading one as a service area doubles the county. A
  publisher total row loaded as data doubled three Frisco years by $2.52B and no
  gate saw it.
- ⛔ **"Budget-only" applies to dataset 939 ALONE.** See §8A: datasets **936 and
  938 carry county ACTUALS back to FY2010**, which this section predates. The
  choice below is therefore narrower than it reads.
- Dataset 939 is **budget-only**. Either load it as `basis='adopted'` and say so, or find
  county actuals first. The Local Government Valuation & Finance System
  (`https://dom-localgov.iowa.gov/home`) is the place to look; bulk availability
  is **unverified**.
- It runs to FY2027 — forward-looking budgets, which the fiscal-period gate will
  flag unless the window is set deliberately.

---

## 10. What is left to the builder

- The exact tree spec in `lib/iaDom.mjs` (leaf order, display labels). Use the
  publisher's own function and revenue-type strings verbatim; do not re-title them.
- The all-zero city-FY decision in §7.2, documented in the module.
- Whether the pilot's two small towns are picked by population or by exercising a
  specific edge case — builder's call, but say which in the PR.
- Chunk size and retry policy in the fetcher.
- Whether `reporting_entity` is `primary_government` or stays `unknown`, pending
  the Form 635 instructions (§6.8).

---

## 11. Data this needs from the API

Nothing. Every figure in this load comes from the two Iowa DOM datasets; no mock
stands in for anything.
