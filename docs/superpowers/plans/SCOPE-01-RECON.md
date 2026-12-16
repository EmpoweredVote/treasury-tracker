# SCOPE-01 — Reconciliation Evidence

The document of record for fund-scope classification. Every registry entry in
`scripts/data/fundScopeRegistry.mjs` must trace to a section here.

---

## Task 1 — Source family enumeration

**Measured 2026-08-17** against `treasury.budgets` via `mcp__supabase-local__execute_sql`.

```sql
select count(*) total_rows, count(distinct data_source) distinct_sources,
       count(distinct municipality_id) entities,
       count(*) filter (where data_source is null) null_sources,
       count(*) filter (where btrim(coalesce(data_source,'')) = '') empty_sources
from treasury.budgets;
```

| Metric | Value |
|---|---|
| Rows | **79,927** |
| Entities | **2,454** |
| Distinct `data_source` strings | **3,824** |
| Null `data_source` | 0 |
| Empty/whitespace `data_source` | 0 |
| Fiscal year range | 1976 – 2026 |

Row and entity totals match the plan. **The distinct-string count does not**: the plan's
Task 1 table implies 3,821 across its six families and, more importantly, its *grouping* is
wrong in three places. Those corrections are the substance of this task.

### 1.1 How the plan's table differs from the measured data

| Plan's family | Plan | Measured | Verdict |
|---|---|---|---|
| CA State Controller | 30,942 / 5 strings | 30,942 / 5 strings | Row count right, **but it is not one family** — see §1.3 |
| MN OSA | 21,794 / 1 | 21,794 / 1 | ✅ exact |
| Ohio AOS | 6,616 / 1 | 6,616 / 1 | ✅ exact |
| Transparent Utah | 539 / 1 | 539 / 1 | ✅ exact |
| ACFR (per-document) | 1,750 / 1,738 | 1,784 / 1,772 | Close; the shortfall is Texas + King County, §1.5 |
| Other | 18,275 / 2,075 | — | **Dissolved.** 16,816 of it is MA DLS in four sub-families, §1.4 |

**The headline correction: MA is the third-largest bloc in the database — 16,816 rows across
1,388 strings and ~351 towns — and the plan filed all of it under "Other."** It also contains
the one sub-family whose scope has no legal value in this milestone's CHECK constraint.

### 1.2 The candidate partition

Patterns are **ordered**; each row is claimed by the first pattern that matches. Regexes are
POSIX (`~`, case-sensitive unless noted) as measured; the `.mjs` registry will carry the
JS-`RegExp` equivalents.

| # | Proposed entry id | Match pattern | Rows | Strings | Entities |
|---|---|---|---|---|---|
| 1 | `ca-sco-city-rev` | `^CA State Controller - Revenues$` | 10,446 | 1 | 479 |
| 2 | `ca-sco-city-exp` | `^CA State Controller - Expenditures$` | 10,438 | 1 | 479 |
| 3 | `ca-sco-county-rev` | `^CA State Controller - County Revenues$` | 1,188 | 1 | 54 |
| 4 | `ca-sco-county-exp` | `^CA State Controller - County Expenditures$` | 1,188 | 1 | 54 |
| 5 | `ca-publicpay` | `^CA State Controller — Government Compensation` | 7,682 | 1 | 482 |
| 6 | `mn-osa` | `^Minnesota Office of the State Auditor` | 21,794 | 1 | 945 |
| 7 | `oh-aos` | `^Ohio Auditor of State` | 6,616 | 1 | 341 |
| 8 | `va-apa` | `^Virginia APA Comparative Report$` | 608 | 1 | 161 |
| 9 | `ut-transparent` | `^Transparent Utah$` | 539 | 1 | 15 |
| 10 | `ma-gf-exp` | ` — MA General Fund Expenditures$` | 6,843 | 351 | 351 |
| 11 | `ma-gf-rev` | ` — MA General Fund Revenues$` | 6,663 | 351 | 351 |
| 12 | `ma-dls-gf-rev-by-source` | ` — MA DLS General Fund Revenue by Source$` | 1,750 | 350 | 350 |
| 13 | `ma-dls-sched-a-srf` | ` — MA DLS Schedule A — Special Revenue Funds$` | 1,560 | 336 | 336 |
| 14 | `wa-sao` | `WA State Auditor` | 286 | 286 | 8 |
| 15 | `state-acfr-gf` | ` State ACFR — General Fund` | 1,448 | 1,448 | 48 |
| 16 | `state-cafr-gf` | ` State CAFR — General Fund` | 34 | 34 | — |
| 17 | `local-acfr-gf` | `(ACFR\|CAFR) — General Fund` (after 15–16) | 260 | 260 | — |
| 18 | *(no entry)* | ACFR-ish, string does **not** say "— General Fund" | 42 | 30 | — |
| 19 | *(no entry)* | Residual one-offs | 542 | 369 | 51 |

**Partition proof.** 60,499 (rows 1–9) + 16,816 (10–13) + 286 (14) + 1,784 (15–18) + 542 (19)
= **79,927.** Zero rows unclaimed, zero rows double-claimed. Verified by an ordered `CASE`
over the full table producing no `UNBUCKETED` bucket.

These are the counts Task 5's dry-run must reproduce. **A pattern claiming more than the number
here is over-matching — fix the pattern, do not accept the count.**

### 1.3 ⚠ "CA State Controller" is two unrelated sources sharing a prefix

The plan's Task 2 example registry uses `match: /^CA State Controller/i → all_funds`, evidenced
by the Modesto FY2024 reconciliation. **That pattern is unsafe as written.** It claims all
30,942 rows, and 7,682 of them are a different source entirely:

| `data_source` | `dataset_type` | Rows |
|---|---|---|
| `CA State Controller - Revenues` | `revenue` | 10,446 |
| `CA State Controller - Expenditures` | `operating` | 10,438 |
| `CA State Controller - County Revenues` | `revenue` | 1,188 |
| `CA State Controller - County Expenditures` | `operating` | 1,188 |
| `CA State Controller — Government Compensation in California (publicpay.ca.gov)` | **`salaries`** | **7,682** |

The Modesto reconciliation was against the SCO **Cities Annual Report** (revenues and
expenditures). It says nothing about **publicpay.ca.gov**, which is a compensation dataset
published by the same office under a different program. Letting the prefix carry the
reconciliation across would put 7,682 rows and 482 entities into `all_funds` on evidence that
was never gathered for them — precisely the failure mode this milestone exists to prevent.

**Two incidental discriminators, neither of which should be relied on:** the four financial
strings use an ASCII hyphen (` - `) and publicpay uses an em dash (` — `); and publicpay is the
only one with `dataset_type = 'salaries'`. The registry uses **fully anchored per-string
patterns** (entries 1–5) instead, so the distinction does not rest on punctuation.

### 1.4 MA DLS is four sub-families, and one of them has no legal scope value

| Sub-family | Rows | Strings | What the source is |
|---|---|---|---|
| `X — MA General Fund Expenditures` | 6,843 | 351 | GF expenditures, FY2002–2025 |
| `X — MA General Fund Revenues` | 6,663 | 351 | GF revenues, FY2002–2025 |
| `X — MA DLS General Fund Revenue by Source` | 1,750 | 350 | GF revenue detail, 5 FYs |
| `X — MA DLS Schedule A — Special Revenue Funds` | **1,560** | 336 | **Special Revenue Funds** |

The first three self-describe as General Fund. Self-description is a hint, not evidence — Task 4
still owes one reconciliation, and it can cover all three at once only if the reconciliation
actually tests all three.

**The fourth was a genuine gap in the milestone's value set.** Special Revenue Funds are a
governmental fund *type* that is by definition **not** the General Fund, **not** the total of
governmental funds, and **not** all funds. None of `general_fund` / `total_governmental` /
`all_funds` described these 1,560 rows across 336 towns. `unknown` would have been structurally
honest but semantically false: we know exactly what this source covers — there was simply no
value for it.

> **DECISION — Chris, 2026-08-17: add a fifth value, `special_revenue`.**
> The CHECK constraint becomes
> `('general_fund','total_governmental','all_funds','special_revenue','unknown')`.
> Rationale: we know what these rows cover, so recording it is the honest answer, and widening
> the constraint now is free where doing it after 79,927 rows are stamped costs a migration plus
> a reclassification pass. Leaving it `unknown` would also have made the family permanently
> unresolvable — no future reconciliation could move it, because there would be no value to move
> it to.
>
> **`special_revenue` is held out of cross-entity comparison exactly as `unknown` is** (Task 10
> Step 4 covers both). It is a fund slice, not a city total, so it must never sit on a per-capita
> axis beside one. This makes the exclusion rule *two* values, not one — Task 10 must not be
> written as `!== 'unknown'`.

### 1.5 ACFR per-document rows

1,784 rows / 1,772 strings / 68 entities. Overwhelmingly the completed state-ACFR arc, in a very
regular grammar: `{Entity} State ACFR — General Fund[ Revenue] (FY#### actual, GAAP basis)`.

| Shape | Rows | Strings |
|---|---|---|
| `… State ACFR — General Fund…` | 1,448 | 1,448 |
| `… ACFR — General Fund…` (cities/counties: Tucson, Sherwood, Bend…) | 260 | 260 |
| `… State CAFR — General Fund…` (pre-GASB-34, FY2000–2002) | 34 | 34 |
| ACFR-ish but the string names no scope | 42 | 30 |

The `pre-GASB-34 combined statement basis` suffix on the CAFR rows is the FY2002 boundary
already recorded in project memory; it is a **separate entry** (16) from the GAAP ones so the two
bases can be evidenced separately.

**The 42 rows that name no scope** are the ones a "the string self-describes" shortcut would
silently miss, so they are listed rather than summarised:

* **Texas — 20 rows.** `Texas State ACFR — General Revenue Fund (FY2015–FY2024 …)` and the
  matching `… General Revenue Fund Revenue …`. Texas calls its principal operating fund the
  **General Revenue Fund**, so the pattern ` ACFR — General Fund` misses all 20. They fall to
  `unknown`, which is safe, but Texas needs its own evidenced entry in Task 4 rather than being
  quietly absorbed into the state pattern.
* **King County — 16 rows.** `King County ACFR General Fund Operating/Revenue (GAAP actuals)`,
  plus two `(via Internet Archive)` variants. No em dash, so entries 15–17 miss them.
* **TX cities — 5 rows.** `Allen ACFR FY2025`, `Celina ACFR FY2025`, `Prosper ACFR FY2023/24/25`.
* **LA City — 1 row.** `LA City Revenue (ACFR)`.

### 1.6 Residual — 542 rows / 369 strings / 51 entities

| Shape | Rows | Strings | Note |
|---|---|---|---|
| True residual (no pattern) | 208 | 177 | Heterogeneous one-offs; correctly `unknown` |
| Per-city adopted budget doc (`X Operating/Revenue Budget[ FY####]`) | 165 | 129 | Sacramento, Dallas, SF, Plano, Fremont, Leonardtown… |
| Salaries / transactions datasets | 59 | 26 | See §1.7 |
| Open-data portal (`bloomington-open-data`, `cambridge-open-data`, Socrata) | 45 | 3 | |
| Indiana Gateway per-unit (`X Budget & Disbursements`) | 35 | 5 | |
| `Gresham All Funds Requirements FY####` | 17 | 17 | Self-describes as all funds |
| Register / checkbook (`X Check Register FY####`, payroll, demand) | 13 | 13 | See §1.7 |

No pattern is proposed for any of these. They are `unknown` until someone reconciles them, and
at 0.7% of the table that is a proportionate place to stop.

### 1.7 A prior question: is `fund_scope` meaningful for non-fund datasets?

`fund_scope` is defined as "which funds this row's total covers." Two `dataset_type`s hold
figures that are not fund totals at all:

| `dataset_type` | Rows | Entities |
|---|---|---|
| `operating` | 35,984 | 2,454 |
| `revenue` | 35,955 | 2,443 |
| **`salaries`** | **7,886** | 500 |
| `federal_agency` | 51 | 1 |
| `transactions` | 28 | 4 |
| `all_funds_requirements` | 17 | 3 |
| **`salary`** (sic — a second spelling, 1 string) | **6** | 1 |

**7,892 rows are compensation data** — 7,682 of them the publicpay source in §1.3.

> **CHRIS, 2026-08-17:** *"Are we able to document public pay? Many of our Treasury Tracker
> cities showcase public pay as a portion of Outgoing spend."*

That reframes the question, because a payroll figure shown **as a share of a spending total** is a
cross-scope comparison whether or not we label it one. Two findings:

**1. The denominator is already the right scope for almost every city.** Of the 482 entities with
publicpay rows, **479 draw their `operating` rows from `CA State Controller - Expenditures`** —
the same all-funds source the Modesto reconciliation covers. So "payroll as a share of Outgoing"
is all-funds payroll over an all-funds total: consistent, and the reading is sound.

The exceptions are the cities that also carry a General-Fund-only budget document — **Fresno**
(`Fresno General Fund Operating Budget FY2020/21`), **Bakersfield**, **Fremont**, **Sacramento**,
**San Francisco**, **LA City**. For those city-years the share is all-funds payroll over a
GF-only total, which **overstates payroll's share of spending**. Several are already on the
CA-CITIES-01 seam list, so this is the same defect surfacing through a second surface rather than
a new one. Recorded here as input to SCOPE-02.

**2. Yes, it can be documented — structurally, not by a dollar tie.** `scripts/loadCASalaries.js`
pulls `gcc.sco.ca.gov/RawExport/{YEAR}_City.zip` and aggregates **every** row for the employer
across all departments and positions. An exact tie against an ACFR is not realistically
available: CA ACFRs rarely publish total wages for all funds by object, and the nearest audited
figure — the pension note's *covered payroll* — is definitionally narrower, so it would tie
approximately at best.

**The reconciliation that does work is a structural one.** If the Modesto publicpay export
contains enterprise departments (Water, Sewer, Utilities), that is direct positive evidence the
dataset spans enterprise funds and therefore **cannot** be `general_fund`. Combined with GCC's
published all-employees reporting requirement, that establishes `all_funds`. It is real evidence
about the population rather than an inference from the source's title — and per project memory
enterprise/ISF is ~50% of Modesto, so the departments will be there or their absence is itself
the finding.

**Recommendation for Task 4:** attempt that structural reconciliation and record the department
list as the evidence. If enterprise departments are absent, publicpay stays `unknown` and the
absence is written up. Either way the ~7,900 compensation rows in Task 5's tally are a deliberate
outcome, not a coverage miss.

Also noted for whoever owns data hygiene: **`salary` (6 rows) is a typo of `salaries`** and
`all_funds_requirements` is a `dataset_type` encoding a fund scope. Neither is SCOPE-01's to fix.

### 1.8 Where Task 4 evidence is still owed

Every family above is `unknown` until reconciled. Nine entries can be written once their
evidence exists; two need a decision first.

| Entries | Blocked on |
|---|---|
| **2 `ca-sco-city-exp`** | **DONE** — Modesto FY2024, carried forward from CA-CITIES-01. See §2.1 |
| 1 `ca-sco-city-rev` | Its own reconciliation. **The Modesto tie is expenditure-side only** — §2.1 |
| 3–4 CA SCO county | Their own reconciliation against a COUNTY. Modesto is a city; the SCO Counties Annual Report is a different report — §2.1 |
| 5 publicpay | The **structural** reconciliation in §1.7 — enterprise departments in the Modesto export |
| 6–9, 14–17 | One reconciliation each, per Task 4's five-step method |
| 10–12 MA GF | One reconciliation that actually tests all three shapes |
| 13 MA Schedule A SRF | Unblocked — `special_revenue`, per the decision in §1.4. Still owes its reconciliation |
| 18–19 | Nothing. They stay `unknown` by design. |

Texas (§1.5) needs its own entry keyed on `General Revenue Fund`; it must not be absorbed into
entry 15.

---

## Task 2 — the matcher, and the first entry

`scripts/lib/fundScope.mjs` + `scripts/data/fundScopeRegistry.mjs`, 19 tests in
`tests/fundScope.test.mjs`.

### 2.1 `ca-sco-city-exp` → `all_funds`

**The one entry the registry ships with.** Carried forward from CA-CITIES-01 Task 6, which
measured it while trying to do something else and found this instead.

* **Source string:** `CA State Controller - Expenditures` (exact, anchored)
* **Rows claimed:** 10,438 across 479 entities, FY2003–FY2024
* **Independent document:** City of Modesto FY2024 ACFR
* **Reconciliation:**

| Component | FY2024 |
|---|---|
| ACFR General Fund | $191,311,703 |
| ACFR Total Governmental | $291,641,122 |
| SCO enterprise + internal service funds | $296,400,946 |
| Governmental + enterprise + ISF | **$588,042,068** |
| **SCO's reported total** | **$588,042,068** |

Ties **to the dollar**, so the SCO expenditure figure is citywide all funds. Corroborated
structurally: SCO's Modesto FY2024 tree carries `Water Enterprise Fund`, `Sewer Enterprise Fund`,
`Solid Waste Enterprise Fund`, `Airport Enterprise Fund`, `Other Enterprise Fund` and
`Internal Service Fund` at root level — every one outside the General Fund. Full working:
`CA-CITIES-01-RECON.md`.

### 2.2 Why its three sibling SCO strings got no entry

The plan says one reconciliation per source and no batching. The Modesto tie is **an expenditure
reconciliation against a city**, so it evidences exactly one of the four financial SCO strings.
Extending it to the other three would be classification by momentum — the same mistake as §1.3,
one level finer.

| String | Rows | Why not yet |
|---|---|---|
| `CA State Controller - Revenues` | 10,446 | Revenue side of a different statement. Overwhelmingly likely to be all funds too, and that is **precisely why it needs its own tie** — a confident guess is still a guess. Modesto FY2024 revenues vs the ACFR is the obvious probe. |
| `CA State Controller - County Revenues` | 1,188 | SCO **Counties** Annual Report — a different report with its own fund structure. Needs a county probe. |
| `CA State Controller - County Expenditures` | 1,188 | As above. |

So 22,260 of the 30,942 "CA State Controller" rows stay `unknown` after Task 2. That is the
evidence rule doing its job, not a gap.

---

## Task 3 — the column, and the pre-classification baseline

Migration `supabase/migrations/20260817000000_scope_01_add_fund_scope_to_budgets.sql`,
applied 2026-08-17 via `mcp__supabase-local__apply_migration`.

### 3.1 Verification

| Check | Expected | Observed |
|---|---|---|
| Bucket tally after the ALTER | one row, `unknown`, 79,927 | ✅ `unknown` 79,927 |
| Unique index unchanged | `(municipality_id, fiscal_year, dataset_type, period_label) NULLS NOT DISTINCT`, **without** `fund_scope` | ✅ byte-identical to the pre-migration definition |
| EV-Accounts API still serves | rows returned | ✅ `/api/treasury/cities` 200 (6.0 MB); `/api/treasury/budgets/:id` 200 |
| `fund_scope` visible to the API | **no** — explicit column lists | ✅ absent from the `/budgets/:id` payload |

That last line is the Task 9 premise confirmed by measurement rather than assumed: the column is
inert to EV-Accounts until that repo edits its SELECTs, so there is no deployment ordering to
coordinate.

### 3.2 The CHECK constraint was mutation-tested, not just declared

A `DO` block attempted both directions against a real row and rolled everything back by raising:

* `fund_scope = 'enterprise'` → **rejected** with `check_violation`;
* `fund_scope = 'special_revenue'` → **accepted**, confirming the fifth value is live;
* post-test tally re-read as `unknown` 79,927, so nothing persisted.

A constraint whose rejecting branch has never fired is a constraint nobody has tested.

### 3.3 Baseline digest — the no-figure-moved proof (Task 8 Step 1)

Captured **before** the ALTER and re-read **after** it. Task 8 Step 2 compares against these
after classification.

```sql
select encode(sha256(convert_to(string_agg(
    municipality_id::text||'|'||fiscal_year||'|'||dataset_type||'|'||
    coalesce(period_label,'~')||'|'||coalesce(total_budget::text,'~'),
    E'\n' order by municipality_id, fiscal_year, dataset_type, coalesce(period_label,'~')
),'UTF8')),'hex') from treasury.budgets;
```

| Quantity | Value |
|---|---|
| **budgets digest** | `dd0e38c3929962b327d422248bdae674d7d4f7fa0897dc5349bf2aaab2cce9eb` |
| budgets rows | 79,927 |
| `sum(total_budget)` | 428,747,469,605,648.9717892247930625 |
| `budget_categories` rows | 2,996,331 |
| `sum(categories.amount)` | 1,075,508,399,196,974.2350521496230479146743508120132 |
| `sum(categories.actual_amount)` | 127,677,364,661.84000676594967362632455676794 |
| `budget_line_items` rows | 2,316,190 |
| `sum(line_items.approved_amount)` | 6,514,021,616,896.127803851694196372522501469174039 |
| `sum(line_items.actual_amount)` | 390,470,591,587,787.130002875594196372522501469174039 |

**The digest is identical before and after the migration**, so adding the column moved nothing.

Incidental confirmation that the Task 2 evidence matches the stored data: Modesto FY2024
`operating` holds `total_budget = 588042068` with `data_source = 'CA State Controller -
Expenditures'` — the same $588,042,068 the ACFR reconciliation lands on.

---

## Task 4 — per-source reconciliation

One reconciliation per source, against an independent document, committed one at a time.
Sources that come out `unknown` are recorded here too — a mismatch is a finding, not a failure.

### 4.1 `ca-sco-city-rev` → `all_funds`

* **Source string:** `CA State Controller - Revenues` (exact, anchored)
* **Rows claimed:** 10,446 across 479 entities, FY2003–FY2024
* **Probe:** City of Modesto FY2024
* **Independent document:** `docs/Modesto/modesto-fy2024.pdf` p.81, governmental-funds Statement
  of Revenues, Expenditures and Changes in Fund Balances. Read with `pdftotext -table`
  (`-layout` misaligns this document — see the header of `scripts/extractModesto.py`).

| Component | FY2024 |
|---|---|
| ACFR General Fund revenue | $225,256,710 |
| ACFR **Total Governmental** revenue | $322,089,879 |
| SCO enterprise + ISF revenue | $321,804,947 |
| Governmental + enterprise + ISF | **$643,894,826** |
| **SCO's reported total** | **$643,894,826** |

**Ties to the dollar.** The SCO enterprise + ISF figure is the sum of the six root-level fund
categories stored against the SCO revenue row: Internal Service $117,449,007 + Water $92,984,900
+ Sewer $74,992,280 + Solid Waste $17,525,194 + Other $16,688,643 + Airport $2,164,923.

**Two independent confirmations that the right column was read**, since a tie can be produced by
reading the wrong column and getting lucky:

1. The statement's five governmental columns sum internally to the same $322,089,879
   (225,256,710 + 26,243,630 + 10,520,886 + 32,689,325 + 27,379,328).
2. ACFR General Fund revenue alone is $225,256,710 — 35% of the SCO figure — so the SCO revenue
   row is definitively **not** General Fund.

**Verdict: `all_funds`.** Same shape and the same direction as the expenditure tie in §2.1,
established separately rather than inherited from it.

### 4.2 `ca-sco-county-exp` → `all_funds`

* **Source string:** `CA State Controller - County Expenditures` (exact, anchored)
* **Rows claimed:** 1,188 across 54 CA counties, FY2003–FY2024
* **Probe:** County of Stanislaus FY2024 — chosen because it is Modesto's own county, so a
  structural difference between the SCO Cities and Counties reports shows up against a document
  from the same region and the same fiscal calendar.
* **Independent document:** `docs/StanislausCounty/stanislaus-county-fy2024.pdf` p.23, fetched
  from `stancounty.com/auditor/pdf/cafr2024.pdf`. ⚠ This PDF is an OCR'd scan (Acrobat Paper
  Capture); the statement tables read cleanly under `pdftotext -table`, and every column total
  was re-derived from its own components rather than trusted, precisely because it is OCR.

| Component | FY2024 |
|---|---|
| ACFR General Fund expenditures | $391,233,183 |
| ACFR **Total Governmental** expenditures | $1,194,047,359 |
| SCO enterprise + ISF | $207,325,063 |
| Governmental + enterprise + ISF | **$1,401,372,422** |
| **SCO's reported total** | **$1,401,372,428** |

**A $6 difference on $1.4 billion — 0.0000%.** Treated as a tie. $6 is far below any plausible
scope effect and is consistent with a single OCR digit or a rounding artifact in one component.

**The county report has the same structure as the cities report.** SCO's Stanislaus row carries
`Internal Service Fund`, `Hospital Enterprise Fund Fund`, `Solid Waste Enterprise Fund` and
`Other Enterprise Fund` as root-level categories — $207,325,063 of funds that cannot appear in a
General Fund figure. This was checked before the document was fetched, and it is what made
Stanislaus worth fetching.

**Candidate scopes ranked**, so the tie is shown to be unambiguous rather than merely close:

| Candidate | Value | Off by |
|---|---|---|
| **all_funds** | $1,401,372,422 | **0.0000%** |
| total_governmental | $1,194,047,359 | 14.79% |
| general_fund | $391,233,183 | 72.08% |

Verified internally: the ACFR's six governmental columns sum to $1,194,047,359
(391,233,183 + 0 + 182,156,933 + 317,132,663 + 1,648,627 + 301,875,953), and the SCO row's ten
root categories sum to $1,401,372,428 exactly.

**Verdict: `all_funds`.**

Incidental data-hygiene note, not SCOPE-01's to fix: the SCO county loader produces
`Hospital Enterprise Fund Fund` with a duplicated suffix.

### 4.3 `ca-sco-county-rev` → `all_funds` — the one classification without a dollar tie

**Flagged as the weakest entry in the registry.** Everything else here ties to the dollar or to
within $6. This one does not, so the argument is set out in full and a test asserts it remains
the only such entry.

* **Source string:** `CA State Controller - County Revenues` (exact, anchored)
* **Rows claimed:** 1,188 across 54 CA counties, FY2003–FY2024
* **Probe and document:** the same County of Stanislaus FY2024 ACFR p.23 as §4.2

| Component | FY2024 |
|---|---|
| ACFR General Fund revenue | $470,677,648 |
| ACFR **Total Governmental** revenue | $1,201,293,821 |
| SCO enterprise + ISF revenue | $218,811,429 |
| Governmental + enterprise + ISF | $1,420,105,250 |
| **SCO's reported total** | **$1,427,912,802** |
| **Residue** | **$7,807,552 — 0.547%** |

#### Why this is still `all_funds` and not `unknown`

**1. It is decisive between the candidates, not merely close to one.**

| Candidate | Value | Off by |
|---|---|---|
| **all_funds** | $1,420,105,250 | **0.547%** |
| total_governmental | $1,201,293,821 | 15.87% |
| general_fund | $470,677,648 | 67.04% |

The nearest rival is 29× further away. There is no reading of this data on which the SCO county
revenue row is a General Fund figure.

**2. The residue is a taxonomy difference, decomposed to the line — not an absent fund.**

| Line | SCO | ACFR | Delta |
|---|---|---|---|
| Intergovernmental | $729,460,059 | $720,600,178 | +8,859,881 |
| Special Benefit Assessments | $4,364,511 | — | +4,364,511 |
| Taxes | $246,278,242 | $244,944,676 | +1,333,566 |
| Fines, forfeitures, penalties | $7,753,437 | $7,420,968 | +332,469 |
| Revenue from use of money/property | $45,146,817 | $45,041,461 | +105,356 |
| Licenses, permits, franchises | $10,208,324 | $10,226,246 | −17,922 |
| Miscellaneous | $16,954,710 | $20,121,243 | −3,166,533 |
| Charges for services | $148,935,273 | $152,939,049 | −4,003,776 |
| **Net** | | | **+7,807,552** |

**The signs are mixed — five SCO-higher, three SCO-lower.** A missing fund subtracts in one
direction only and lands in one place; this is money being sorted into different buckets by two
reporting schedules. The single largest item, Special Benefit Assessments at $4.36M (56% of the
residue), has **no counterpart line in the ACFR at all** — the ACFR folds it elsewhere, so the
SCO schedule simply has a category the ACFR does not.

**3. Structural evidence, independent of the arithmetic entirely.** The stored SCO county revenue
row carries `Internal Service Fund` $153,803,323, `Hospital Enterprise Fund` $40,685,163,
`Solid Waste Enterprise Fund` $18,055,105 and `Other Enterprise Fund` $6,267,838 as **root-level
categories**. $218.8M of enterprise and internal service revenue is *inside the row we are
classifying*. A General Fund figure cannot contain enterprise funds. This alone rules out
`general_fund` and `total_governmental` without reference to any total.

**4. Leaving it `unknown` would manufacture the defect this milestone exists to remove.** Its
expenditure twin (§4.2) is `all_funds` on a $6 tie. Classifying one side of the same report and
not the other would drop county revenue out of every comparison surface while county spending
stayed in — an asymmetry with no basis in the data.

#### What would overturn this

A second county probe whose residue is **concentrated in a single fund-shaped line** rather than
spread across taxonomies, or whose sign pattern is one-directional. That would suggest a fund is
genuinely absent from the SCO county revenue figure and this entry should be withdrawn to
`unknown`. **A second probe is the natural first task if SCOPE-02 wants to harden this.**

**Verdict: `all_funds`, on structural evidence plus an explained 0.547% residue.** Recorded as the
registry's weakest link rather than presented as equivalent to the dollar ties.

### 4.4 🛑 MA — the "Schedule A — Special Revenue Funds" label is WRONG, and it invalidates §1.4

**This section retracts the premise on which the fifth CHECK value was approved.** No MA registry
entry is written yet; what follows is a finding.

#### The finding

`X — MA DLS Schedule A — Special Revenue Funds` (1,560 rows, 336 towns) does **not** contain
Special Revenue Funds. It contains **General Fund expenditures**. Four independent confirmations:

**1. There is no Special Revenue Funds source file.** `docs/MA/` holds exactly two report
families, both covering FY2002–FY2025 continuously:

```
GenFundExpenditures2002.xlsx … GenFundExpenditures2025.xlsx   (24 files)
GenFundRevenues2002.xlsx     … GenFundRevenues2025.xlsx       (24 files)
```

Every one of the 16,816 MA rows came from one of those two **General Fund** reports. The document
the label names was never loaded.

**2. The figures are byte-identical to the General Fund expenditure file.**
`GenFundExpenditures2023.xlsx`, whose columns are `DOR Code | Municipality | Fiscal Year | General
Government | Public Safety | Education | Public Works | Human Services | Culture and Recreation |
Fixed Costs | Intergov Assessments | Other Expenditures | Debt Service | Total Expenditures`:

| Town | `Total Expenditures` in the GF file | Stored under the "Special Revenue Funds" label |
|---|---|---|
| Arlington | $191,585,207 | $191,585,207 |
| Amherst | $82,129,575 | $82,129,575 |
| Newton | $482,585,813 | $482,585,813 |
| Somerville | $294,455,806 | $294,455,806 |

The revenue side matches `GenFundRevenues2023.xlsx` `Total Revenues` just as exactly (Arlington
$203,016,856, Amherst $104,580,158, Newton $500,766,364, Somerville $327,899,203).

**3. The stored category tree is the General Fund expenditure taxonomy.** Arlington's FY2023
"Special Revenue Funds" row carries Education, Fixed Costs, Debt Service, Public Safety, Public
Works, General Government, Culture and Recreation, Intergov Assessments, Human Services — the
same nine categories as its own FY2019 and FY2020 rows labelled `MA General Fund Expenditures`.
No revolving funds, no grants, no CPA.

**4. The series is continuous across the label change, and the label split is arbitrary.**
Arlington operating: FY2020 $166.8M (GF label) → FY2021 $170.6M → FY2023 $191.6M → FY2025 $214.3M
(SRF label). Smooth. A genuine switch to special-revenue-only reporting would collapse the series.
And the two labels are applied to *the same fiscal years* across different towns:

| FY | Towns labelled `MA General Fund Expenditures` | Towns labelled `Schedule A — Special Revenue Funds` |
|---|---|---|
| 2021 | 45 | 306 |
| 2022 | 28 | 323 |
| 2023 | 30 | 321 |
| 2024 | 26 | 325 |
| 2025 | 51 | 300 |

No data model assigns special-revenue-fund reporting to a fluctuating 26–51 towns a year. It is a
loader labelling artifact — the source string was named after the DLS *form* (Schedule A is the
form containing the General Fund section **and** other sections) with a section name appended that
does not describe what was extracted.

#### Consequence: `special_revenue` has no user

§1.4 reported these 1,560 rows as Special Revenue Funds and that finding is **withdrawn**. It was
derived from the source label — precisely the "self-description is a hint, not evidence" trap this
plan warns about, applied by this document to itself. The fifth CHECK value was approved on that
basis and currently classifies nothing.

The column and constraint are harmless as they stand (the value is simply unused), so nothing has
been reverted unilaterally. **Chris's call.**

#### The scope probe itself — Amherst FY2023, and it is not clean

Independent document: `docs/Amherst/amherst-fy2023.pdf` (Town of Amherst audited FY2023 financial
statements, governmental-funds statement p.19), fetched from amherstmarec.org.

| Comparison | Value | DLS off by |
|---|---|---|
| **DLS `GenFundExpenditures` total** | **$82,129,575** | |
| vs ACFR **General Fund** expenditures | $84,315,185 | **−2.59%** |
| vs ACFR Total Governmental expenditures | $103,111,657 | −20.35% |
| **DLS `GenFundRevenues` total** | **$104,580,158** | |
| vs ACFR General Fund revenues | $91,848,420 | +13.86% |
| vs ACFR Total Governmental revenues | $110,746,169 | −5.57% |
| DLS total **excluding** its Transfers column ($87,237,531) vs ACFR GF revenues | $91,848,420 | −5.02% |
| …vs ACFR Total Governmental revenues | $110,746,169 | −21.23% |

**Expenditures point clearly at `general_fund`** — 2.59% away, with Total Governmental 20.35%
away. The residual is consistent with MA's statutory/UMAS basis differing from GAAP, which is
expected and well documented.

**Revenues do not resolve.** The DLS revenue report carries a `Transfers` column, and that column
is **not a General Fund figure**:

| | Value | DLS Transfers off by |
|---|---|---|
| DLS `Transfers` | $17,342,627 | |
| ACFR **General Fund** transfers in | $3,373,920 | **+414.02%** |
| ACFR **all governmental funds** transfers in | $17,053,625 | **+1.69%** |

So DLS's published revenue total is a **hybrid** — General-Fund-shaped revenue lines plus an
all-governmental-funds transfers figure. As published it sits 5.57% from Total Governmental and
13.86% from General Fund; stripped of transfers it sits 5.02% from General Fund and 21.23% from
Total Governmental.

#### Verdict: MA stays `unknown` pending a second probe

Expenditures are probably `general_fund`, and revenues are probably `general_fund` plus a
contaminating transfers column. But "probably" on **one town** is not what this milestone accepts,
and Amherst is a poor sole witness — it belongs to a regional school district, which distorts
intergovernmental and transfer flows relative to a town that runs its own schools.

**What the second probe needs:** a town that operates its own school department, so the
intergovernmental and transfer lines are ordinary. Newton or Somerville would serve; both were
already confirmed against the DLS files above, and both municipal sites returned HTTP 403 to
scripted fetches (the same WAF that blocked Arlington), so their ACFRs need another route.

16,816 rows — 21% of the database — turn on this. It is the largest single block of `unknown` and
the most valuable remaining reconciliation.

#### Resolution — `special_revenue` dropped

**DECISION — Chris, 2026-08-17: drop the value.** Migration
`supabase/migrations/20260817000100_scope_01_drop_special_revenue_value.sql`.

* Verified zero rows held it (`unknown` 79,927) **before** narrowing the constraint, so the
  migration could not fail on existing data.
* Re-verified afterwards that `special_revenue` is now rejected with `check_violation`, by the
  same rolled-back `DO` block used in §3.2.
* `SCOPE` in `scripts/lib/fundScope.mjs` is back to four values, and a test asserts
  `SCOPE.SPECIAL_REVENUE` is `undefined` — a re-add has to be deliberate and has to arrive with a
  source that genuinely needs it.
* `NON_COMPARABLE_SCOPES` is now `['unknown']` but stays a **list** behind `isComparableScope()`
  rather than collapsing to an inline `!== 'unknown'`. The set has changed once already this
  milestone, and SCOPE-02's category-level `fund_type` brings genuine fund slices.

The MA rows themselves are unaffected: they were `unknown` throughout and remain so pending the
second probe.

### 4.5 `state-acfr-gf` → `general_fund`

* **Match pattern:** ` State ACFR — General Fund` (leading space; the state name precedes it)
* **Rows claimed:** **1,448**, exactly the count Task 1 recorded, across **46 state nodes**. Every
  claimed row carries `GAAP basis`; every one is `entity_type = 'state'`.
* **Probed TWICE.** This is the largest remaining family and the strings are machine-generated by
  46 separate loader scripts, so one witness was not enough.

#### Utah FY2024 — the cohort's flagged-complication state

`docs/Utah/utah-state-fy2024-acfr.pdf` p.43, *State of Utah — Statement of Revenues, Expenditures
and Changes in Fund Balances — Governmental Funds — (expressed in thousands)*. Columns:
**General Fund** | Income Tax | Transportation | Transportation Investment | Trust Lands | Nonmajor
Governmental | Total Governmental.

| | Printed General Fund (000s) | Stored | Total Governmental (000s) | GF as % of total gov |
|---|---|---|---|---|
| Total Revenues | 11,209,884 | $11,209,884,000 | 23,669,654 | 47.4% |
| Total Expenditures | 12,493,247 | $12,493,247,000 | 22,596,317 | 55.3% |

**Both sides tie exactly.** Utah was chosen on purpose: `scripts/processUTAcfr.js` records it as
the one state in its tranche where the ACFR figure *undershoots* NASBO, because Utah's income-tax
revenue is constitutionally earmarked (Art. XIII, broadened by 2020's Amendment G) into a separate
major fund — the `Income Tax` column at 8,095,776 — which the printed General Fund column
excludes. If the loaders were quietly building composites rather than reading the printed column,
Utah is where it would show. It does not.

#### Connecticut FY2024 — an ordinary state

`docs/Connecticut/ct-state-fy2024-acfr.pdf` p.36, *State of Connecticut — STATEMENT OF REVENUES,
EXPENDITURES, AND CHANGES IN FUND BALANCES — GOVERNMENTAL FUNDS*. Columns: **General** | Debt
Service | Transportation | Restricted Grants & Accounts | Grant & Loan Programs | Other Programs |
Total Governmental.

| | Printed General column (000s) | Stored | Total Governmental (000s) | GF as % of total gov |
|---|---|---|---|---|
| Total Revenues | 25,084,660 | $25,084,660,000 | 38,395,042 | 65.3% |
| Total Expenditures | 23,588,666 | $23,588,666,000 | 39,662,421 | 59.5% |

**Both sides tie exactly.** In both documents the General Fund is the first numeric column, which
is what `docs/state-acfr-5050.md` and the per-state loaders describe as the cohort-wide mold.

#### Why the pattern is safe

Three near-miss strings sit one word away and are **not** claimed, each asserted by test:

| String | Rows | Why excluded |
|---|---|---|
| `Texas State ACFR — General Revenue Fund …` | 20 | Texas's principal operating fund is the General **Revenue** Fund. Needs its own probe (§1.5). |
| `… State CAFR — General Fund …` | 34 | Pre-GASB-34 combined-statement basis — a different statement, FY2000–2002. Separate entry, separate evidence. |
| `City of Tucson ACFR — General Fund …` | 260 (family) | City/county documents, not state. Separate entry. |

**Verdict: `general_fund`, tied to the dollar on two independent states, both sides.** The
strongest-evidenced entry in the registry after the Modesto pair.

### 4.6 `wa-sao` → `general_fund`

* **Match pattern:** `^WA State Auditor — `
* **Rows claimed:** **286**, exactly the count Task 1 recorded, across **8 entities** — Spokane,
  Everett, Tacoma, Vancouver, Kitsap County, Kent, Bainbridge Island, Bellevue. All 286 strings end
  in `(General Fund, Expenditure by Function)` or `(General Fund, Revenue by Source)`; zero are any
  other shape.

#### ⚠ A note on what "independent document" means here

`scripts/lib/waSao.mjs` fetches these filings from `portal.sao.wa.gov/ReportSearch`, and the PDFs
in `docs/Spokane/` and `docs/Tacoma/` **are those filings**. There is no second reporter of the
same quantity — in Washington the SAO annual financial report *is* the city's ACFR. So this
reconciliation is not "two publishers agree"; it is **independent of the loader**, and the question
it answers is *which column of the statement the stored figure equals*. That is the question which
decides scope, and it is the same method §4.5 used for the state ACFRs.

Where the CA SCO ties in §2.1/§4.1 were genuinely cross-reporter, these are column-identification
ties. Both are valid evidence; they are different in kind and are labelled so rather than blurred.

#### Spokane FY2019 — whole dollars, fiscal year ending December 31

`docs/Spokane/spokane-2019-acfr.pdf`, *Statement of Revenues, Expenditures, and Changes in Fund
Balance — Governmental Funds*. Columns: **General Fund** | Library Capital | 2018 UTGO Bond |
Other Governmental | Total.

| | Printed General Fund | Stored | Total Governmental | GF as % of total gov |
|---|---|---|---|---|
| Total Revenues | 225,490,050 | $225,490,050 | 339,439,583 | 66.4% |
| Total Expenditures | 181,995,259 | $181,995,259 | 342,378,490 | 53.2% |

**Both sides tie exactly.** The columns sum exactly
(225,490,050 + 5,966,857 + 107,982,676 = 339,439,583; 181,995,259 + 3,075,260 + 157,307,971 =
342,378,490), so the Total Governmental figures are confirmed rather than assumed. **Independently
corroborated a second way inside the same document**: the budgetary comparison schedule's ACTUAL
column reads the same two figures against original and final budget columns.

#### Tacoma FY2019 — thousands

`docs/Tacoma/tacoma-2019-acfr.pdf`, same statement. Columns: **General Fund #0010** |
Trans & Engineering Fund #1060 | Other Governmental Funds | **Total Governmental Funds**.

| | Printed GF #0010 (000s) | Stored | Total Governmental (000s) | GF as % of total gov |
|---|---|---|---|---|
| Total Revenues | 210,733 | $210,733,000 | 341,682 | 61.7% |
| Total Expenditures | 227,841 | $227,841,000 | 376,377 | 60.5% |

**Both sides tie exactly**, and the columns sum exactly.

#### Why two probes, and why these two

The two documents print in **different units** — Spokane in whole dollars, Tacoma in thousands.
A tie on both therefore also confirms the loader normalised units per document rather than
assuming a single scale, which is the defect class recorded in
`project_seattle_king_county_scoping` ("amounts IN THOUSANDS, tie is unit-invariant" — a tie gate
alone cannot catch a wrong unit, because it compares a computed sum against a printed total read
through the same multiplier). Spokane also runs a calendar fiscal year, unlike the June-30 entities
probed elsewhere in this document.

**Verdict: `general_fund`, tied exactly on two entities, both sides, in two different units.**

### 4.7 🛑 MN OSA — the fund types are knowable, the REPORTING ENTITY is wider. A model question.

**21,794 rows / 945 entities — the largest single family.** No entry written yet; this is a finding
plus a question the milestone's value set cannot answer on its own.

* **Probe:** City of Bloomington, MN, FY2022 (`GAAPInd = -1` = GAAP basis, per
  `scripts/mnCityBasis.json`, so a GAAP ACFR is the right comparator).
* **Independent document:** `docs/BloomingtonMN/bloomington-mn-fy2022-acfr.pdf`, the city's own
  audited ACFR, governmental-funds statement (free download from bloomingtonmn.gov).
* **Source workbook, downloaded free:** `docs/MN/cired_22_data.xlsx` (the exact `source_url`
  already recorded on the stored rows).

#### The stored figures are faithful to the source

Read directly from the workbook, Bloomington row 78 of the `Governmental Funds` sheet:

| Stored | Column | Value |
|---|---|---|
| `revenue` $148,267,637 | col 74 `Total Revenues` | 148,267,637 ✅ |
| `operating` $155,969,565 | col 144 `Total Expenditures` | 155,969,565 ✅ |

Exactly what `scripts/loadMNOSA.js` documents (and it correctly avoids col 81
`Total Revenues & Other Sources` = 211,077,612 and col 149 `Total Expenditures & Other Uses` =
189,352,385). **No mislabelling here** — unlike MA §4.4, the loader and the source agree.

#### But the figures do NOT tie to the city's own ACFR

Bloomington FY2022 ACFR governmental-funds statement (columns verified to sum exactly:
83,191,676 + 886,499 + 8,339,226 + 8,165,634 + 12,269,297 + 8,974,105 = 121,826,437):

| Candidate | Value | MN OSA off by |
|---|---|---|
| ACFR **General Fund** revenue | $83,191,676 | **+78.2%** |
| ACFR **Total Governmental** revenue | $121,826,437 | **+21.7%** |
| ACFR Total Governmental + OSA enterprise ($55,331,114) | $177,157,551 | −16.3% |
| ACFR **General Fund** expenditures | $83,672,911 | +86.4% |
| ACFR **Total Governmental** expenditures | $133,719,576 | **+16.6%** |

MN OSA sits **between** total governmental and all funds — above one, below the other. On the
arithmetic alone, nothing matches.

#### What the gap actually is — reporting entity, not fund type

Two things are established structurally, independent of any total:

**1. Enterprise funds are EXCLUDED.** They live on a separate `Enterprise Funds` sheet — for
Bloomington, 7 enterprises with $55,331,114 of operating revenue (Water and Sewer $33,011,125,
Solid Waste $9,452,134, Storm Water $7,191,477, Recreation Facilities $3,960,132, Police
Contractual $1,141,589, Assisted Rental $335,388, Property Management $239,269). None of it
appears in the $148,267,637: the governmental revenue tree has no water/sewer line and
`Total Charges for Services` is only $7,189,968. `Transfers From Enterprise Funds` ($832,334)
appears only in the *& Other Sources* total, not in `Total Revenues`. **So this is not `all_funds`.**

**2. It is far more than the General Fund.** The row carries `Total Capital Outaly1` $30,579,352,
`Street & Highway Construction` $17,844,362, `Tax Increments` $16,887,344, `Housing & Urban
Redevelopment` $12,153,560, `Economic Development` $13,839,313 + $3,382,343 capital.
**So this is not `general_fund`.**

**3. The gap is the city's HRA / EDA / TIF activity.** Those are component units which Bloomington's
ACFR presents outside the primary government's governmental funds, and which MN OSA consolidates
into the city. Bloomington's HRA+EDA expenditures alone are $29,375,216 against an expenditure gap
of $22,249,989.

**And it is systematic, not a Bloomington quirk** — measured across all 852 cities in the workbook:

| | Cities | Share |
|---|---|---|
| nonzero `Tax Increments` | 324 | 38.0% |
| nonzero `Housing & Urban Redevelopment` | 273 | 32.0% |
| nonzero `Economic Development` | 452 | 53.1% |
| **nonzero any of the three** | **514** | **60.3%** |

Statewide: TIF is 2.91% of `Total Revenues` ($200,823,303 of $6,912,397,832) and HRA+EDA is 7.04%
of `Total Expenditures` ($545,100,069 of $7,742,506,146). **The magnitude varies enormously by
city** — ~7% statewide but ~17–22% for Bloomington, which is TIF-heavy. So a second probe will not
produce a tie either; the divergence is structural and city-specific in size.

#### The model question this raises

`fund_scope` asks *which funds does this total cover?* For MN OSA the answer is clear and
defensible: **all governmental funds, excluding enterprise** — i.e. `total_governmental`.

But MN OSA's **reporting entity** is wider than a city ACFR's primary government. That is a
**fourth dimension** the milestone does not model — not which *funds*, but which *entities*. And it
bites precisely where SCOPE-01 is meant to help: an MN OSA `total_governmental` figure compared
against an ACFR-derived `total_governmental` figure carries a systematic upward bias, ~7% on
average and ~20% for TIF-heavy cities.

**This is not MN-specific.** Every state-collected reporting form is likely to consolidate the same
way, which puts the same question on Ohio AOS (6,616 rows), VA APA (608) and MN counties. Deciding
it once, here, sets the rule for ~29,000 rows.

The options, for Chris:

| | Effect |
|---|---|
| **(a) Classify `total_governmental`, record the caveat** | 21,794 rows become comparable. Honest about fund types, silent in the data about a ~7–20% entity-boundary bias. Same shape as §4.3's county-revenue call, but with a much larger residue. |
| **(b) Leave `unknown`** | Strictly faithful to "no tie, no classification". Keeps the largest family out of every comparison surface, and discards a fund-type fact we have positively established. |
| **(c) Classify, and add a `reporting_entity` column in SCOPE-02** | Models the real distinction rather than forcing it into `fund_scope`. Most correct, most work, and SCOPE-02 already owns the category-level `fund_type` column so it is the natural home. |

**Held at `unknown` pending that decision.** Distinct from §4.4 (MA), where the *fund composition
itself* was ambiguous — a hybrid of GF revenue lines and all-governmental transfers. Here the fund
composition is unambiguous; only the entity set is wider.

#### Resolution — classify now, model the entity axis in SCOPE-02

**DECISION — Chris, 2026-08-17: option (c).** Stamp `total_governmental` now, and make the
reporting-entity boundary an explicit SCOPE-02 deliverable rather than a buried caveat.

`mn-osa` → `total_governmental`, 21,794 rows across 945 entities. Justified on the axis
`fund_scope` actually asks about — which funds — where the answer is established structurally and
is not in doubt. The entity-boundary residue is recorded in full in the entry's own `evidence`
string, so anyone reading the registry sees it without opening this document.

**This sets the rule for every state-collected reporting form.** Ohio AOS (6,616 rows), VA APA
(608) and MN counties get the same treatment when they are probed: classify on fund type, record
the entity boundary. ~29,000 rows total.

##### ⇒ SCOPE-02 REQUIREMENT (new, arising here)

Add a **`reporting_entity`** column on `treasury.budgets`, distinct from `fund_scope`:

```sql
reporting_entity in ('primary_government', 'incl_component_units', 'unknown')
```

| Source | `fund_scope` | `reporting_entity` |
|---|---|---|
| MN OSA | `total_governmental` | `incl_component_units` |
| Ohio AOS / VA APA (expected) | TBD by probe | `incl_component_units` |
| City/state ACFR extracts | `general_fund` | `primary_government` |
| CA SCO | `all_funds` | TBD |

**The comparison filter must then check BOTH columns**, not `fund_scope` alone — two figures are
only comparable when their fund scope *and* their reporting entity agree. `isComparableScope()` in
`scripts/lib/fundScope.mjs` is deliberately a list-based predicate rather than an inline
`!== 'unknown'` precisely so this second dimension can be threaded through one place.

Without it, an MN OSA city ranks ~7% high against an ACFR-sourced city on a per-capita axis, and
~20% high if it is TIF-heavy. That is a smaller error than the 50–75% General-Fund-vs-all-funds
seam SCOPE-01 exists to fix, but it is the same *kind* of error, and it is now measured rather
than suspected.

### 4.8 `oh-aos` → `total_governmental` — the strongest evidence in the registry

* **Match pattern:** `^Ohio Auditor of State`
* **Rows claimed:** **6,616** across **341 entities**, one distinct string — exactly Task 1's count.
* **Document:** the source workbook itself, `docs/OhioAOS/City_2024_GAAP_Summarized.XLSX`,
  downloaded free from the exact `source_url` stored on the rows.

**Why this is the strongest discriminator anywhere in this document:** the same publisher prints
the General Fund and the Total Governmental Funds figures as **separate tabs of one file**. Which
one TT loaded is therefore a *fact*, not an inference from a label or a residue. Each tab
self-describes in its own row-2 banner:

| Tab | Banner |
|---|---|
| `SOREACIFB_General` | "Summary of Unaudited Data from the Statement of Revenues, Expenditures and Changes in Fund Balances - Governmental Funds - **General Fund**" |
| `SOREACIFB_TotalGov` | "… - Governmental Funds - **Total Governmental Funds**" |

**City of Columbus FY2024** (row 57 of both tabs):

| | General Fund | **Total Governmental** | Stored |
|---|---|---|---|
| Revenue | $1,429,123,000 | **$2,166,549,000** | $2,166,549,000 ✅ |
| Expenditures | $1,168,730,000 | **$2,477,440,000** | $2,477,440,000 ✅ |

The stored figures are TotalGov col 16 and col 35 exactly — and 51.6% / 112.0% above the General
Fund figures, so there is no chance of confusing the two.

**Enterprise is excluded**, in separate `SOREACINP_*` tabs: Columbus Water $268,151,000 + Sewer
$361,624,000 + Electric $93,535,000 + Landfill $0 = **$723,310,000**, none of it inside the
$2,166,549,000. So not `all_funds`. This matches the locked v2.8 scope decision recorded in
`reference_ohio_aos_financial_data` ("general-government only … enterprise funds deferred to
OHENT-01").

**Two caveats recorded on the entry itself:**

1. The banner says **"Unaudited Data"** — Ohio AOS is unaudited Hinkle-system actuals. That is a
   data-quality caveat, not a scope one, and it does not affect this classification.
2. **Reporting entity: expected `primary_government`, UNCONFIRMED.** Each tab restates the
   entity's *own* governmental-funds statement, rather than re-aggregating from a state chart of
   accounts the way MN OSA does (§4.7), so Ohio is expected NOT to carry MN's component-unit
   inflation. It could not be confirmed: `columbus.gov` returned HTTP 403 to a scripted ACFR
   fetch. SCOPE-02 settles it when it adds `reporting_entity`.

**Verdict: `total_governmental`.**

---

### 4.9 🛑 VA APA — the revenue rows are not a fund-scope quantity at all

**608 rows / 161 entities. Both datasets stay `unknown`**, and the revenue side raises a defect
that no `fund_scope` value can express or fix.

#### The finding: VA revenue EXCLUDES intergovernmental aid, by design

`scripts/loadVAComparativeReport.js` states it outright — the revenue total is Exhibit B
**"Total *Local* Revenue"**, and:

> *"(Intergovernmental aid — Exhibit B1 — is intentionally excluded this phase: it is not local
> revenue, the report headlines 'Total Local Revenue', and including it would imply a false surplus
> vs. the expenditure side. Revisit for an all-sources view.)"*

So this is a **deliberate, documented** loader decision, not a bug. But its consequence is that the
stored VA `revenue` rows are a **revenue-source subset** — a horizontal slice — where `fund_scope`
describes a **vertical** one. No value in `('general_fund','total_governmental','all_funds')` is
true of "local revenue only", and `unknown` is the only honest option.

#### The measurement, which shows how large the effect is

Stored revenue as a share of stored expenditures, FY2024, largest localities first:

| Locality | Revenue | Expenditures | Revenue as % of expenditures |
|---|---|---|---|
| Fairfax County | $5,646,769,177 | $6,674,467,930 | 84.6% |
| **Loudoun County** | $2,736,875,183 | $2,674,301,639 | **102.3%** |
| Prince William County | $1,759,650,000 | $2,502,694,000 | 70.3% |
| Virginia Beach | $1,524,028,455 | $2,081,891,529 | 73.2% |
| Arlington County | $1,524,817,469 | $1,616,194,792 | 94.3% |
| **Richmond** | $964,019,504 | $1,606,950,956 | **60.0%** |
| Chesterfield County | $1,022,922,894 | $1,576,399,339 | 64.9% |
| Henrico County | $1,012,932,091 | $1,481,898,187 | 68.4% |
| **Newport News** | $606,584,138 | $1,017,452,620 | **59.6%** |
| Alexandria | $874,230,660 | $863,578,347 | 101.2% |

**The 59.6%–102.3% spread is the signature of the missing aid**, not noise: locally-funded
jurisdictions with large tax bases (Loudoun 102.3%, Alexandria 101.2%, Arlington 94.3%) approach
break-even, while aid-dependent ones (Newport News 59.6%, Richmond 60.0%) sit ~40% short. In
Virginia the gap is dominated by state education aid.

#### Why this matters beyond scope labelling

The loader's stated rationale — that including aid "would imply a false surplus" — inverts in
practice: **excluding it manufactures an apparent 40% deficit** for the localities most dependent
on aid. And unlike a scope mismatch, a label cannot fix this. The VA "Money In" view is showing an
incomplete revenue picture, and closing it requires *loading Exhibit B1*, which is a data fix.

⇒ **Follow-up for SCOPE-02 or its own milestone: load VA Exhibit B1 (intergovernmental aid) so the
VA revenue rows become a whole-revenue figure.** Until then the VA revenue rows should arguably be
held out of comparison for a reason *other* than unknown scope — they are incomplete, not
unclassified. Recorded here so the distinction is not lost.

#### The expenditure side is also unresolved

Exhibit C "Total Expenditures" carries **Education** as one of its nine functions, which in
Virginia means the locality's school division — a component unit that VA ACFRs present outside the
primary government's governmental funds. So VA APA expenditures likely have *both* an unresolved
fund scope and MN-style component-unit consolidation (§4.7). Settling it needs the APA workbook
plus a locality ACFR, neither of which was fetched this pass.

**Verdict: both VA datasets stay `unknown`**, with the revenue exclusion recorded as a
completeness defect rather than a scope one. At 608 rows (0.8% of the table) this is a
proportionate place to stop; the finding is worth more than the classification would be.

#### ✅ 2026-11-02 — RESOLVED. The publisher defines its own scope, in a separate document

The sentence above — *"Settling it needs the APA workbook plus a locality ACFR, neither of which
was fetched this pass"* — turned out to overestimate what was needed. **No locality ACFR is
required, because the APA states its scope itself.** The definitions live in a per-year
**"Notes to the Comparative Report"**, a separate `.docx` published alongside the data workbook at
`apa.virginia.gov > Local Government > Comparative Reports`. FY2023 and FY2024 carry identical
definitions (six key paragraphs compared line-for-line), so one registry entry covers both years.

> *"This report presents local government operations for the general government and enterprise
> activities."* — Note 1.A
>
> *"Maintenance and Operation Expenditures — Summary total of expenditures for the operation of
> general government."* — Note 2, Exhibit A
>
> *"Local Revenue — Total revenue received by general government from local sources."* — Note 2,
> Exhibit B

Capital projects (Exhibit D), debt service (Exhibit E) and enterprise (Exhibit F) are each reported
**separately** and excluded. That rules out both candidate labels, and the workbook measures by how
much — Virginia Beach FY2024, from the amended workbook the rows themselves cite:

| Exhibit | Figure | Status |
|---|---:|---|
| C — Total Expenditures | **2,081,891,529** | the figure TT loads (`operating`) |
| B — Total Local Revenue | **1,524,028,455** | the figure TT loads (`revenue_local_only`) |
| D — capital-project applications | 373,043,369 | reported separately, **excluded** |
| E — debt-service total | 206,580,579 | reported separately, **excluded** |
| B-1 — intergovernmental aid | 958,006,808 | reported separately, **excluded** (§4.9 above) |

Both loaded totals tie to the workbook **exactly**, and each also equals the sum of its own
component columns (eight functions for C, seven sources for B), so the parse is confirmed twice.

* **NOT `total_governmental`.** D and E are governmental-fund outflows that the label asserts are
  included. They are 579,623,948 together — **27.8%** of the loaded expenditure figure.
* **NOT `general_fund`.** The school operating fund is inside the scope: the same row carries
  1,074,966,505 of Education expenditure (Exhibit C-6) alongside general administration, and Note 2
  (Exhibit E) states *"School fund transfers are included as transfers from general government."*

⇒ **A fifth vocabulary value, `governmental_operating`, added 2026-11-02** (Chris's decision).
Migration `20261102000900`; registry entry `va-apa-comparative-report` in all three axis
registries. `audit_grade = self_reported_unaudited` and `basis = actual` landed with it.

⚠ **It is deliberately NOT in `NON_COMPARABLE_SCOPES`.** Virginia's localities are comparable with
*each other* — one publisher, one set of definitions, 161 of them in TT. `areComparable()` already
keeps them away from every other scope by requiring the scopes to be **equal**, so the blanket flag
would buy nothing and would print *"not compared across places"* (`ScopeLabel.tsx`) on 608 rows
that are comparable among themselves. Declaring two figures incomparable without evidence is the
same error as declaring them comparable without evidence.

⚠ **§4.9's revenue finding is UNCHANGED by the scope work.** The Notes confirm rather than overturn
it: Exhibit B is a breakdown of *where general government's revenue came from*, and B-1 is the rest
of that same scope — a **source** restriction inside a fund scope, not a second fund scope. They are
stamped `governmental_operating` because that is what funds they cover; the incompleteness sits on
a different axis and no scope label was ever going to carry it. **It was closed separately the next
day — see §4.9.2 below.**

#### ✅ 2026-11-03 — §4.9.2 EXHIBIT B-1 IS LOADED. The revenue rows are whole revenue

The follow-up §4.9 asked for (*"load VA Exhibit B1 (intergovernmental aid) so the VA revenue rows
become a whole-revenue figure"*) is done, and §5.4's hide is reversed: the 304 rows are
`dataset_type = 'revenue'` again, as 20260817000200 said they would be *"once B1 lands"*.

**The total is now Exhibit A's own "Total Revenue"**, and the loader asserts the tree equals it on
every single call. That is a real check, not arithmetic restated: Exhibit A decomposes revenue by
ORIGIN (Local | From the Commonwealth | Federal Pass-Through | Direct Federal Aid) while Exhibit
B-1 cuts the same intergovernmental money by AID TYPE (payments in lieu of taxes, non-categorical,
categorical, shared expenses). Two independent cuts of one quantity.

**Measured across every locality-year TT holds — 304 of them, both fiscal years:**

| | |
|---|---:|
| tied to Exhibit A | **304 / 304** |
| tied at *exactly* $0 | **304** (the ±1 tolerance is never used) |
| failed to build | 0 |
| locality-years that did **not** grow | 0 |
| stored total, local only | 57,205,915,070 |
| stored total, all origins | **92,726,281,003.37** |
| increase | 35,520,365,933 (**+62.1%**) |

The per-locality spread is the aid dependence §4.9 predicted, now visible as a gain rather than a
gap: smallest **Fairfax FY2023 +14.8%**, largest **Scott County FY2024 +263.1%**.

⚠ **One fractional total, and it is the publisher's.** Roanoke FY2024 stores 640,695,329**.37** —
and Exhibit A states the identical figure to the cent, so the fraction is the APA's own
joint-activity allocation (Note 1.C), faithfully reproduced rather than introduced by us.

⚠⚠ **THE TRAP IN EXHIBIT B-1, named because a naive reader walks straight into it.** The two
columns after "Total from the Federal Government" are *"Total State/Federal Expenditures Made on
Behalf of the Local Government"*. They are **not revenue** — Note 1.B: *"funds spent directly by
the state that do not flow through the local government's accounting records"* — and Exhibit A's
Total Revenue excludes them. Summing the sheet instead of stopping at the federal total adds
3,225,136.49 + 3,838,084.51 for Virginia Beach FY2024 alone: money the locality never received,
published as its revenue. The reader stops at the stated total, asserts the leaves sum to it, and a
fixture carrying both columns is in `tests/vaIntergovernmentalRevenue.test.mjs` — mutation-tested.

⚠ **The frozen invariant did its job and was not rebased.** All 304 rows are inside the frozen set,
so every figure moving tripped `verify:frozen`, which named all 304 with old → new and confirmed
the row count still reconciled (62,587) — figures moved, nothing was inserted or deleted. The
sanctioned mechanism was used instead of a rebase: `scripts/data/figureChanges.json` holds each
row's pre-B-1 value, captured **before** the write, so the digest still reads **62,587 /
`60098de6`**. `scripts/captureVaRevenueFigureChanges.mjs` refuses to run twice for that reason.

⚠⚠ **AND THE LOADER WAS A DUPLICATE-GENERATOR FOR ONE DAY.** `treasury_sync_city_budget` finds its
target on `(municipality_id, fiscal_year, dataset_type, fund_scope, basis)` and defaults both axes
to `'unknown'`. This loader omitted them — correct while the family was unclassified, and wrong the
moment the previous day's stamping gave every row `governmental_operating`/`actual`. A re-run would
have matched nothing, taken the INSERT branch, and written 304 duplicates reporting success;
`findConflictingBudget` would not have caught it, because `data_source` is not in the lookup key.
`tests/syncCityBudgetAxisKey.test.mjs` listed this loader as EXEMPT on the stale grounds "608 rows,
unknown/unknown". ⭐ **An exemption there is a measurement with a date, exactly like a partition
count: when a stamper classifies a family, every loader that writes it moves lists in the same
change.** Measured after the load: 304 rows, 304 distinct ids, zero duplicates.

#### ✅ 2026-11-03 — §4.9.3 `reporting_entity` = `incl_component_units`. VA APA is fully classified

The lead recorded here — Note 1.C naming the Alleghany Highlands School Board *"a component unit
… for financial reporting purposes"* whose activity the APA allocates into Exhibit C-6 — turned
out to be the easy half. What settled it was the document this file twice said was missing.

**`reportingEntityRegistry.mjs` listed VA APA under "expected is not evidenced — no document and
therefore no entry".** There was a document; it was on a host nobody had tried. **The APA
republishes localities' own ACFRs**, so the City of Virginia Beach FY2023 ACFR (406pp) came from
`dlasprodpublic.blob.core.windows.net` — the same blob store as the Notes — after a city-website
fetch was never attempted. ⭐ *When a scripted ACFR fetch is refused or missing, ask who ELSE
republishes it before writing "no document": a state auditor, the FAC, or the bond market are all
second homes for the same PDF.*

**The ACFR says it in terms.** Note 1: the Schools are *"a legally separate entity"*; component
units are *"reported in separate columns to emphasize that they are legally separate from the
City"*. Under GASB 34 a discretely presented component unit therefore appears **only** in the
government-wide statements — never in the governmental-**fund** statements. So if the APA's figure
carries the schools, it is carrying something the city's own fund statements exclude.

**Virginia Beach FY2023 — the three figures that settle it:**

| | |
|---|---:|
| APA Exhibit C-6 Education | **1,017,649,747** |
| ACFR governmental funds, Education (p.76) | **456,472,085** |
| ACFR government-wide, Total Component Units expenses (p.72) | **995,286,575** |

The APA figure is **2.23×** the primary government's and sits in the component units' range. It is
the School Board's own operations, not the City's appropriation to them.

**Whole-entity check.** APA Exhibit C total M&O 1,962,644,100 against ACFR governmental-funds
current operating 1,324,914,972 (total expenditures 1,733,646,370 less capital outlay 254,026,978,
leases 4,133,722, subscriptions 5,400,148, principal 106,318,292, interest 38,852,258 — the
categories Exhibits D and E carry instead). **Gap 637,729,128: the APA reports 48.1% more
operating than the city's own funds do**, and the Education gap of 561,177,662 is **88%** of it.

⚠ **The remaining ~76.5M is NOT attributed.** State *"expenditures made on behalf of the local
government"* (Note 1.B, inside Exhibits C-4/C-5/C-6) are only 7,063,221 for this city, so they do
not explain it; the rest is presumed chart-of-accounts and measurement-basis difference and was not
chased. Recorded rather than rounded away — **88% attributed is the claim, not 100%.**

**Systematic, not one city.** Across all 304 loaded operating rows, 245 carry a top-level Education
node — 64 city-years, 177 county-years, 4 town-years — averaging **44.3%** of a city's total and
**55.5%** of a county's, up to 70.9%. The 59 rows with no Education node are **all towns**, which
is correct rather than a gap: Virginia towns are served by their county's division except for the
handful running their own, and those are exactly the 4 town-years that do carry it.

⚠⚠ **`incl_component_units` here means "the figure demonstrably exceeds the primary government by a
consolidated component unit", NOT "the whole GASB reporting entity."** The APA consolidates the
school division and does **not** consolidate authorities it does not manage — Note 2 (Exhibit F)
reports those only as *"Payments to Enterprise Type Activities … organized and operated as an
authority and not managed by the locality"*. Virginia Beach's own CDC is a component unit this
figure does not carry. The value is still right: it is what the axis exists to flag, and
`primary_government` would be false by 48% on the total and 123% on Education. Same reading
`mn-osa` uses for HRA/EDA/TIF.

⭐ **All four axes are now non-`unknown` on all 608 rows**, so `areComparable()` returns true for
two Virginia localities and false against every other scope — which is exactly what the
`governmental_operating` decision set out to buy.

⚠ Also settled in passing, and worth having on the record given
`reference_source_url_never_verified`: the FY2024 rows' `source_url` **was fetched back and
verified** on 2026-11-02. It serves the amended workbook, and the amended and original files hold
identical Virginia Beach figures — only the percent-of-average columns move, the peer set having
changed. The FY2024 report has been amended once (adding Martinsville) with a second amendment
pending, so this family's figures can move under a re-pull.

---

## Task 5 — classified, and the partition proved clean

`scripts/classifyFundScope.mjs`. Ran `--dry-run`, checked the gate, then wrote.

### 5.1 The partition gate

The script asserts, **before writing anything**, that every registry pattern claims exactly the row
count Task 1 measured (§1.2), that claimed + unknown equals the table total, and that no string is
claimed by two entries. Result:

```
registry: 8 entries, all evidenced ✅
read 3824 distinct data_source strings over 79,927 rows

  ✅ mn-osa               total_governmental    21794 rows (expected 21794)     1 strings
  ✅ ca-sco-city-rev      all_funds             10446 rows (expected 10446)     1 strings
  ✅ ca-sco-city-exp      all_funds             10438 rows (expected 10438)     1 strings
  ✅ oh-aos               total_governmental     6616 rows (expected 6616)      1 strings
  ✅ state-acfr-gf        general_fund           1448 rows (expected 1448)   1448 strings
  ✅ ca-sco-county-exp    all_funds              1188 rows (expected 1188)      1 strings
  ✅ ca-sco-county-rev    all_funds              1188 rows (expected 1188)      1 strings
  ✅ wa-sao               general_fund            286 rows (expected 286)     286 strings
     unknown                                    26523 rows                  2084 strings
  claimed 53,404 + unknown 26,523 = 79,927 / 79,927

✅ partition gate: every entry claims exactly what Task 1 measured,
   nothing double-claimed, nothing lost
```

Every entry landed on its expected count exactly — no over-matching, no pattern too narrow. The
gate refuses to write on any mismatch; `--force` exists only for a deliberate registry change and
prints what it overrides. The expected counts live in `EXPECTED_ROWS` in the script with a comment
forbidding the obvious cheat of editing a number to make the gate pass.

**Overlap check:** zero strings matched more than one entry. `classify()` takes the first match, so
an overlap would not double-count — but it would mean one entry silently shadowing another, and
there are none.

### 5.2 The bucket tally — a headline result of the milestone

Verified independently in SQL after the write, not taken from the script's own prediction:

| `fund_scope` | Rows | % of table | Entities | Distinct sources |
|---|---|---|---|---|
| `total_governmental` | 28,410 | 35.5% | 1,286 | 2 |
| **`unknown`** | **26,523** | **33.2%** | **1,066** | **2,084** |
| `all_funds` | 23,260 | 29.1% | 533 | 4 |
| `general_fund` | 1,734 | 2.2% | 54 | 1,734 |

**53,404 rows classified (66.8%) from 8 evidenced entries. 26,523 rows (33.2%) remain honestly
`unknown` across 1,066 entities and 2,084 distinct source strings.**

The shape of that table is itself the finding: **six strings carry 51,670 rows** (the two
state-collected forms plus the four CA SCO strings), while 2,084 strings carry the unclassified
26,523. Coverage is cheap at the head and expensive in the tail, which is why the tail is where
`unknown` is the right answer rather than a target to grind down.

Note also how little sits at `general_fund` — 2.2%, 54 entities. That is not the end state: MA DLS
alone is 16,816 rows almost certainly `general_fund`, blocked on a second probe (§4.4). The tally
will look materially different once MA lands, and the UAT headline should say so rather than
present 2.2% as a conclusion.

### 5.3 No figure moved

Re-ran the Task 3 baseline (§3.3) after classification:

| Check | Result |
|---|---|
| `budgets` sha256 over (municipality_id, fiscal_year, dataset_type, period_label, total_budget) | `dd0e38c3…cce9eb` — **identical** ✅ |
| `sum(total_budget)` | 428,747,469,605,648.9717892247930625 — identical ✅ |
| `budget_categories` rows / `sum(amount)` | 2,996,331 / identical ✅ |
| `budget_line_items` rows / `sum(approved_amount)` / `sum(actual_amount)` | 2,316,190 / identical / identical ✅ |

One column written, nothing else touched. The classifier is idempotent and `--reset` returns every
row to `unknown`, so the whole of Task 5 is reversible.

### 5.4 VA APA revenue rows hidden

**DECISION — Chris, 2026-08-17: hide them.** Migration
`supabase/migrations/20260817000200_hide_va_apa_revenue_rows.sql`.

**Mechanism: `dataset_type` relabelled `revenue` → `revenue_local_only`** on the 304 rows, which is
simultaneously the hide and a truer label. Not a delete, and not a suppression column.

Why not the alternatives:

| Option | Why not |
|---|---|
| Delete the rows | Loses 304 budget rows and 7,440 category rows for a problem that is fixable by loading one more exhibit. |
| A `display_suppressed` column | **Would not have worked.** EV-Accounts serves treasury reads with explicit column lists, so a new column is invisible to the app; and `/treasury/cities` builds `available_datasets` from `(fiscal_year, dataset_type, period_label)` with no source information, so the frontend could not filter on source and would have kept offering a "Money In" tab that then failed to load. |

Why the relabel is safe and sufficient:

* `src/App.tsx` matches dataset types by explicit **allow-list** — `hasRevenue = entityDatasets.some(d => d.dataset_type === 'revenue')`, and likewise for `operating` / `salaries` / `all_funds_requirements`. An unrecognised type is simply never offered, so the tab disappears and nothing errors.
* `dataset_type` has **no CHECK constraint** (verified against `pg_constraint` — only `fund_scope` has one), and no row already held the new value, so the unique index `(municipality_id, fiscal_year, dataset_type, period_label)` cannot collide.
* Every figure and all 7,440 category rows are preserved.
* Reversible with one statement, recorded at the bottom of the migration file.

Verified after applying:

| Check | Result |
|---|---|
| Rows now `revenue_local_only` | **304** ✅ |
| Rows still `revenue` under this source | **0** ✅ |
| VA `operating` rows untouched | 304 ✅ |
| Category rows intact | 7,440 ✅ |
| **id-keyed figure digest** `sha256(id\|total_budget)` | `3bc12db8…82a2` — **unchanged** ✅ |
| Table rows / `sum(total_budget)` | 79,927 / 428,747,469,605,648.97… unchanged ✅ |
| Task 5 partition gate re-run | still passes: claimed 53,404 + unknown 26,523 ✅ |

#### ⚠ The Task 8 full digest changed, deliberately

The §3.3 digest is keyed on `(municipality_id, fiscal_year, dataset_type, period_label,
total_budget)`, and `dataset_type` is part of that key. Relabelling therefore moved it:

| | Digest |
|---|---|
| pre-relabel (§3.3 baseline) | `dd0e38c3929962b327d422248bdae674d7d4f7fa0897dc5349bf2aaab2cce9eb` |
| **post-relabel — Task 8 compares against THIS** | `dad8f366c28a794d60ee54d6c3aad50c1777a4fa80955772ab59408efbcc26a9` |

**No figure moved**, which is what the id-keyed digest proves independently of any relabel. The
milestone's "changes no figure" invariant holds; only a type label changed, by decision. Task 8
must cite this migration rather than report a failure.

**Lesson for the harness:** a digest keyed on a mutable label conflates "a figure moved" with "a
label changed". `scripts/verify-fund-scope.mjs` should carry **both** digests — the id-keyed one as
the figure invariant, and the composite one as a change-detector that is allowed to move when a
migration says so.

#### Still outstanding: the real fix

Load VA **Exhibit B1** (intergovernmental aid) so these rows become a whole-revenue figure, then
scope-classify them properly and restore `dataset_type = 'revenue'`. Until then VA localities show
spending with no Money In view, which is honest — better than a revenue figure missing up to 40%
of the revenue.

---

## Task 6 — the seam detector

`scripts/verify-scope-seams.mjs`, logic in `scripts/lib/scopeVerify.mjs` (pure, unit-tested).

### 6.1 The load-bearing design decision

**A change into or out of `unknown` IS a seam.** Every one of the seven known CA cities transitions
`all_funds` → `unknown` — the State Controller's citywide series handing over to the city's own
General-Fund document. A detector that only compared two *known* scopes would report **ZERO and
look clean.** `unknown` is not a scope, it is the absence of one, and the cliff a reader sees on the
chart is just as real either way.

Two further decisions, both tested:

* **Consecutive means consecutive in the data, not `fiscal_year + 1`.** FY2009 is missing from
  several CA series and FY2002 from some state series; a gap must not hide a seam. The gap width is
  reported so a wide one can be judged on its own merits.
* **`period_label` is part of the series key.** Otherwise the federal FY1976 Transition Quarter row
  sitting between two annual rows would invent two seams that do not exist.

### 6.2 The acceptance test — all seven found

Per Chris: *"the seam detector in Task 6 must find those seven cities. If it finds fewer, the
detector is broken, not the data."* So the seven are **asserted in the script**, which exits 1 on a
short count and prints the likely cause. They are not a report to eyeball.

| City | Seam | Expected | Measured | Drift | Transition |
|---|---|---|---|---|---|
| Long Beach | FY2024→2025 | −75.0% | −75.0% | 0.05pt | `all_funds` → `unknown` |
| Anaheim | FY2024→2025 | −70.1% | −70.1% | 0.03pt | `all_funds` → `unknown` |
| Riverside | FY2022→2023 | −66.4% | −66.4% | 0.02pt | `all_funds` → `unknown` |
| Santa Ana | FY2022→2023 | −62.5% | −62.5% | 0.02pt | `all_funds` → `unknown` |
| Oakland | FY2023→2024 | −59.4% | −59.4% | 0.00pt | `all_funds` → `unknown` |
| Fresno | FY2019→2020 | −44.5% | −44.5% | 0.01pt | `all_funds` → `unknown` |
| Bakersfield | FY2024→2025 | −43.2% | −43.2% | 0.00pt | `all_funds` → `unknown` |

**✅ 7/7, every drift ≤ 0.05 percentage points** against figures measured independently by
CA-CITIES-01. The detector agrees with a prior measurement it had no access to.

### 6.3 It found 19 more — SCOPE-02's work queue

**26 seams across 15 entities.** By transition: 17 `all_funds`→`unknown`, 7 `unknown`→`general_fund`,
2 `general_fund`→`unknown`. **Zero between two known scopes**, which matters — every seam in the
table today is "classification incomplete", not "two established scopes in conflict". Some will
become known→known as the tail gets classified.

The new findings, none of which were on anyone's list:

| Entity | Seam | Change | Transition | Reading |
|---|---|---|---|---|
| **Nevada** (state) | FY2023→2024 op | **−57.5%** ($12.41bn → $5.27bn) | `general_fund` → `unknown` | **The largest unexamined seam found, and it is a STATE node.** The state-ACFR series hands over to something unclassified. |
| **Long Beach** | FY2024→2025 **rev** | **−77.5%** | `all_funds` → `unknown` | *Larger than its −75.0% operating seam.* The plan's seven were expenditure-side only; the revenue side has its own, sometimes worse. |
| Anaheim | FY2024→2025 rev | −63.7% | `all_funds` → `unknown` | ditto |
| Bakersfield | FY2024→2025 rev | −52.7% | `all_funds` → `unknown` | ditto |
| Santa Ana | FY2022→2023 rev | −46.7% | `all_funds` → `unknown` | ditto |
| **Kentucky** (state) | FY2022→2023 then →2024 | +19.9% then −6.5% | `general_fund`→`unknown`→`general_fund` | A one-year **notch**: FY2023 comes from an unclassified source in the middle of a classified series. A different defect shape from a handover. |
| CT / WI / MA (states) | FY2001→2002 (MA gap 2) | ±2–7% | `unknown` → `general_fund` | **Benign and expected** — the pre-GASB-34 `State CAFR` boundary (§1.5). Same General Fund concept, different basis. Confirms the FY2002 boundary in project memory. |
| Los Angeles | FY2020→2021 | −4.8% | `all_funds` → `unknown` | Matches the plan's note that LA's seam was only −4.8%. |
| **San Diego** | FY2024→2025 rev | **+16.6%** | `all_funds` → `unknown` | A scope change that goes **UP**. |
| San Francisco / San Diego | FY2024→2025 | +0.7% / +0.8% | `all_funds` → `unknown` | Near-zero change across a scope change. |

**The last three are the most interesting result in this section.** A scope change with a *positive*
or near-zero step means the city's own-source figure is probably also all-funds-ish — so these are
**classification gaps, not real cliffs**. The seam list therefore separates into two kinds, and
SCOPE-02 should treat them differently: large negative steps are genuine scope breaks needing
remediation, while small or positive steps are sources awaiting an entry. Confusing the two would
send someone "fixing" San Francisco's 0.7%.

---

## Task 7 — the duplicate detector

`scripts/verify-scope-duplicates.mjs`.

**Live table: ZERO** city-years hold more than one `fund_scope`, as expected while the unique index
is unwidened. Exactly what the plan predicted, and on its own an unfalsifiable result — hence the
mutation test.

**Grouping deliberately EXCLUDES `period_label`.** The only real multi-row city-years in the table
today are the three federal FY1976 Transition Quarter pairs; adding `period_label` to the key would
split them into single-scope buckets and make the TQ double-count hazard invisible **by
construction**. A test asserts this so nobody "fixes" the grouping by adding it.

### 7.1 Mutation-tested two ways

**(a) In memory, against a real group** (`--mutation-test`, zero write risk):

```
  flipped ONE row in memory: United States, FY1976 federal_agency
    period_label = (null)
    fund_scope   unknown → all_funds

  detector output with the mutation present: 1 group(s)
  United States, US   FY1976 federal_agency   2 rows, scopes [all_funds, unknown]
      unknown    period=Transition Quarter (Jul–Sep 1976)  $106,769,689,000
      all_funds  period=(null)                             $418,517,827,000

  ✅ the detector reported exactly the mutated city-year, and nothing else.
```

**(b) In the database, in a rolled-back transaction** — the plan's literal instruction. A `DO` block
flipped one FY1976 row to `all_funds`, ran the grouping query, and raised to roll back:

```
MUTATION TEST: detector found 1 duplicate city-year(s) ->
  [muni=0098c405-65e1-426f-8e5f-0fcbe2a900c0 fy=1976 ds=operating scopes=2] ; ROLLED BACK
```

Post-test verification: `duplicates_now = 0`, `rollback_leftovers = 0`, victim row back to
`unknown`. So both the JS detector and the SQL grouping demonstrably fire, and nothing persisted.

---

## Task 8 — coverage, registry integrity, and the no-figure-moved proof

`scripts/verify-fund-scope.mjs`, baselines committed in `scripts/data/scopeBaseline.json`.

### 8.1 ⚠ The harness design flaw this task found in itself

The Task 3 baseline (§3.3) was keyed on
`(municipality_id, fiscal_year, dataset_type, period_label, total_budget)` — and `dataset_type` is a
**mutable label**. Relabelling the VA APA revenue rows (§5.4) moved that digest while every figure
stayed identical. **A digest keyed on a mutable label conflates "a figure moved" with "a label
changed", and a harness that cries wolf gets ignored.** So the harness now carries two:

| Digest | Keyed on | Status |
|---|---|---|
| **`figures`** | `(id, total_budget)` — `id` is the primary key | **THE INVARIANT.** Immune to any relabelling. Must never move while this milestone runs; a move is a bug, not a baseline to update. |
| `composite` | the original Task 3 key | **A change detector.** May move when a committed migration explains it. |

Both are proven to behave, in `tests/scopeVerify.test.mjs`: `figureDigest` moves when a figure
changes, is unchanged by a `dataset_type` relabel and by a `period_label` change, and distinguishes
a null `total_budget` from zero; `compositeDigest` does move on a relabel, which is its job.

### 8.2 Results

```
── registry ──
  ✅ 8 entries, every non-unknown one evidenced
  ✅ no entry claims a scope without a document AND figures

── coverage (79,927 rows) ──
  ✅ every row has a fund_scope (NOT NULL, asserted anyway)
  ✅ every value is one of: general_fund, total_governmental, all_funds, unknown

── bucket tally (unknown is a RESULT, never hidden) ──
  total_governmental    28410 rows   35.5%   1286 entities      2 sources
  unknown               26523 rows   33.2%   1066 entities   2084 sources
  all_funds             23260 rows   29.1%    533 entities      4 sources
  general_fund           1734 rows    2.2%     54 entities   1734 sources
  → 26,523 rows (33.2%) are honestly unclassified.

── digests ──
  ✅ row count unchanged at 79,927
  ✅ FIGURE digest unchanged — no figure moved  (2d6b948fff272b22…)
  ✅ composite digest unchanged (84c75e1c9c164c01…)

✅ all checks passed
```

Note the JS-computed digests differ in value from the SQL-computed ones in §3.3/§5.4 — different
canonical serialisations of the same rows (numeric text formatting and sort collation). Each is
internally consistent, and having both gives an independent cross-check rather than a single point
of trust. The JS pair is what the harness enforces from here.

`--write-baseline` exists but carries a warning in both the code and the JSON: rewriting a baseline
to silence this harness is the single action that would defeat the whole task.

---

## Task 10 — scope label, explainer, and the comparison guard

**Copy is drafted and awaiting Chris's review (Step 3). Everything else is built.**

### 10.1 🛑 There is no cross-entity comparison surface to filter

Task 10 Step 4 says to *"hold `unknown`-scope rows out of cross-entity comparison surfaces — browse
grids, per-capita rankings"*, and the spec warned UAT would see grids **"visibly shrink … by up to
several hundred cities."**

**Neither exists.** Measured across `src/`:

| Surface | What it actually shows |
|---|---|
| `CitiesInStatePanel`, `CitiesInCountyPanel`, `CountiesInStatePanel`, `StatesInFederalPanel` | Entity **names + links**, sorted `localeCompare`. No figures, no currency formatting, no totals. |
| `AlphaLanding` | No figures. |
| Per-capita | Computed only **within one entity's own page** — `PlainLanguageSummary` (`total / population`), `QuickFactsRow`, and the federal `perPerson` scale. Never across entities. |

A repo-wide search for per-capita arithmetic returns five hits, all single-entity. There is no
ranking, no leaderboard, no grid of totals.

**So the UAT expectation is void: nothing will shrink, because nothing currently compares.** That is
worth stating plainly rather than letting someone hunt for a regression that cannot happen. It also
means the honest headline changes — SCOPE-01's visible effect is *labels appearing*, not rankings
thinning.

**Step 4 is therefore implemented as a GUARD, not a filter.** `isComparableScope()` and
`NON_COMPARABLE_SCOPES` are exported from `src/data/fundScopeVocabulary.ts` with tests pinning the
failure direction: absent, null and unrecognised values all return `false`, so a comparison surface
built later **cannot** slip an unlabelled figure onto a shared axis just because the field was
missing. That is the whole value available today, and it is the part that would otherwise be got
wrong.

### 10.2 🛑 `cityBasisNotes` already discloses this by hand — and it has three holes

`src/data/cityBasisNotes.ts` is a **curated** map of basis-change disclosures, rendered through
`ComparabilityNote` + `SourceChip`, authored for cities whose series mixes bases. Nine entries:
Long Beach, West Hollywood, San Francisco, Oakland, Fresno, Riverside, Bakersfield, San Diego,
Berkeley.

Cross-referenced against the 26 seams the Task 6 detector found:

| Seam city | In `cityBasisNotes`? | Operating seam |
|---|---|---|
| Long Beach | ✅ | −75.0% |
| Riverside | ✅ | −66.4% |
| Oakland | ✅ | −59.4% |
| Fresno | ✅ | −44.5% |
| Bakersfield | ✅ | −43.2% |
| San Diego | ✅ | +0.8% |
| San Francisco | ✅ | +0.7% |
| **Anaheim** | ❌ **NO NOTE** | **−70.1%** |
| **Santa Ana** | ❌ **NO NOTE** | **−62.5%** |
| **Los Angeles** | ❌ **NO NOTE** | −4.8% |

**Anaheim and Santa Ana are the 2nd and 4th largest seams in the entire database and carry no
disclosure at all.** Nevada (−57.5%, a state) and Kentucky are also undisclosed — the map is
CA-cities-only by construction.

This is the argument for SCOPE-01 in one table: a hand-curated disclosure list drifts out of date
silently, because nothing measures whether it is complete. The seam detector does measure it.
**Follow-up for SCOPE-02: either author the three missing notes, or derive the disclosure from
`fund_scope` and retire the curation.** Deriving is better — it cannot fall behind.

### 10.3 What was built

| File | Role |
|---|---|
| `src/data/fundScopeVocabulary.ts` | **New.** The single reviewable home for all reader-facing scope wording, plus `normalizeScope()` / `isComparableScope()`. No copy is authored in JSX. |
| `src/components/ScopeLabel.tsx` | **New.** The chip + expandable explainer, beside the source attribution. |
| `src/data/fundScopeVocabulary.test.ts` | **New.** 13 tests: value set matches the CHECK constraint, every value has copy, absent→`unknown`, the comparison guard's failure direction, and two copy-tone assertions. |
| `src/types/budget.ts` | `fundScope` on `BudgetData.metadata`, `fund_scope` on `available_datasets` — both **optional**. |
| `src/data/dataLoader.ts` | Normalises at the boundary so every consumer sees a legal value. |
| `src/components/dashboard/PlainLanguageSummary.tsx` | Renders the label(s), tagged "Money out" / "Money in" when both are present. |

**Three deliberate choices:**

1. **`unknown` renders a label rather than hiding.** Omitting it would leave precisely the silent
   ambiguity this milestone exists to remove. It reads "Scope not established" in **neutral grey,
   never red or amber** — an unverified scope is a gap in *our* checking, not a defect in the figure
   or a fault of the publisher. A test asserts the copy contains no blaming language.
2. **An absent field becomes `unknown`, never a guess.** The API only started returning
   `fund_scope` in 2026-08 and **production does not return it yet** (verified: the field is absent
   from a live `/budgets/:id` payload right now). So `undefined` is a real production state, and the
   UI already handles it correctly — it says "scope not established", which is true.
3. **All copy in one file.** Task 10 Step 3 makes Chris the reviewer; copy scattered through JSX
   cannot be reviewed in one pass.

### 10.4 Not done

* **Step 3, Chris's copy review — the gate.** Nothing ships until that happens.
* The label currently renders on the city dashboard's summary panel. Whether it should also sit on
  the icicle/sunburst headers is a design call worth making once the copy is settled.

---

## Task 11 — re-measuring the six drifted expectations (2026-10-06)

`scripts/classifyFundScope.mjs` had been **INERT FROM #132 (2026-09) TO
2026-10-06**. Six problems across five registry entries made the partition gate
refuse to write, so for roughly a month it measured nothing. It failed CLOSED
and every loader in those families writes `fund_scope` directly, so no row was
mis-stamped — but a gate that cannot run is how an invariant stops being read.
The file's own note asked for this session by name.

### 11.1 Pattern bug, or did the table grow?

The gate reports both as one message ("claims N rows, MORE than the M Task 1
recorded — OVER-MATCHING, fix the pattern"), and they need opposite responses.
They were told apart by measuring three things per entry, never by assuming:

1. **Does every claimed string belong to that publisher?** All six patterns are
   anchored `^...$` on the publisher's full report title. None can reach
   another source.
2. **Is any string claimed by more than one entry?** Zero, for all six.
3. **Does the entity count reconcile with that load's own record?** Yes, for
   all six — and this is the decisive one, because it is an independent number
   nobody was editing to make a gate pass.

### 11.2 The measurements

Read with a paged query under a total order on `id`. ⚠ `DISTINCT ids == rows`
is asserted on every line — a paged read over this table has silently
duplicated rows four times, and that equality is the guard that catches it. The
whole table measured 287,039 rows / 287,039 distinct ids.

| entry | rows | distinct ids | strings | entities | reconciles with |
|---|---|---|---|---|---|
| `mi-treasury-f65-gf` | 58,228 | 58,228 | 32 | 1,856 | MI F-65 sweep: 1,856 units |
| `mi-treasury-f65-tg` | 58,228 | 58,228 | 32 | 1,856 | same sweep, other scope |
| `fl-dfs-afr` | 12,764 | 12,764 | 34 | 479 | FL DFS #132: 479 governments |
| `pa-dced-clgs30-muni` | 50,034 | 50,034 | 20 | 2,553 | PA DCED #133 |
| `pa-dced-clgs30-county` | 1,044 | 1,044 | 20 | 66 | PA DCED #133 |
| `in-county-acfr-tg` | 198 | 198 | 198 | 17 | IN county route: 17 GAAP counties |

Cross-sums, each matching a figure recorded by that milestone and not by this
one: MI 58,228 × 2 = **116,456 rows**; PA 50,034 + 1,044 = **51,078 rows**
across 2,553 + 66 = **2,619 governments**.

**Verdict: TABLE GREW, six times. No pattern was changed.** Three entries
carried pilot-era counts (MI 64 + 64, FL 190) measured before their statewide
sweeps landed; three (`pa-dced-clgs30-muni`, `pa-dced-clgs30-county`,
`in-county-acfr-tg`) had **no expectation at all**, which is the worse failure —
an entry claiming rows nobody ever measured.

### 11.3 The write was proved to be a no-op before it was authorised

Re-measuring an expectation makes a gate pass; it does not prove the rows
underneath are right. So every claimed row was compared against what the
registry would stamp it:

```
already agree with the registry : 276,258
unclaimed (stay unknown)        :  10,781
WOULD CHANGE                    :       0
```

**Zero.** The loaders and the registry agree on all 276,258 rows, which turns
the old note's claim that "nothing is mis-stamped" from an assumption into a
measurement. The whole-corpus write was therefore NOT run — 276k identical
updates is churn against production with no effect.

### 11.4 What changed in the repo

* `EXPECTED_ROWS` moved out of `scripts/classifyFundScope.mjs` into
  `scripts/data/fundScopeExpectations.mjs`. ⚠ Not cosmetic: a test may not
  import a module carrying a shebang (CRLF + Vite's shebang strip takes the
  whole suite down with a `SyntaxError` naming no file), and the new tests
  import these numbers.
* `checkPartition` moved to `scripts/lib/fundScope.mjs` for the same reason and
  now takes its expectations as a parameter, so the pure library carries no
  milestone's row counts.
* `tests/fundScope.test.mjs` pins all six values, the MI halves' equality, the
  PA halves' sum, and — the one that prevents a recurrence — that **every**
  registry entry has an expectation at all.

## Task 12 — the SF / SD own-portal budget sources (2026-10-09)

Four sources arrived unclassified and were producing **4 of the 21 scope seams**:
San Diego and San Francisco both step from FY2024 SCO actuals (`all_funds` +
`total_governmental`) into an FY2025 row sitting at `unknown`.

Both publishers expose the underlying data, so neither needed an ACFR.

### 12.1 San Francisco — Socrata `xdgd-c79v`, ties to the dollar

`data.sfgov.org/resource/xdgd-c79v`, FY2025, `revenue_or_spending='Spending'`,
grouped by `fund_type`:

| fund_type | FY2025 spending |
|---|---:|
| Enterprise Funds | 7,217,628,938 |
| General Fund | 5,608,624,155 |
| Special Revenue Funds | 2,511,534,805 |
| Debt Service Funds | 407,014,979 |
| Capital Projects Funds | 76,532,490 |
| Pension, Other Employee and Other Trust | 52,787,363 |
| Component Units | 25,368,111 |
| Internal Service Funds | 9,140,317 |
| Agency Funds | 9,123,994 |
| Permanent Fund | 115,000 |
| Investment Trust Fund | 0 |
| **TOTAL** | **15,917,870,152** |

`treasury.budgets` stores **15,917,870,152** for
`San Francisco Operating Budget` FY2025 — **$0 difference**.

**Not General Fund:** the General Fund alone is 5,608,624,155, 35% of the stored
figure. **Not Total Governmental either:** the total includes Enterprise and
Internal Service (proprietary), Pension/Agency/Investment Trust (fiduciary) and
Component Units. `all_funds` is the only value that describes it.

⚠ The entry claims FY2025–FY2028 (the cron loads four years), so all four were
checked, both sides — **every year carries proprietary AND fiduciary funds**:

| FY | spending | fund types | proprietary | fiduciary |
|---|---:|---:|---|---|
| 2025 | 15,917,870,152 | 11 | yes | yes |
| 2026 | 15,990,860,523 | 11 | yes | yes |
| 2027 | 16,851,826,113 | 11 | yes | yes |
| 2028 | 17,215,010,270 | 10 | yes | yes |

Revenue matches spending in every year (FY2025 revenue 15,917,870,147, a $5
rounding difference the publisher itself carries) — the balanced-adopted-budget
signature, the same one that makes Cambridge FY2026 a legitimate `unknown`.

### 12.2 San Diego — `seshat.datasd.org` CSV, both halves tie to the dollar

`budget_operating_datasd.csv`, 548,811 rows. ⚠ **`report_fy` is a TWO-DIGIT year**
(`'25'`, not `'2025'`) — a four-digit comparison silently matches nothing and
reports a $0 total, which reads like an empty dataset rather than a bad query.

FY25 `budget_cycle='adopted'` totals **10,322,176,721**, which is neither stored
figure. It is both of them: **one CSV carries revenue and expenditure together**,
split by the leading digit of `account_number`:

| account_number | total | stored as |
|---|---:|---|
| `4…` | 5,456,393,286 | `San Diego Revenue Budget` FY2025 — **$0 difference** |
| `5…` | 4,865,783,435 | `San Diego Operating Budget` FY2025 — **$0 difference** |

Fund composition, expenditure half: General Fund 2,160,943,165 · Enterprise
1,483,153,343 · Special Revenue 1,003,444,590 · Internal Service 191,947,579 ·
Capital Project 26,294,758. Revenue half has the same five.

**Not General Fund** (GF is 44% of the expenditure half) and **not Total
Governmental** (Enterprise and Internal Service are proprietary). `all_funds`.

### 12.3 What this does NOT claim

The patterns are anchored to the four exact strings. They do not claim any other
San Diego or San Francisco source, present or future — guarded by a test naming
`San Francisco Salaries`, `San Diego Salaries`, `San Francisco Capital Budget`
and `San Diego Adopted Budget`, none of which this reconciliation covers.

### 12.4 Rows claimed (house style: rows / DISTINCT ids / strings / entities)

| entry | rows | distinct ids | strings | entities | years |
|---|---:|---:|---:|---:|---|
| `sf-own-portal-exp` | 4 | 4 | 1 | 1 | FY2025–2028 |
| `sf-own-portal-rev` | 4 | 4 | 1 | 1 | FY2025–2028 |
| `sd-own-portal-exp` | 1 | 1 | 1 | 1 | FY2025 |
| `sd-own-portal-rev` | 1 | 1 | 1 | 1 | FY2025 |

rows == distinct ids on all four, so no paged read duplicated anything.

### 12.5 The seams this closes, and the one thing it does not fix

Closing these 4 makes FY2024 `all_funds` adjoin FY2025 `all_funds`. It does **not**
make the two years comparable in every sense: FY2024 is SCO **actuals** and FY2025
is the city's **adopted** budget. That difference lives on the `basis` axis, which
already records it (`basis='adopted'`), and is policed by `verify-budget-axes.mjs`,
not by the scope seam detector.

⚠ The remaining 17 seams were triaged the same day and **every one is by design**:
6 are Ruling 9 source-coverage (SCO has no FY2025 for Long Beach / Anaheim /
Bakersfield), 6 are `pre-GASB-34 combined` CAFR rows for CT / WI / MA FY2001,
3 are the two documented NASBO ACFR-gap fallbacks (KY FY2023, NV FY2024 — see
`scripts/loadStateGF.mjs`, which names them), and 2 are Cambridge FY2025→2026,
where revenue equals operating to the dollar and no FY2026 workbook exists.

## Task 13 — the session-8 local ACFR families, and the hole they revealed (2026-10-09)

Issue #234. **120 rows carried a `general_fund` that no registry entry claimed.**
They were written at load time by the session-8 extractors, which do not use the
classifier's write path — so the registry's stated guarantee, that an unevidenced
claim is *structurally incapable* of reaching the database, held for 276,278 rows
and silently not for these.

**The scopes were right. The evidence was missing.** Adding these four entries
moves no row: `general_fund` stayed at 77,912 across the write. What changes is
that a reader can now check the claim, and a harness can now fail on it.

### 13.0 How each entity-year was reconciled

For every family, the General Fund column **and** the Total Governmental column
were read off the **same printed page**.

⚠ This is the only reading that answers the question. The $0 tie gate cannot:
components summing to their own column's total is equally true of the wrong
column, which is why `reference_acfr_gf_extractor_howto` lists wrong-column reads
among the failure modes that produce a tree tying at $0.

### 13.1 `ms-local-acfr-gf` — 40 rows, 2 entities

**City of Biloxi FY2022 ACFR p.32**, governmental funds:

| | General | Gen. Capital | Debt Svc | 4th | **Total Governmental** |
|---|---:|---:|---:|---:|---:|
| Total revenues | **72,024,503** | 24,246,749 | 8,274,927 | 1,518,432 | 106,064,611 |
| Total expenditures | **67,650,414** | 12,209,684 | 8,684,586 | 1,536,484 | 90,081,168 |

Stored: 72,024,503 / 67,650,414 — the General column. The four columns sum to the
printed Total Governmental **exactly** (72,024,503 + 24,246,749 + 8,274,927 +
1,518,432 = 106,064,611), which is what identifies the columns rather than
assuming left-to-right order. Total Governmental is 47% larger than what we store.

**Harrison County MS FY2023 ACFR p.25**: General **79,426,573 / 74,896,057**
(stored), against Total Governmental 143,166,966 / 144,753,649, past Road,
Hurricane Zeta, American Rescue Plan and Other Governmental columns.

### 13.2 `ky-lfucg-acfr-gf` — 20 rows, 1 entity

**Lexington-Fayette Urban County Government FY2024 ACFR p.60**: General
**492,988,023 / 479,514,093** (stored), against Total Governmental 640,717,123 /
657,534,383, past Urban Services and Federal and State Grants. 30% and 37% larger.

### 13.3 `nd-local-acfr-gf` — 34 rows, 2 entities

**City of Grand Forks FY2024 ACFR p.46**: General **51,508,950 / 48,652,113**
(stored), against Total Governmental 108,345,392 / 105,247,924 — past Debt Service
Special Assessments and two Capital Project columns.

**Grand Forks County FY2024 ACFR p.13**: General **27,210,456 / 28,559,580**
(stored), against Total Governmental 50,985,519 / 77,822,217, past Jail Expansion
and Special Revenue.

### 13.4 `sd-local-acfr-gf` — 26 rows, 2 entities, and one $3.17

**City of Aberdeen FY2024 ACFR pp.26-27**: General Fund **30,485,309 / 26,080,034**
(stored), against Total Governmental 51,403,559 / 57,335,865, past Park and
Recreation, Airport and Special Sales Tax.

**Brown County SD FY2024 ACFR pp.18-21** is the OCBOA filer and **prints cents**:

```
Total Revenues      22,577,328.55   7,868,344.17   960,737.23   1,467,027.96   32,873,437.91
Total Expenditures  18,313,778.17  11,616,398.69   903,956.85   1,854,228.84   32,688,362.55
                    ^ General                                                  ^ Total Governmental
```

Stored revenue 22,577,329 is the correct rounding of 22,577,328.55.

⚠ **Stored expenditure is 18,313,775 — $3.17 short of the printed 18,313,778.17.**
Recorded, not rounded away. The column identification is not in doubt: the four
columns tie to the printed total exactly (18,313,778.17 + 11,616,398.69 +
903,956.85 + 1,854,228.84 = 32,688,362.55), and Total Governmental is 78% larger
than the stored figure, so the **scope conclusion stands on its own**. The $3.17
is a separate question — `decimal_money=True` runs the pipeline in exact cents
while the row stores whole dollars, and the library's own contract says the
emitted total is the COMPONENT SUM, never the printed total — and is filed
separately rather than treated as evidence about fund scope.

⚠ The exact-string search for `18,313,775` found nothing in any of the four Brown
County PDFs, which looked at first like the figure being untraceable to its cited
document. It was a cents problem, not a provenance problem. **A failed string
search is a question, not a finding.**

### 13.5 The gate that could not see this

`checkPartition` balances `claimed + unknown = total`. That identity holds whether
or not a **classified** row was claimed by anyone, so these 120 rows were invisible
to it — and to `verify-fund-scope.mjs`, which asked only whether every row had a
legal value.

`auditClassified()` now asks the missing question, and `verify-fund-scope.mjs`
fails on it. Two findings, kept separate because they mean different things:

* **unclaimed** — a classified row no entry matches. Its scope rests on nothing a
  reader can check. (#234's shape.)
* **mismatched** — an entry claims the source but for a *different* scope than the
  table holds: a stale stamp, the registry corrected and the table never re-run.

Rows at `unknown` are never reported; an honest unknown is the point of the bucket.

⚠ Proven by removing `ky-lfucg-acfr-gf` from the registry and re-running: the gate
reports exactly 20 rows and names them. A gate nobody has watched fail is not
known to work.

---

## Task 14 — Alaska's first local government (2026-10-27)

### 14.1 `ak-local-acfr-gf` — 26 rows, 1 entity

**Municipality of Anchorage, FY2012–FY2024, 13 entity-years × 2 datasets = 26 rows.**

A NEW family, not an extension. Alaska already had a `state-acfr-gf` member (the
AK state node, FY2006–2025), but that is a different document, a different
fiscal calendar (**July–June** vs Anchorage's **calendar year**) and a different
units convention (**thousands** vs whole dollars). Extending the state family
would have claimed both under one reconciliation that covers only one of them.

Pattern anchored to the single entity name, like `co-local-acfr-gf` and
`tx-local-acfr-gf`: a bare `/ACFR — General Fund/` claims ~1,850 rows across
families nobody has reconciled, and a future Alaska ACFR load must land
`unknown` until it is evidenced.

### 14.2 How each entity-year was reconciled

Three probes spanning the series, read by `scripts/acfrPrintedTotal.py` —
pdfplumber glyph coordinates, sharing no code or strategy with `acfrGF.py`. As
with the other ACFR families, the probe is not a second *reporter*; it
establishes **which column** of the statement the stored figure is, which is the
question that decides scope.

| FY | page | GF revenue | GF expenditure | stored |
|---|---|---|---|---|
| 2024 | 25 (Exhibit B-3) | 803,259,435 | 802,933,870 | exact |
| 2017 | 42 | 678,095,376 | 704,909,042 | exact |
| 2012 | 43–44 | 644,166,584 | 648,356,553 | exact |

Column sums, both sides, every probe:

* FY2024 — `803,259,435 + 38,362,806 + 1,879,859 + 127,780,750 = 971,282,850`
  and `802,933,870 + 959,448 + 36,399,930 + 137,122,558 = 977,415,806`.
* FY2012 — `644,166,584 + 16,380,783 + 18,907,279 + 108,340,412 = 787,795,058`
  and `648,356,553 + 705,720 + 51,310,266 + 111,236,818 = 811,609,357`.

### 14.3 Candidate scopes rejected

`total_governmental` is off by **17.3%/17.9%** (FY2024), **17.0%/25.0%**
(FY2017) and **18.2%/20.1%** (FY2012).

`all_funds` is further still: the governmental-funds statement contains no
proprietary fund, and Anchorage's enterprise operations are reported separately
in Exhibit C-2 — FY2024 operating revenues of 71,550,516 (Water), 68,766,088
(Wastewater), 15,848,265 (Port) and 30,401,618 (Solid Waste Disposal),
**186,566,487 in all**, none of it inside the stored figure.

### 14.4 ⚠⚠ Two traps this reconciliation found

**The FY2012-era statement spans two pages and carries a prior-year summarized
column.** Page 44 prints Total Governmental `787,795,058` followed by
`726,283,136` — the **December 31, 2011 comparative, not a fund**. A reader
taking "the last number on the Total row" lands on the prior year. The loader
reads column 0 so it is unaffected, but any future total-governmental extraction
for Anchorage must not assume last-column-is-total.

**Anchorage's GF is an unusually large share of total governmental (≈82%)**
against ≈50–74% for the Colorado and Texas families. That is not a sign the
wrong column was read: Anchorage is a **unified city-borough**, so its General
Fund carries borough-level services — notably **Education at 263,714,389 in
FY2024, a third of the fund**. The share is a property of the government, not of
the reading. Recorded here because a future reviewer comparing families would
otherwise reasonably suspect the column.

### 14.5 `ak-local-acfr-gf` grows to 139 — Alaska's six largest boroughs (2026-10-28)

The family opened by the Municipality of Anchorage now also covers:

| entity | type | rows | window |
|---|---|---|---|
| Matanuska-Susitna Borough | `county` | 16 | FY2016–2025 less FY2022/23 |
| Fairbanks North Star Borough | `county` | 17 | FY2016–2025 less FY2019, less FY2018 revenue |
| Kenai Peninsula Borough | `county` | 20 | FY2016–2025 |
| City and Borough of Juneau | `city` | 20 | FY2016–2025 |
| Ketchikan Gateway Borough | `county` | 20 | FY2016–2025 |
| Kodiak Island Borough | `county` | 20 | FY2016–2025 |

26 (Anchorage) + 113 = **139**.

An Alaska borough is a census SUMLEV 050 **county-equivalent**, so it is typed
`county` — never `borough`, which in TT means the 949 Pennsylvania boroughs, a
city-like unit *beneath* a county. Juneau is a consolidated city-borough and is
`city`, proved the same way Anchorage was: its population is identical at
SUMLEV 050, 162 and 157 (31,572). Sitka and Wrangell behave the same way and
are not loaded here.

#### 14.5.1 The probes

Five FY2024 probes through `scripts/acfrPrintedTotal.py` — pdfplumber glyph
coordinates, no code shared with the loader — every one matching the stored
figures exactly:

| entity | page | GF revenue | GF expenditure | GF as % of total governmental |
|---|---|---|---|---|
| Matanuska-Susitna | 49 | 173,948,193 | 123,631,412 | ≈69% |
| Kenai Peninsula | 45 | 106,379,141 | 85,727,138 | 64.3% / 56.5% |
| Juneau | 42 | 87,688,723 | 127,125,075 | — |
| Ketchikan Gateway | 67 | 19,339,832 | 17,023,312 | 40.5% / 36.0% |
| Kodiak Island | 42 | 10,463,649 | 6,724,526 | 27.6% / 21.1% |

The **spread** is what makes the discriminator convincing: a reading that had
taken the total column would be wrong by between 1.4x and 4.7x depending on the
borough, never by a margin.

#### 14.5.2 ⚠ Three things a later reader will otherwise re-discover

**Juneau's General Fund spends more than it receives** — 127,125,075 against
87,688,723 in FY2024 — because its Sales Tax special revenue fund transfers in.
A real transfer, visible in the printed Excess and Other Financing Sources
rows, not a sign the wrong column was read.

**Every borough prints a prior-year summarized column last.** Kodiak FY2024
prints Total Governmental 37,921,546 followed by 33,303,016, the FY2023
comparative. A total-governmental extraction must not assume
last-column-is-total — the same trap as the Anchorage FY2012 era.

**Fairbanks is not among the oracle probes.** It prints `Revenues total` /
`Expenditures total` — the words reversed — which `acfrPrintedTotal.py` does not
recognise. Its scope rests on the same statement structure as its five siblings;
its $1–$2 rounding deltas were each verified against the borough's own printed
`Excess (deficiency)` row, which sides with the component sum rather than with
the printed total.

#### 14.5.3 Seven declared gaps, none written as $0

All 60 borough documents downloaded from the Federal Audit Clearinghouse and
passed every fetch guard, so these are extraction failures in the documents, not
missing files:

* **Mat-Su FY2022 and FY2023** (both modes) — `pdftotext -table` cannot resolve
  the column grid, so every row whose General Fund cell is a dash takes the next
  fund's figure. ⚠ Checked against a second publisher: the borough's **own**
  matsugov.us copies carry the identical collapse, so the damage is in the
  document as issued.
* **Fairbanks FY2018 revenue** — the `Revenues` header line absorbs the first
  data row's value (`Revenues  $108,870,262`, with `Taxes` on the next line
  carrying nothing). The expenditure side of the same page loads.
* **Fairbanks FY2019** (both modes) — label and numeric columns occupy separate
  text blocks, so no single page yields a parseable statement, despite a dense
  1,250 chars/page text layer.

## Task 15 — the US federal family, unclassified since it was loaded (2026-12-16)

### 15.1 What was unclassified, and how it was found

Every federal budget this repo publishes — **153 rows, FY1976–FY2025 plus the
1976 Transition Quarter** — carries `unknown` on `fund_scope`, `basis` and
`audit_grade`. Not a gap anybody chose: the family was loaded across phases 44
and 49, before the axis registries covered it, and `provenanceDebtBaseline.json`
has carried it as accepted debt ever since.

It surfaced because the gate did its job. Loading FY2026 (Treasury publishes a
closed federal year months before OMB does — see the comparability note in
`data/federal-comparability.json`) was refused at the RPC:

```
unregistered source family: US Federal Receipts by Source FY2026 (MTS Table 9)
(unmatched: audit_grade, basis, fund_scope). Nothing was written.
```

The debt may not GROW. So the family gets classified, or the newest federal year
cannot be published at all.

### 15.2 The family is eight name shapes and one pattern

Measured against the live table, grouped by `data_source`:

| name shape | years | rows |
|---|---|---|
| `US Federal Outlays by Function FY#### (OMB Public Budget Database)` | 1976–2025 | 50 |
| `US Federal Outlays by Agency FY#### (OMB Public Budget Database)` | 1976–2024 | 49 |
| `US Federal Receipts by Source FY#### (OMB Historical Table 2.1)` | 1976–2024 | 49 |
| `US Federal Outlays by Agency FY2025 (MTS Table 5)` | 2025 | 1 |
| `US Federal Receipts by Source FY2025 (MTS Table 9)` | 2025 | 1 |
| the three `… Transition Quarter (Jul–Sep 1976) …` variants | TQ | 3 |

**153 in all**, which is the figure `sourceUrlCoverage.mjs` independently
records for the same family (50 + 49 + 49 + 1 + 1 + 1 + 1 + 1).

### 15.3 `all_funds` — measured, not assumed

The deciding question is whether the published federal total is a
*governmental-funds* view or everything. The statement answers it itself.
**MTS Table 4 prints On-Budget and Off-Budget as subtotals of Total Receipts**,
FY2026 fiscal-year-to-date, net of refunds:

```
Total -- Receipts     5,403,326,758,960.81
Total -- On-Budget    4,061,842,938,507.58
Total -- Off-Budget   1,341,483,820,453.23
on + off              5,403,326,758,960.81
difference                            -0.00
```

Off-budget is the **Social Security trust funds and the Postal Service**, and it
is **24.8% of the figure this repo publishes**. A `total_governmental` label
would be telling a reader that a quarter of the money is not there.

`governmental_operating` and `general_fund` are further off still: the federal
unified budget has no general-fund-only presentation in either source, and the
figure consolidates trust funds with annually appropriated accounts.

⚠ `all_funds` is the best honest fit, NOT a literal claim that nothing is
excluded. The unified budget leaves out the government-sponsored enterprises
(Fannie Mae, Freddie Mac) and the Federal Reserve System. The vocabulary has
five values and none of them says "unified budget"; of the five, `all_funds` is
the only one that does not actively mislead about the trust funds, which are a
quarter of the total. Recorded here so a future reader knows the limit of the
claim rather than discovering it.

### 15.4 `actual` — all 153 rows, with the estimate years structurally excluded

Both publishers carry estimate years in the same files as actuals, so this
needed checking rather than assuming:

* **OMB Public Budget Database** — `outlays_fy2027.xlsx` has one column per
  year from 1962 through 2031. `loadFederalFunctions.js` enforces
  `--fy must be an integer 1962–2025` **in code**, and refuses FY2026 outright
  (verified by running it). The estimate columns are unreachable by the loader.
* **OMB Historical Table 2.1** — titled on the landing page
  `Receipts by Source: 1934–2031`, same shape, same bound.
* **MTS** — a statement of what was actually received and paid in a closed
  period. It has no estimate column at all.

### 15.5 `self_reported_unaudited` — the audited federal document is a different one

Neither source carries an independent auditor's opinion. The MTS is Treasury's
own operating statement; the OMB files are the Executive Office of the
President's own budget records.

⚠ The federal government **does** publish audited consolidated financial
statements — the *Financial Report of the U.S. Government*, audited by GAO —
and this repo does not load it. The two are not interchangeable: the Financial
Report is accrual-based and reports a different bottom line from the unified
budget's cash-based deficit. Grading these rows on the existence of that
document would attach an audit opinion to figures the opinion was never about.

`compiled_from_audited` is likewise wrong: nothing here is derived from an
audited statement. `self_reported_unaudited` describes exactly what these are —
the government's own report of its own receipts and outlays, unaudited.

### 15.6 What this changes

153 published rows move off `unknown` on three axes. No figure changes: this is
a provenance classification, not a re-load, and `total_budget` is untouched
throughout. The rows become comparable (`isComparableScope` excludes only
`unknown`), which is the point — a federal row could not previously be placed
beside a state or city row at all.

⚠ And it unblocks FY2026, which is the reason it was done now rather than
whenever the debt came up in its own right. That ordering is recorded honestly:
the classification is correct on its own evidence, but it was not volunteered.

## Task 16 — Wisconsin DOR CMREB, the last red entry on the ratchet (2026-12-16)

### 16.1 What was unclassified, and how it was found

**19,212 rows — the whole state of Wisconsin — carried `unknown` on all five
axes** (`fund_scope`, `basis`, `audit_grade`, `accounting_basis`,
`transcription`) from the day they were loaded. 1,928 governments: 190 cities,
417 villages, 1,249 towns and 72 counties, each across CY2020–CY2024 on both
the revenue and operating lenses.

Unlike Task 15 this was not surfaced by a refused write. It was simply the last
red entry left on `npm run verify:provenance` after #493 paid the federal debt:

```
❌ WORSE  Wisconsin DOR County and Municipal Revenues and Expenditures
          (unaudited MFR): unregistered 20 → 19,212
```

The `20 → 19,212` is the #440/#441 statewide load landing in a family whose
baseline predates it. #493 deliberately left it rather than absorb it with
`--set-baseline`, which "RECORDS WHATEVER IS THERE" by its own warning.

⭐ **It was cleaner than the federal job in one respect and worse in another.**
Cleaner: no citation debt. All 19,212 rows already carried a `source_url` (five
distinct URLs, one per calendar year, three of them `web.archive.org` captures
of DOR's own file), so `budgets_graded_rows_need_a_source_url` — the CHECK
constraint that forced a citation pay-down into #493 — was already satisfied.
Worse: it is the largest single-string family in the table, and its loader was
on the `EXEMPT` list in `tests/syncCityBudgetAxisKey.test.mjs`, so classifying
it could not be done without also fixing the loader (§16.7).

### 16.2 The family is one string, measured not assumed

Measured read-only in the live table 2026-12-16, **before anything was
written**, in house style:

| entry | rows | DISTINCT ids | strings | entities |
|---|---|---|---|---|
| `wi-dor-cmreb` | 19,212 | 19,212 | 1 | 1,928 |

* `data_source LIKE 'Wisconsin%'` returns that one string and nothing else.
* Per year: CY2020 3,842 · CY2021 3,842 · CY2022 3,846 · CY2023 3,840 ·
  CY2024 3,842. ⚠ **Not identical, and that is correct** — village and town
  counts move between years as towns incorporate (412 villages CY2020 → 417
  CY2024), which is why the roster is built as a UNION across years.
* `dataset_type`: 9,606 revenue + 9,606 operating. Every year is even, because
  a government publishes both lenses or neither.
* `fiscal_year_start_month` = 1 on all 19,212, consistent with a calendar year.
* 19,212 of 19,212 cited.

So the pattern is **anchored and exact**, not a prefix:

```js
/^Wisconsin DOR County and Municipal Revenues and Expenditures \(unaudited MFR\)$/
```

⚠ `tests/wiDorFamily.test.mjs` imports `DATA_SOURCE_NAME` from the loader and
asserts the pattern matches it. An edit to either side would otherwise silently
unregister 19,212 rows; now it breaks a test first.

### 16.3 `total_governmental` — the publisher says it in one sentence

The deciding question was whether the published figure is a governmental-funds
view or everything. **Bulletin No. 124 §II "Data Details" answers it outright**,
and the two clauses under it fix both edges of the claim:

> "Line data for each county and municipality are the amounts in the
> governmental fund types"
> » "Contains the activities of the capital project and special assessment funds"
> » "Does not include county enterprises"

The form instructions name the member funds, so this is not read off the
bulletin's shorthand. Form C/CT §IV.A and Form A §IV.A list the governmental
fund types as **General, Special Revenue, Debt Service, Capital Projects** (plus
Expendable Trust), against §IV.B's proprietary types — **Enterprise, Internal
Service, Non-expendable Trust**. And the form's own total line, identical in
both documents, says which group it sums:

> "117-40000 – Total Revenues and Other Financing Sources **This is the sum of
> all governmental fund types and expendable trust funds** revenues and other
> financing sources"

⛔ **That rules out `governmental_operating`.** That value was added to this
vocabulary for the Virginia APA shape, where capital projects (Exhibit D) and
debt service (Exhibit E) are reported separately and *excluded*. Wisconsin is
the opposite on both counts: capital projects are named as included, and the
workbook's subtotal chain puts debt service inside the published total
(`Sub-total Operation and Capital Expenditure` + `Total Debt Service` =
`Sub-total Expenditure`).

**And the workbook proves the exclusion arithmetically**, which is the part a
sentence cannot settle. Measured across CMREB2020 and CMREB2024, all four
sheets, 1,921 and 1,921 governments:

| check | result |
|---|---|
| `Subtotal-General Revenues` + `Other Financing Sources` = `Total Revenue and OFS` | 0 failures |
| `Sub-total Operation and Capital Expenditure` + `Total Debt Service` = `Sub-total Expenditure` | 0 failures |
| would the total ALSO tie if `Propriety Funds` were included? | **0 of 1,921** |

The trailing `Propriety Funds - Revenues` / `- Expenses` columns sit outside
both totals, and they are not a rounding detail. CY2024, proprietary as a share
of the governmental total: **cities 40.9% · villages 35.7% · counties 24.4% ·
towns 3.0%**. (Towns are low because Form CT exists for "towns with no
proprietary funds".) That spread is the whole difference between
`total_governmental` and `all_funds` here.

⭐ **This is the mirror image of Task 15.** The federal family is `all_funds`
because MTS Table 4's on-budget and off-budget subtotals *tie* to the published
total. Wisconsin is `total_governmental` because adding the proprietary columns
*breaks* the tie, on every row of every sheet in both bookend years.

### 16.4 ⚠ The three limits of the `total_governmental` claim

None of these is reachable from the data, and none of them changes the value —
but recording them is the difference between a classification and a guess.

1. **Expendable trust funds ride along.** The form's total is "the sum of all
   governmental fund types *and expendable trust funds*", and expendable trusts
   are fiduciary under GASB 34, not governmental. A strict governmental-funds
   total would differ by whatever sits in them; the bulletin does not break them
   out, so the size of that is not measurable from this source.
2. **Two proprietary items are folded in by the publisher.** Bulletin §II:
   "General property taxes collected for proprietary fund types and the
   activities of the county highway department internal service fund — are part
   of the governmental fund type data in this bulletin." So the scope is
   over-inclusive in two named, bounded ways.
3. **The boundary is each government's own.** Filers "must report activities in
   the same fund types that they are reported on the general purpose financial
   statements", and the bulletin warns the treatment varies: "some municipal and
   county officials treat these activities as proprietary fund types. Others may
   treat these activities as part of their governmental fund types." The
   bulletin publishes the proprietary columns *precisely* to flag this — "to
   alert you" are its words.

`total_governmental` is the best honest fit of the five values available, and
the only one that does not actively mislead. It is not a claim of a clean GASB
boundary.

### 16.5 `basis = actual` — checked, not assumed

Neither 2025 instruction PDF has a budget, estimate or adopted column anywhere.
"budget" occurs in the Form C/CT instructions exactly once, inside the General
Government activity definition ("Accounting – all costs of financial
recordkeeping, timekeeping, payroll preparation, **budget preparation**"), and
never as a column heading.

What the MFR reports is a **closed calendar year**:

* fund balances run from "the governmental fund types (general, special revenue,
  debt service, capital projects), and the expendable trust funds **as of
  January 1**" to the same figures "**as of December 31**";
* the opening line "auto-fills from prior year Line 151-34000";
* filing is due the **following** year — March 31 at 2,500 population or less,
  May 1 otherwise, extended to May 15.

A document filed after the year it reports, whose opening balance is last year's
closing balance, is an actual. All 19,212 live rows already carry
`fiscal_year_start_month = 1`, which is consistent and was not changed here.

### 16.6 `audit_grade = self_reported_unaudited` — the publisher disclaims it verbatim

Bulletin No. 124 §II:

> "CMRE data is unaudited - DOR prepared and released the data per state law
> (sec.73.10(2) Wis. Stats.)."

That meets this value's definition twice over — "a state agency compiled entity
self-reports, **or** disclaims audit". DOR does both; §I adds that where a
filing never arrives, "we requested an independent accounting firm to compile
the report using the municipality's records" — compiled, still not audited.

⚠ **A minority of filers do owe an opinion, and the bulletin does not mark
them.** The 2025 instructions require that "Municipalities of over 25,000 in
population are also required to provide an auditor's opinion on whether the
information submitted on the report is fairly stated in all material respects in
relation to the municipality's audited financial statements." Measured on
CMREB2024's own Population column: **81 of 1,921 governments** are over that
threshold — 46 counties, 32 cities, 3 villages, **4.2%** of the fleet.

⛔ **That does not make those rows `compiled_from_audited`**, for the Task 15
reason: this repo does not load those opinions, the bulletin does not say which
published rows carry one, and a filer who cannot obtain one by May 15 "must file
an unaudited report by May 15, and then submit an amended MFR and auditor's
opinion by July 31" — so the threshold names who *owes* an opinion, not whose
published figures carry one. The family takes the floor that is true of all
19,212 rows.

### 16.7 ⛔⛔ The loader had to change in the same commit, or stamping would duplicate 19,212 rows

`treasury_sync_city_budget` keys on
`(municipality_id, fiscal_year, dataset_type, fund_scope, basis)`, and both axis
params **default to `'unknown'`**. `loadWICMREB.js` passed neither — correct
while the family sat wholly at `unknown`/`unknown`, which is exactly why it was
on the `EXEMPT` list in `tests/syncCityBudgetAxisKey.test.mjs`.

The moment the stampers move these rows to `total_governmental`/`actual`, a
loader passing nothing asks for the unknown/unknown row, finds none, takes the
INSERT branch and returns `status: success` — **a second copy of all 19,212
rows**, with nothing going red.

⚠ **This is not hypothetical and it is the reason the loader moves in the same
change as the registry entry.** `loadVAComparativeReport.js` sat in `EXEMPT`
while #320 stamped its family; from that merge it was a duplicate-generator, and
nothing failed, because the merge touched neither the list nor the loader. That
gap was found by a human re-reading a comment, which is not a control.

So: the loader now passes `p_fund_scope` and `p_basis`, **read from
`WI_DOR_CMREB_FAMILY` rather than typed**, so "pass exactly what the family's
rows carry" cannot drift from what the registries claim; and the entry moves
from `EXEMPT` to `REQUIRED`.

⚠ **The ordering this leaves, stated plainly.** Between this PR merging and the
stampers running, `main` has a loader that passes the pair while production
still holds `unknown`/`unknown` — which would duplicate in the *other*
direction. `loadWICMREB.js` is a hand-run script on no cron, and the window
closes as soon as step 4 below runs. It is called out here rather than papered
over.

### 16.8 ⚠ `accounting_basis` stays `unknown`, and that is a finding

Not an oversight, and not the "neither was named by the gate" shrug of Task 15.
**One `data_source` string covers two different answers**, and the registries
classify by that string.

* **Counties** (Form A §IV) are flat: "Revenues and expenditures of governmental
  funds are recognized using the **modified accrual basis of accounting**", and
  §VIII is headed "All Governmental Fund Types And Expendable Trust Funds
  **Modified Accrual Basis**".
* **Cities, villages and towns** (Form C/CT §III) choose: "the preparer must
  first determine if the local financial records are kept on **cash basis or on
  modified accrual basis**". The form is built for both — §IX "Financial Report
  Reconciliation **Cash Basis** of Accounting" sits beside §X "Statement of
  Change in Fund Balance – **Modified Accrual Basis**", and §VII's tax roll
  reconciliation is required of "any municipality that maintains its records on
  a cash basis of accounting".

So the basis is uniform for **72** governments and per-filer for the other
**1,856**, and neither the bulletin nor the workbook records which municipality
chose which. ⛔ Registering any single value here would dress "nobody could
tell" as a classification somebody made — the same reason Nebraska's 1,116
waiver rows stay `unknown`. Fixing it properly means splitting the family or
classifying per entity, not picking a value. `transcription` is likewise not
classified here.

### 16.10 ⚠ Reporting entity: UNKNOWN, and probed rather than skipped

`total_governmental` entries must say something about the reporting-entity
boundary — `tests/fundScope.test.mjs` asserts every one of them does. For
Wisconsin the honest answer is that nothing establishes it:

* Neither 2025 instruction PDF uses the words "component unit", "blended",
  "discretely presented" or "reporting entity" anywhere.
* The only boundary rule given is that filers "must report activities in the
  same fund types that they are reported on the general purpose financial
  statements" — which defers to each filer's own GPFS and settles nothing about
  which *units* are inside it.
* The one related line points outward: payments in lieu of taxes received
  **from** "a public housing authority" are a revenue line, so that authority is
  outside the filer at least for that purpose.

### 16.9 Verification order

Per the 2026-12-16 decision that **production writes wait for the merge**, this
reconciliation and the code land first and nothing has been written:

1. ✅ Reconcile and record (this section, the registries, both expectation
   tables, the tests).
2. ✅ Open the PR. **Production is untouched; all 19,212 rows are still
   `unknown` on all five axes.**
3. ⬜ Merge.
4. ⬜ Then: sync the registry mirror, run `stampBudgetAxes.mjs` and
   `stampAuditGrade.mjs` with `--source` **exact** (never `--like '%Municipal%'`,
   which also sweeps ~70,000 PA DCED rows), re-run `classifyFundScope`, and
   verify by **reading the five columns back**, not from a script's success line.
5. ⬜ Then re-run `npm run verify:provenance` and remove the paid entry from
   `provenanceDebtBaseline.json` — removed, never lowered, and never
   `--set-baseline`.
