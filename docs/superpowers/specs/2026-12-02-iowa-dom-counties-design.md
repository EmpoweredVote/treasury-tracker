# Iowa DOM county finance — design

**Date:** 2026-12-02
**Status:** awaiting approval
**Scope:** Iowa Department of Management datasets **936, 937, 938, 939** — all 99 Iowa counties, FY2005–FY2027.

---

## 1. Intent, and why now

Treasury Tracker finished Iowa's **cities** on 2026-12-02: family A (#423, 18,884 rows) and
families B and C (#428, 138,409 rows across three fund scopes). Every Iowa city from FY2007 to
FY2025 is loaded, cited and scoped.

Iowa's **counties are entirely absent.** `treasury.municipalities` holds 947 Iowa cities and one
state node — zero counties. A reader who looks up a county government in Iowa today gets nothing,
while the neighbouring city is complete back to 2007.

The same publisher already serves county finance on the same portal, free, no key, in the same
archive format the city loaders fetch from. The gap is ours, not the publisher's.

**Why this is a good next unit of work:** it is bounded (99 entities, four files, ~8,000 published
rows), it fills a whole government layer rather than deepening one already covered, and the
publisher's own arithmetic gives us a tie-check on every row — so correctness is measurable rather
than asserted.

---

## 2. Goals

1. **All four datasets**, actual and adopted, over their full published windows.
2. **A drillable tree**, not a flat list. The publisher embeds a real hierarchy in its column
   order and the arithmetic confirms it (§5).
3. **Property-tax detail visible to readers** — gross levy, and the two deductions that reduce it,
   as their own nodes. Decided by the product owner on 2026-12-02: *"show the deduction."*
4. **Entity identity that cannot fork**, keyed on a column proven stable across all four files.
5. **Gates that measure rather than assume**, in the house style established by the city load:
   rows / DISTINCT ids / strings / entities, with `rows == DISTINCT ids` as the paging guard.

## 3. Non-goals

- Iowa **school districts** (datasets 994/995, ~950k rows), **townships** (1005) and **TIF**
  (1002). Real targets, separate projects. 994/995 are ~7× this load and should not be attempted
  before the decompression follow-up from #428 is resolved.
- Any new API route or `src/mocks/` module. The data rides the existing
  `treasury_sync_city_budget` path. ⚠ This is **not** a UI non-goal: §8.9 puts one scoped renderer
  change in this project.
- A `figureFlags` banner for the twelve non-tying rows (§8.10) — deliberately deferred.
- Backfilling county data from any source other than Iowa DOM.

## 4. Anti-goals — what would make this a failure even if it "worked"

These are the specific ways this load could ship, tie, look complete, and still be wrong. Each one
has already happened somewhere in this project.

1. **Duplicate counties.** Keying on an unstable identifier creates a second entity, every later
   year lands on it, and the county's history is severed. Both halves carry honest data and every
   total ties. Minnesota did this twice; Iowa's city load prevented it by keying on `city_code`.
   **Proven live hazard here — see §6.**
2. **A doubled county.** Three of the published columns are *totals*, not categories. Loading one
   as a leaf doubles that county's figure for that year, and the figure still looks plausible.
   (A publisher TOTAL row loaded as a payment doubled three Frisco years, $2.52B, and no gate saw
   it.)
3. **Inflated budgeted years.** The two budgeted files carry fund-balance lines that are not
   revenue or expenditure. Loading them makes adopted years incomparable to actual years for no
   real reason.
4. **A mislabelled scope.** Claiming `all_funds` for a form that has no enterprise category
   overstates coverage. See §8.
5. **A published year that is not a real year.** The city load found 926/929 FY2027 published with
   Proprietary at $0.00 across rows that were all present. 939 reaches FY2027. The same scrutiny
   applies; a year is loaded because it was *measured* sound, never because it was published.

---

## 5. What the data actually is (measured 2026-12-02, not assumed)

All four files were downloaded and parsed before this document was written.

### 5.1 Shape — wide, not long

Unlike the city datasets, these are **pivoted**: one row per (county, fiscal year), one *column*
per category.

| id | title | basis | rows | FY window | key column |
|----|-------|-------|------|-----------|------------|
| 936 | County Actual Revenues by Type | actual | 1,584 | 2010–2025 (16) | `county_number` ⚠ |
| 937 | County Budgeted Revenues by Type | adopted | 1,683 | 2010–2026 (17) | `county_number` |
| 938 | County Actual Expenditures by Service Area | actual | 1,584 | 2010–2025 (16) | `county_number` ⚠ |
| 939 | County Budgeted Expenditures by Service Area | adopted | 2,277 | 2005–**2027** (23) | `state_county_code` |

Every year-slot holds exactly 99 counties in all four files. `1,584 = 99 × 16` exactly — no gaps.

### 5.2 A publisher metadata defect, resolved by measurement

Dataset **936 is titled "County Actual Revenues" but its `tableBaseName` is
`county_actual_expenditures_type_fy`.** This was flagged as a blocker and then settled by looking:
the archive's filename is `county_actual_revenues_by_type_by_fiscal_year_936_rows.csv` and the
columns are unmistakably revenue (`licenses_permits`, `intergovernmental`, `charges_for_service`).

**The content is revenue; the table name in the catalogue is wrong.** No action needed beyond not
trusting `tableBaseName` as a source of truth.

### 5.3 The hierarchy, and the arithmetic that proves it

Revenue (936), four levels deep:

```
Total revenues & other sources                    total_revenues_other_sources
├─ Subtotal revenues                              subtotal_revenues
│  ├─ Net current property taxes                  net_current_property_taxes
│  │  ├─ Taxes levied on property                 taxes_levied_on_property
│  │  ├─ Less: uncollected delinquent             less_uncollected_delinquent   (contra)
│  │  └─ Less: credits to taxpayers               less_credits_to_taxpayers     (contra)
│  ├─ Delinquent property tax
│  ├─ Penalties, interest & costs
│  ├─ Other county taxes (TIF)
│  ├─ Intergovernmental
│  ├─ Licenses & permits
│  ├─ Charges for service
│  ├─ Use of money & property
│  └─ Miscellaneous
├─ General long-term debt
├─ Operating transfers in
└─ Proceeds of capital asset
```

Expenditure (938), three levels: ten service areas under `subtotal_expenditures`, with
`operating_transfers_out` and `refunded_debt_payments_to_escrow` beside it under the grand total.

**A prototype of the §7 column maps was run against all four real files.** Results:

| id | tie checks | failures | clean | unmapped numeric columns |
|----|-----------|----------|-------|--------------------------|
| 936 | 4,752 | 8 | 99.832% | **none** |
| 937 | 5,049 | 0 | **100%** | **none** |
| 938 | 3,168 | 4 | 99.874% | **none** |
| 939 | 4,257 | 0 | **100%** | **none** |

"Unmapped numeric columns: none" is the important one — the maps account for **every** published
figure in all four files. Nothing is silently dropped, and nothing is counted twice.

#### ⚠⚠ A SKIPPED CHECK IS NOT A PASSED CHECK

939's figure above is **4,257 checks against 2,277 × 2 = 4,554 — short by exactly 297**, which is
99 counties × 3 year-slots. The prototype skipped any row with a blank cell instead of checking it,
and the shortfall was invisible in a "100% clean" line. Found by a reviewer doing arithmetic on the
table, not by the gate.

The cause, measured: **`refunded_debt_escrow` is blank for all 99 counties in FY2005, FY2006 and
FY2007** — the column did not exist yet. Re-run with blank read as `0`, **all 2,277 rows of 939 tie,
0 failures.** A single map is correct for all 23 years; no per-year variant is needed.

**Two rules follow, and both are binding on the implementation:**

1. **A blank money cell is `0`**, never a reason to skip a row. `money('')` already returns 0.
2. **The tie gate must count every parent of every row.** A check it declines to perform is a
   failure of the gate, not a pass — the "harness nobody runs" shape this project keeps
   rediscovering. The gate reports its own check count, and that count must equal
   `rows × parents` exactly.

### 5.4 The twelve rows that do not tie

These are publisher arithmetic errors, not parse failures. All are in the **actual** files; both
budgeted files are arithmetically perfect.

| dataset | county / FY | level | Δ |
|---------|-------------|-------|---|
| 936 | GUTHRIE FY2017 | net current property taxes | +207,270 |
| 936 | MONTGOMERY FY2012 | net current property taxes | −365,951 |
| 936 | MARSHALL FY2015 | subtotal revenues | −1,831 |
| 936 | MONTGOMERY FY2012 | subtotal revenues | −34,739 |
| 936 | WAYNE FY2011 | subtotal revenues | +4,533 |
| 936 | MONTGOMERY FY2012 | grand total | +400,690 |
| 936 | WINNEBAGO FY2012 | grand total | −255,979 |
| 936 | WAYNE FY2011 | grand total | −11,896 |
| 938 | LUCAS FY2014 | subtotal expenditures | +9,988 |
| 938 | LUCAS FY2014 | grand total | +13,070 |
| 938 | WINNEBAGO FY2012 | grand total | −150,000 |
| 938 | WAYNE FY2011 | grand total | −162,381 |

**These are loaded and flagged, not dropped** (the Milledgeville rule: load it and flag it). They
are the publisher's own numbers; silently repairing them would invent data, and dropping them
would hide a real filing. The tie gate records them; see §9.

#### ⚠⚠ Which number is stored — decided here, because the county tree makes it a real choice

In the **city** load every parent's amount is `children.reduce(…)`, a sum by construction; only the
root is independently derived, which is what lets the tie fail. In the **county** files every parent
in §5.3 is itself a **published column**, so on those twelve rows the publisher's stated parent and
the sum of its children are two different numbers, at up to three levels per row.

**Decision: store the publisher's figure at every level, and derive nothing.** "Do not repair"
means exactly this. `p_total` is the publisher's root column. The consequence is accepted
deliberately: on those twelve county-years the stored tree has a parent that does not equal its
children, and that is **true to the source** — Treasury Tracker must not print a number Iowa DOM
never published.

⚠ This breaks an assumption held elsewhere in the app: `src/data/icicleLevels.ts` notes that
children summing to their parent is true of "all municipal data". Twelve county-years will be the
first exceptions. The tie gate's report is the record of which twelve, and why.

---

## 6. ⚠⚠ The identity hazard, proven live

**`county_number` is not stable.** In dataset **938**, counties 1–9 are published under **both**
`01` and `1` — **108 distinct values for 99 counties**, with 9 FIPS codes each mapping to two
different `county_number` forms.

Keying the load on `county_number` would create **nine duplicate counties**, split each one's
history at an arbitrary year, and every total would still tie. This is anti-goal #1, live in the
source data, found by counting before writing any loader code.

**`county_fips_code` is stable and universal:**

- present in **all four** files, under that exact name
- **99 distinct values, none mapping to more than one county**
- already the full 5-digit GEOID (`19001`, `19003`), which is exactly what
  `treasury.municipalities.geoid` stores

It also sidesteps a second drift: 939 calls its code column `state_county_code`, not
`county_number`.

**Decision: `county_fips_code` is the identity key.** `county_number` and `county_name` are
recorded as aliases and never used for lookup.

County **names** drift too — all 99 appear as both `ADAIR` and `Adair` across the actual files
(198 raw spellings). 939 is uppercase-only. Names are display data; both spellings are kept as
aliases so a historical lookup resolves.

---

## 7. Approaches

### A — A declarative column map (**chosen**)

One descriptor per dataset naming the root, each parent and its children, which columns are
*contra* (published positive, subtracted from the parent), and which are excluded as
non-revenue/non-expenditure. The loader is generic: read a wide row, walk the map, emit the tree.

**Trade-offs.** The four files use four different names for the same concepts —
`less_uncollected_delinquent` vs `uncollected_delinquent_taxes`, `subtotal_revenues` vs
`subtotal_revenue`, `proceeds_of_capital_asset` vs `fixed_asset_sales`,
`penalties_interest_costs` vs `penalties_and_interest`. The map turns that drift into **data in
one reviewable place** instead of four code paths. Parent-equals-sum-of-children becomes a single
gate that runs everywhere for free.

It also extends existing precedent rather than inventing: `scripts/lib/iaDomByFund.mjs` already
holds exactly this kind of descriptor table for the city datasets, and already absorbs the same
class of drift (`city_id_code` / `city_code` / `code`).

**Cost:** one indirection between the file and the tree. A reader must consult the map to see what
a dataset produces.

### B — Four bespoke builders (rejected)

A small hand-written function per dataset. Easier to read one at a time, but the tie-check and the
"never load a total as a leaf" rule get written four times — and that second rule is the one that
doubles every county if it is missed once. Rejected: it multiplies the chance of anti-goal #2 by
four.

### C — Infer the hierarchy from the arithmetic (rejected)

Detect subtotal columns by testing which ones equal the sum of their neighbours. Rejected on
measurement: **twelve rows do not tie** (§5.4). Inference would mis-shape exactly the county-years
that most need care, and would change shape silently when the publisher posts a new vintage.

**Chosen: A**, by the product owner on 2026-12-02.

---

## 8. Decisions taken in this design

Each is a call made here, not something the product owner was asked to ratify, except where noted.

**8.1 Fund scope: `total_governmental` — ✅ CONFIRMED BY MEASUREMENT 2026-12-02.** The county form
has no enterprise, proprietary or business-type category anywhere in its ten service areas, and
declaring `all_funds` would claim coverage the form does not have.

That was the argument from the form's shape. The verification is against **Black Hawk County's own
FY2024 ACFR**, and it is conclusive. Black Hawk is a good test because it *does* report
business-type activities (Rural Sewer and Rural Water) **and** a large internal service fund, so
all three candidate scopes give visibly different numbers:

| `charges for service` | figure | DOM? |
|---|---|---|
| governmental funds only | **$3,853,714** | ✅ **this one** |
| + internal service fund | $12,440,027 | no |
| + business-type activities | $12,560,976 | no |

Line for line against the ACFR's Statement of Revenues, Expenditures and Changes in Fund Balances
— Governmental Funds (TOTAL column):

| line | DOM 936 | ACFR | |
|---|---|---|---|
| net property tax + delinquent | 33,893,022 + 709 | 33,893,731 | exact |
| other county tax | 5,838,251 | 5,838,251 | exact |
| penalties, interest, costs | 347,479 | 347,479 | exact |
| licenses and permits | 808,355 | 808,355 | exact |
| charges for service | 3,853,714 | 3,853,714 | exact |
| use of money and property | 4,368,771 | 4,368,771 | exact |
| **subtotal revenues** | **67,169,791** | **67,169,772** | **$19 on $67.2M** |

⚠ One line does *not* match and it is not a scope problem: DOM reports `operating_transfers_in` of
$18,874,685 where the ACFR shows $10,607,233. DOM reports transfers gross, without the
eliminations the ACFR applies. That is a financing-line convention, and it accounts for the whole
of the apparent $8.27M gap in the grand totals.

(Polk County was the intended subject; its site returns HTTP 403 to automated fetches and its
public page lists nothing newer than FY2022. Black Hawk is a better test anyway, because it has
both of the fund types that would distinguish the scopes.)

**8.2 Basis.** 936 and 938 are `actual`; 937 and 939 are `adopted`. Both axes are stamped, and
both keys are added to `EXPECTED_BASIS_ROWS` **before** the first stamp — the city load found
family A had sat unstamped for a whole PR because its key was absent and defaulted to zero.

**8.3 Contra lines are stored as negatives.** `less_uncollected_delinquent` and
`less_credits_to_taxpayers` are published as positive magnitudes to be subtracted. They are
negated on load so that children sum to their parent arithmetically. Readers see them as
reductions, which is what they are. ⚠ The sign convention is **not uniform in the source**: 1,342
rows publish them positive, 3 publish them already negative. The loader must normalise by
magnitude and direction, not by assuming a sign.

**8.4 Fund-balance lines are excluded, explicitly and by name.** 937's `beginning_fund_balances`
and `total_resources`; 939's `increase_decrease_in_reserves`, `total_ending_fund_balance` and
`total_requirements`. They are balancing items, not revenue or expenditure. They appear in the map
as an `excluded` list — present, named, and deliberately not loaded — so a later reader can see
the choice was made rather than overlooked.

**8.5 FY windows are per dataset — ✅ BOTH CANDIDATE YEARS EARNED, MEASURED 2026-12-02.**
`FY_WINDOW_COUNTY` is the single authority on which years may load. 939's FY2027 and 937's FY2026
were held back because 926/929 FY2027 was published, complete-looking and wrong. Both are now
admitted, on these measurements:

**937 FY2026 — clean on every test.** Zero uniformly-zero categories, 0 of 99 counties identical
to the prior year, +2.76% statewide against a +7.50% FY2024→FY2025 background.

**939 FY2027 — carries two uniformly-zero categories and is still sound.** This is the
interesting one.

- `refunded_debt_escrow` is zero in **21 of 23 years** (non-zero only FY2008 and FY2017). A rare
  event, not a hole.
- `mental_health_mr_dd` is zero because Iowa moved the county mental-health levy to the state. It
  did not drop — it **declined for thirteen years**: $381.6M (FY2012) → $213.3M (FY2014) →
  $136.5M (FY2018) → $24.3M (FY2023) → $21.4M (FY2025) → $0 (FY2026, FY2027).

⭐⭐ **That gradient is the whole test.** The city defect was Proprietary going from >$1.0B to
$0.00 in **one step** while every row stayed present. A category that walks to zero over thirteen
years is a policy change; one that falls off a cliff is a defect. A gate that only asked "is any
category uniformly zero?" would have refused a sound year.

**⚠ The three windows now genuinely differ and must not be merged:** the actual datasets (936,
938) end at FY2025, 937 runs to FY2026, and 939 runs FY2005–FY2027. One shared alternation would
either drop sound data to `unknown` or adopt a year that is not in evidence.

**8.6a How the 99 counties are actually created.** ⚠ The write path the city load inherits
**cannot** deliver what §8.6 specifies: `scripts/lib/ensureMunicipality.mjs` passes only
name/state/entityType/population/source/sourceEntityKey to `treasury_ensure_municipality` — **no
geoid** — so counties minted through it land with `geoid` NULL and `population` 0. The repo's own
county-seeding precedent is a *separate* direct upsert: `scripts/seedHiCounties.mjs`, which carries
`geoid`, `geoid_basis`, `population` and `population_year` from a named census vintage.

**This load follows the Hawaii pattern**: a seed step that upserts the 99 counties with their
geoids and populations, then the loader, which looks entities up and never creates them. Population
vintage comes from the census ladder (`reference_census_vintage_ladder` — the newest vintage that
can name a county government), recorded with `population_year`.

**8.6 Entities.** A committed, deterministic generator —
`scripts/buildIaDomCountyEntities.mjs` → `scripts/data/iaDomCountyEntities.mjs` — modelled directly
on the city pair. 99 counties, keyed on `county_fips_code`, `entity_type: 'county'`,
`name` in the established house form (`Adair County`), `geoid` taken straight from
`county_fips_code`, `geoid_basis: 'census-pep-050-exact'`, both spellings as aliases. Sorted by
FIPS so a rebuild with unchanged input produces an unchanged file.

**8.7 Citation.** `https://data.iowa.gov/catalog/dataset/<id>`, the stable catalogue landing page,
matching the city loaders. The presigned archive URL expires and must never be cited.

**8.9 Negative children are listed but not drawn — and this PR implements that.** *(Product owner,
2026-12-02.)* `src/data/icicleLevels.ts` sizes a segment as `(c.amount / levelTotal) * 100` and has
**no negative handling whatsoever** — the federal tree avoids the problem by excluding net-negative
categories upstream, not in the renderer. Left alone, the three children of
`Net current property taxes` draw at roughly +120% / −10% / −10%.

The federal **pattern** is adopted: a negative child is **listed with its amount, not drawn as a
slice**, and the omission is explained in reader-facing copy (`MethodologyPanel.tsx` is the model —
"Negative money isn't hidden"). Widths normalise over the positive children only.

⚠⚠ **CORRECTED 2026-12-02 after review: the case named above is the wrong one.** The two
property-tax deductions **never reach `buildIcicleLevels`**. `toDbNode` emits a node whose children
are all *leaves* as `i` (line items) rather than `c`, and `Net current property taxes` has exactly
three leaf children — so those three render in `LineItemsTable` with their real signed figures and
no icicle code runs. Goal 3 is met, by a different component than this section assumed.

⭐ **The real case, measured over all 7,128 in-window county-years: 78 carry a negative sibling
CATEGORY**, which does reach the renderer.

| column | rows |
|---|---|
| `Delinquent property tax` (936) | 73 |
| `Delinquent property tax` (937) | 2 |
| `General long-term debt` (936) | 1 |
| `Miscellaneous` (936) | 1 |
| `Non-program current` (938) | 1 |

Worked example: **Polk County FY2024**, where `Delinquent property tax` is **−$132,987** beside
eight positive siblings under `Subtotal revenues`.

⚠ The trigger for switching the top-level denominator is a **negative**, not a non-positive. A
zero contributes nothing to the positive sum either way, so switching on one would move the widths
of every tree that has a `$0` category and a stored total its children do not sum to. Caught in
review: `30 + 30 + 0` against a stored total of 100 rendered 50/50 instead of 30/30.

⚠ `buildIcicleLevels` is shared by every tree in the app. The change must be proven inert for trees
with no negative children before it is proven correct for the ones that have them.

⚠ Copy rules: the text describes the deduction, never calls the county or the publisher wrong.

**8.10 "Flagged" means the gate report, not a banner — in this PR.** *(Product owner, 2026-12-02.)*
The twelve non-tying county-years of §5.4 are recorded in the tie gate's report, in this spec, and
in `KNOWN_TIE_FAILURES` in code. **No `figureFlags` entry and no reader-facing banner here**: that
path requires each finding be independently corroborated from raw sources, which is a separate
exercise. A banner is a candidate follow-up, not part of this load. ⚠ A builder must **not** add
`figureFlags` entries in this PR.

**8.11 The 947 existing Iowa cities are linked to their new counties, in this PR.** *(Product
owner, 2026-12-02.)* Iowa's cities currently carry `county_id` NULL. Once the 99 counties exist,
each city is linked, following the existing `linkOhioCitiesToCounties.js` / `linkMiCountyIds.mjs`
pattern. The city registry already carries each city's `county` name, so the mapping is in hand.
⚠⚠ **CORRECTED 2026-12-02: no geofence refresh is needed, and this note originally said there
was.** `essentials.geofence_child_county` is a SPATIAL child→county matview computed over
`essentials.geofence_boundaries`, and it goes stale when BOUNDARIES are loaded. This work inserts
no boundary rows — it sets `county_id` on existing `treasury.municipalities` rows, which that
matview does not read. Its detector (`check:child-county`) and its refresh function both live in
**ev-accounts**, not this repo, so running them here was never possible either.

⭐ The thing that actually needed care was the name matching, and it is recorded in §8.11a.

**8.11a ⚠⚠⚠ O'BRIEN COUNTY IS PUBLISHED FIVE DIFFERENT WAYS.** Four are in the county datasets
and the fifth is only in the city registry, with a space after the apostrophe:

| spelling | where |
|---|---|
| `O'BRIEN` | 939, 937 |
| `OBRIEN` | 936, 938 |
| `Obrien` | 936 FY2018–FY2021 |
| **`O' BRIEN`** | **the city registry** |

Matching on trim + uppercase resolves four and misses the city spelling — which strands all
**eight** cities in that county (Archer, Calumet, Hartley, Paullina, Primghar, Sanborn, Sheldon,
Sutherland) and leaves O'Brien County itself showing no cities at all. A county page that looks
like it governs nowhere, with every total still correct.

So the match key strips **everything that is not a letter**. That is only safe because no two of
the 99 collide once stripped — asserted by a test rather than assumed, with `Black Hawk`,
`Buena Vista`, `Cerro Gordo`, `Des Moines`, `Palo Alto` and `Van Buren` as the cases that could
have.

**8.8 An unregistered county refuses the whole run.** Learned in #428: a bare `Map.get` miss
pushed a city to `skipped` and the run still reported success. Any county code not in the registry
is a hard error before any write.

---

## 9. Gates

1. **Tie gate** — parent equals sum of children, every parent, every row. Reports the twelve known
   rows of §5.4 by name; blocks on any *new* one. This is the primary correctness check and it
   comes free from the map.
2. **Totals-are-not-leaves gate** — a column named in any `parents` key may never be emitted as a
   leaf. Guards anti-goal #2 structurally rather than by review.
3. **Coverage gate** — every FY in window holds exactly 99 counties. The city load's loader had no
   completion marker and lost four partial years silently; this catches the county equivalent.
4. **Identity gate** — the number of distinct entities written equals 99, and no two FIPS codes
   resolve to the same entity. Guards anti-goal #1.
5. **Partition gates** — `classifyFundScope.mjs` and `stampBudgetAxes.mjs` entries for all four
   `data_source` strings, with `EXPECTED_ROWS` / `EXPECTED_BASIS_ROWS` **measured after the last
   write, never predicted**.
6. **Frozen-figure invariant** verified unmoved after stamping (62,587 rows / digest `60098de6`).

---

## 10. Constraints (project-wide, copied verbatim in force)

- **Never** run `count(*)`, `sum()`, `count(distinct …)` or any unfiltered aggregate on
  `treasury.budgets`, `treasury.budget_categories`, `treasury.transactions`. Use
  `pg_class.reltuples` for estimates.
- **Never** page an RPC that scans a whole table with `.range()` — page by key.
- Branch and open a PR; never push to `main`.
- A script that a test imports carries **no shebang** (Vite's shebang strip breaks on CRLF).
- A test must **never** read gitignored `cache/`. Run the CI simulation before pushing.
- `treasury.budgets` has **both** `basis` and `accounting_basis`. `stampBudgetAxes.mjs` writes
  `basis`.
- ⚠⚠ **The production database has a daily Disk IO budget**, and it is the binding constraint on
  scheduling, not row count. The families B/C design made this explicit and it still holds: family
  A cost ~17.5 GB for 18,884 rows, the estimate is **not trustworthy and must not drive the
  schedule**. Run one measured pilot (a single dataset-year), read
  `extensions.pg_stat_statements` (`shared_blks_read`, `temp_blks_written`) after it, and split
  across days from the measurement. §12 projects 25,000–35,000 rows — more than family A.

---

## 11. Left to the builder

- Whether the tree's node **labels** are the publisher's column names title-cased, or a hand-written
  display set. Recommendation: hand-written, because `mental_health_id_dd` and
  `co_environment_education` are not reader-facing English.
- Whether 936/938 and 937/939 land as **two** `data_source` strings or **four**. Four is
  recommended — it lets a reader see actual and adopted separately, and matches the city precedent.
- The ACFR check in §8.1, and the FY2027/FY2026 measurements in §8.5.
- Batch sizing and ordering of the production writes.

---

## 12. Size

A **project**, comparable to Iowa families B and C but smaller: four datasets, 99 entities,
~8,000 published rows expanding to roughly 25,000–35,000 Treasury Tracker rows once unpivoted.
New: an entity registry, a wide-row reader, the column maps, four gates. Reused: the fetch pattern,
`treasury_sync_city_budget`, the partition gates, registration, the frozen invariant.
