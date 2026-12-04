# Nebraska FY2012+ — getting figures out of the audit PDFs

**Status: the FY2011 VALIDATOR IS BUILT AND MEASURED. The FY2012 loader is NOT.**
Recon written 2026-12-04. Extractor built and scored the same day (step 3 below).

---

## Why this exists

The Nebraska APA's Audit (Actual) Data Query publishes figures for
**FY2001–FY2011 only**. From FY2012 every financial cell is `*`, and the numbers
live exclusively inside the per-entity PDFs the query links. TT therefore holds
23,050 Nebraska rows that all stop in 2011, and **nothing in the query will ever
produce a current Nebraska figure.** Closing that gap means reading the PDFs.

⚠ Read `scripts/lib/neApaExport.mjs`'s header first. The six traps it documents
are about the *query*, but TRAP 3 (`*` is suppression, never zero) and TRAP 6
(an all-zero row is a non-filing) are the shape of this source generally, and
both will reappear here.

---

## ⭐⭐⭐ THE RESULT, MEASURED 2026-12-04 ON ALL 93 COUNTIES, TWICE

`scripts/lib/neAuditStatement.mjs` reads a county audit PDF **blind** — it is
given a path and a fiscal year, never an expected figure — and
`scripts/validateNeApaExtraction.mjs` compares afterwards against the 93
known-good rows the query already published.

| | FY2011 (rules tuned here) | **FY2010 (HELD OUT)** |
|---|---|---|
| Documents fetched | 93 (93 × HTTP 200) | 93 (93 × HTTP 200) |
| Machine-readable | 75 (81%) | **24 (26%)** |
| Produced a figure | 60 | 22 |
| **Reproduce both totals exactly** | **46 (49%)** | 19 (20%) |
| Precision at the `OK` gate | 93.5% (43/46) | **95.0% (19/20)** |
| Precision at the `netChangeTies` gate | **100% (16/16)** | **100% (8/8)** |

⭐⭐ **PRECISION DOES NOT DEGRADE ON A YEAR THE RULES NEVER SAW** — 95.0% against
93.5%. The rules were developed against FY2011 answers, so FY2011's numbers
flatter themselves; FY2010 is the number to quote, and it holds. The extractor
is not overfitted.

⚠⚠ **COVERAGE IS GOVERNED BY THE TEXT LAYER, NOT BY THE RULES.** FY2011 is 81%
machine-readable and FY2010 is 26% — same counties, same firms, one year apart.
Of the documents that *are* readable the hit rate is steady (61% and 79%), so a
year's yield is decided almost entirely by how many of its PDFs were scanned.
⭐ This is good news for FY2012+: the corpus probe measured counties at **92%
(FY2023) and 83% (FY2025)** readable, i.e. nearer FY2011 than FY2010.

### ⭐⭐⭐ THE FINDING THAT CHANGES THE LOADER

**`TOTAL RECEIPTS` IS NOT THE APA'S REVENUE FIGURE.**

    APA "Total Revenue/Receipts" = statement TOTAL RECEIPTS
                                 + TOTAL OTHER FINANCING SOURCES (USES)
    APA "Expenditures"           = statement TOTAL DISBURSEMENTS

Found by the shape of the failures: nine counties read the right statement and
the right column, and still missed — with **disbursements and the beginning
balance exact on eight of them** and only receipts wrong. Every delta reconciles
to the cent against the other-financing line:

| County | Δ receipts | the line that explains it |
|---|---|---|
| Kearney | +9,898,959 | Total other financing sources (uses) |
| Stanton | +1,721,125 | Bond Proceeds (net of fees) |
| **Dundy** | **−1,671,400** | **Passed Through to Component Unit** |
| Jefferson | +4,814,063 | Total Other Financing Sources (Uses) |
| Saline | +358,000 | Bond/note proceeds |
| Chase | +121,818 | Component Unit |

It is also forced by the APA's own identity, `Revenue − Expenditures = Change in
Fund Balance`, which holds on all 6,868 query columns (neApaExport.mjs TRAP 5)
and can only hold if its Revenue carries other financing.

⚠⚠ So an extractor that published `TOTAL RECEIPTS` would be **reading the
document correctly and still producing a series that does not continue the
FY2001–FY2011 one.** Adding other financing moved gate precision from 82% to
93.5% on FY2011.

⚠ Dundy is the one that survives: it prints no "Total Other Financing Sources"
subtotal, so the line is missed, the `netChangeTies` check cannot run, and the
figure is wrong by exactly that pass-through. **That null is the signal** — it
is why `netChangeTies` is the 100%-precision gate.

### ⭐⭐ WHAT EACH GATE WOULD PUBLISH (FY2010, held out)

| Gate | Publishes | Correct | Precision |
|---|---|---|---|
| any figure produced | 22 | 19 | 86.4% |
| `ranCount>=2, none failed` | 20 | 19 | 95.0% |
| `columnsAgree` | 21 | 19 | 90.5% |
| **`netChangeTies`** | **8** | **8** | **100%** |

In FY2012 nothing can be compared, so the only decision available is **which
self-checks to demand**. Precision is bought with coverage and this is the
exchange rate. ⚠ A 100%-precision gate exists, and it publishes 9% of counties.

---

## ⛔⛔ What makes this hard, measured

### 1. The host rate-limits at the CONNECTION level — SETTLED

13 of 14 rapid sequential requests failed with **HTTP 000 — curl could not
connect at all**, not 404. An unpaced crawler measures the rate limiter, not the
corpus, and reports every document as missing; that cost one wrong measurement
("0 of 14 machine-readable", pure artefact).

⭐⭐ **SETTLED 2026-12-04: 186 of 186 documents returned HTTP 200 at a 4-second
delay** (93 FY2011 + 93 FY2010), on top of the 84-document probe. Pacing is no
longer an open question. `scripts/fetchNeAuditPdfs.sh` is the paced, resumable,
read-only fetcher; it records the HTTP code separately from any verdict and
deletes a short or non-200 body so a re-run retries it.

### 2. The corpus is heterogeneous, and counties are NOT the easy subset

| Year | `/Audits_Filed/` (private firms) | `/APA_Reports/` (APA's own) |
|---|---|---|
| Counties FY2023 | 70 of 93 | 23 |
| Counties FY2025 | 82 of 93 | 11 |
| Cities FY2023 | 528 of 528 | 0 |

⭐⭐ **AND IT SHOWS IN THE RESULT.** FY2011: APA-produced reports **13/14 (93%)**
exact; private firms **33/79 (42%)**. FY2010: 12/13 (92%) against 7/80 (9%). The
APA's own reports are a near-solved problem; the private firms are the work.

### 3. Text layers are mixed — MEASURED

⭐⭐ 84-document probe, paced at 4s, all HTTP 200:

| Bucket | n | TEXT | % |
|---|---|---|---|
| **Counties FY2023** | 12 | 11 | **92%** |
| **Counties FY2025** | 12 | 10 | **83%** |
| Cities FY2023 | 12 | 10 | 83% |
| Cities FY2013 | 12 | 6 | 50% |
| Cities FY2024 | 12 | 4 | 33% |
| Cities FY2016 | 12 | 2 | 17% |
| Cities FY2019 | 12 | 2 | 17% |
| **Overall** | **84** | **45** | **54%** |

Confirmed again at full census on counties: FY2011 81% readable, FY2010 26%.

⚠⚠ Acrobat Paper Capture produces a text layer on a *scan*, so `chars > 0` does
NOT mean the figures are extractable.

### 4. ⭐⭐ THE TOOL MATTERS MORE THAN THE DOCUMENT

Adams County FY2011, one PDF, two extractors:

* **Xpdf 4.00 `pdftotext -layout`** — columns DESYNCED from their labels.
  `19,593,363` lands on the line *above* `TOTAL RECEIPTS`.
* **Poppler 25.07 `pdftotext -layout`** — clean aligned table, label and all six
  columns on one line.

⚠⚠ **The Xpdf build is what sits first on PATH on this machine** (`/mingw64/bin`).
A reader that just calls `pdftotext` gets the bad one and concludes the document
is unusable. `resolvePdfToText` prefers poppler explicitly and **refuses to fall
back silently**; `NE_PDFTOTEXT` overrides it. This also means the earlier
"columns scrambled badly enough that only the totals could be trusted" note was
at least partly a tool artefact, not a property of the corpus.

### 5. Scale, storage and cost

FY2012–FY2025 is ~8,700 documents for cities and counties alone, roughly
10–20 GB. The two county years fetched so far are **1.1 GB in `cache/ne-fy2010/`
and `cache/ne-fy2011/`** (gitignored).

⚠ `feedback_api_cost_threshold`: **$0 spent.** `pdftotext` and the fetches are
free. OCR of the scanned remainder is the only part that could cost anything —
Tesseract is free, anything hosted is not, and 69 of 93 FY2010 counties are
scans, so price any hosted OCR against the full corpus before running it on more
than a handful.

---

## ⚠⚠ The four defects that produced a WRONG number while looking healthy

All four were found by running the reader over all 93 counties and checking the
answers. None would have been found from a fixture someone invented.

1. **A COMBINING statement of NONMAJOR funds wears the main statement's title.**
   Banner County FY2011 carries the real statement on page 9 ($2,233,006) and a
   combining schedule on page 25 whose "Total Nonmajor" column is $17,599. The
   subset is internally consistent, **so every arithmetic check passes on it**.
   Only the title separates them. ⚠ And the exclusion must test the TITLE only:
   testing the whole head block threw out 24 real statements whose *columns* are
   captioned "NonMajor Governmental Funds".
2. **The total column is not always last.** Boyd County's is mid-row, with a
   prior-year "(Memorandum Only) June 30, 2010" column to its right. "Last
   number on the row" returns a real total receipts figure **for the wrong
   year**.
3. **Captions mislead.** Banner heads its last two columns `Other/Governmental/
   Funds` and `Total/Governmental/Governmental`; the word "Total" sits at the top
   of its stack and centres nearer the *neighbouring* column's figures.
   ⭐⭐ **The row's own arithmetic names the column far better than any caption** —
   the total is the figure at the index where the running prefix sum meets it,
   and requiring the receipts and disbursements rows to agree on that position
   is the strongest witness available.
4. **A date parses as two numbers.** "FOR THE YEAR ENDED JUNE 30, 2011" made the
   body-detector land on the *title*, putting the caption block above the title
   and finding no columns at all. A money token is comma-grouped, carries a
   currency sign or decimal, or is a bare dash; `30` and `2011` are none.

⚠ Buffalo County FY2011 is a reminder that the document can simply be wrong: its
printed total is $25,187,184, its own columns sum to $25,167,164, and the APA
publishes $25,187,164. The column check refuses it, correctly.

---

## ⭐ What a figure has to tie to

FY2011 is the only year with BOTH a document and a known-correct figure, which
is why the milestone was **"extract FY2011 and reproduce what the query already
told us"**, never "extract FY2012". That milestone is now met and scored.

⚠ The APA's four-way revenue grouping is NOT the audit's line-item grouping —
Adams County's statement itemises Intergovernmental at 4,827,927 against the
query's 5,285,179. **Tie totals and fund balances, never categories.**

---

## Suggested order — where this stands

1. ✅ **Text-layer measurement DONE** — 54% overall, counties 83–92% recent.
2. ✅ **Counties chosen as the first slice** — confirmed by result: APA-produced
   reports 92–93% exact.
3. ✅ **Extractor built and validated against FY2011, then held out on FY2010.**
   `scripts/lib/neAuditStatement.mjs`, 22 tests over 4 real statement fixtures.
4. ⬜ **NOT STARTED — decide the gate, then run FY2012+.** The exchange rate is
   measured above. ⚠ Whatever is chosen, it must be a gate the document can
   satisfy on its own, because FY2012 has nothing to check against.
5. ⬜ **NOT STARTED — OCR for the scanned remainder.** 69 of 93 FY2010 counties
   and 18 of 93 FY2011. Free tools first; price anything hosted against ~8,700
   documents before running it on more than a handful.
6. ⬜ Register the family BEFORE anything writes — the RPC refuses an
   unregistered family outright and writes nothing.

## Things that will bite

* ⚠⚠ `treasury_sync_city_budget` is NOT source-safe — it overwrites an existing
  (muni, fy, dataset) row and keeps the stale `data_source`. The FY2012+ series
  must not silently overwrite the FY2001–2011 one. `loadNeApa.mjs`'s
  `findConflictingBudget` is the pattern.
* ⚠ `audit_grade` for the new family is plausibly `audited_ocboa` rather than
  `compiled_from_audited`, since the figure would be read from the audited
  statement directly. ⭐ But the grade is earned by reconciliation, not by the
  label — and these would be the first NE rows read from the audit itself.
* ⚠ Fiscal calendars are already evidenced in `loaderFiscalCalendars.mjs`
  (`neApaMonthFor`): counties and townships July, municipalities October,
  **Omaha January, Lincoln September**. Reuse it; do not re-derive.
* ⚠ Entity identity is solved — 1,075 governments seeded with
  `sourceEntityKey = NE-APA-<subtype>-<county>-<name>`, and `rosterEntryFor`
  maps an APA name to the TT name. Do not match by name.
* ⚠ 134 Nebraska governments have no geoid and 131 no population; that is
  correct, not a gap.

## How to re-run any of this

```sh
node scripts/neApaDocList.mjs 2011 > cache/ne-fy2011/doc-list.tsv
sh   scripts/fetchNeAuditPdfs.sh cache/ne-fy2011/doc-list.tsv cache/ne-fy2011/pdf 4
node scripts/validateNeApaExtraction.mjs --fy 2011 --json cache/ne-fy2011/results.json
```

⚠ The fetcher is resumable and never re-requests a file already on disk. Keep
the 4-second delay.

## Related

`scripts/lib/neAuditStatement.mjs` · `scripts/validateNeApaExtraction.mjs` ·
`scripts/fetchNeAuditPdfs.sh` · `scripts/neApaDocList.mjs` ·
`tests/neAuditStatement.test.mjs` · `scripts/lib/neApaExport.mjs` ·
auto-memory `project_nebraska_apa_next_state`, `reference_source_url_gate`,
`reference_acfr_gf_extractor_howto` (19 failure modes of the existing ACFR
extractor), `reference_acfr_shape_defects_tie_at_zero` (five defects that tied
and were wrong — defects 1 and 3 above are new members of that family).
