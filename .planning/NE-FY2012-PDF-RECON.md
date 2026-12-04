# Nebraska FY2012+ — getting figures out of the audit PDFs

**Status: RECON, NOT STARTED. Nothing here is built.**
Written 2026-12-04, at the end of the session that loaded FY2001–FY2011 (#446).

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

## ⛔⛔ What makes this hard, measured

### 1. The host rate-limits at the CONNECTION level

13 of 14 rapid sequential requests to `auditors.nebraska.gov` failed with
**HTTP 000 — curl could not connect at all**, not 404. The same URLs fetched
fine one at a time.

⚠⚠⚠ **This is the single most dangerous fact in this document.** An unpaced
crawler measures the rate limiter, not the corpus, and reports every document as
missing. It cost one wrong measurement in-session already: a "0 of 14
machine-readable" result that was pure artefact. **A connection failure is not a
dead document.** Any crawler must pace itself, record the HTTP code separately
from the verdict, and be resumable.

`scratchpad/probe-ne-pdfs.sh` from that session is a working paced probe
(4s delay, resumable, read-only, writes a TSV). It is throwaway but the shape is
right.

### 2. The corpus is heterogeneous, and counties are NOT the easy subset

I assumed counties would be uniform APA-produced reports. **They are not, and it
was checked:**

| Year | `/Audits_Filed/` (private firms) | `/APA_Reports/` (APA's own) |
|---|---|---|
| Counties FY2023 | 70 of 93 | 23 |
| Counties FY2025 | 82 of 93 | 11 |
| Cities FY2023 | 528 of 528 | 0 |

So the overwhelming majority of documents — counties included — are produced by
whatever firm the government hired. Expect no common layout.

⭐ The 11–23 `/APA_Reports/` counties per year ARE uniform and born-digital
(FY2011 Adams County: 47 pages, 90,231 chars, clean text layer). If a pilot is
wanted, that is the tractable slice — but it is ~15% of counties, not a route to
the state.

### 3. Text layers are mixed, and the rate is NOT yet reliably known

Confirmed individually (fetched one at a time, so these are real):

| Document | Creator | Pages | Chars | Verdict |
|---|---|---|---|---|
| Adams County FY2011 (`APA_Reports`) | Acrobat Distiller | 47 | 90,231 | **TEXT** |
| Alda FY2023 | Acrobat PDFMaker (Word) | 53 | 79,491 | **TEXT** |
| Shelton FY2023 | — | 53 | 84,428 | **TEXT** |
| Abie FY2023 | PFU ScanSnap iX1500 | 9 | 647 | **SCAN** |
| Ainsworth FY2011 | Canon iR5050 | — | 61 | **SCAN** |
| Adams Township B1112 | ScanSnap + Acrobat Paper Capture | 12 | 17,833 | **OCR'd scan** |

### ⭐⭐ MEASURED 2026-12-04: 84 documents, paced at 4s, ALL HTTP 200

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

⭐⭐ **84 of 84 returned HTTP 200 at a 4-second delay.** Zero connection
failures. That settles the pacing question: 4s is sufficient, and the earlier
"0 of 14 readable" result was entirely the rate limiter.

⭐⭐⭐ **THIS REVERSES THE ADVICE ABOVE, AND THE REVERSAL IS THE POINT.** Section
2 says counties are not the easy subset, and that is still true about
UNIFORMITY — most are produced by private firms, not the APA. But it is wrong
about READABILITY: counties are the MOST machine-readable slice in the corpus,
83–92% born-digital in recent years. Two different properties, and the one that
matters for extraction is the second.

⭐ So the tractable first slice is **counties, recent years**: 93 counties x 14
years = ~1,300 documents, ~90% readable, ~3 GB. Not the 8,700-document,
20 GB whole-corpus problem.

⚠ Cities swing hard and unexplained — 17% in FY2016/FY2019, 83% in FY2023, 33%
in FY2024. n=12 per bucket, so some of that is noise, but the FY2023/FY2024 gap
is large enough to re-sample before trusting either number.

Raw results: `scratchpad/pdf-probe.tsv`. Re-run `scratchpad/probe-ne-pdfs.sh`
to extend it; it skips what it already has and never re-fetches.

⚠⚠ Note the third category: Acrobat Paper Capture produces a text layer on a
*scan*, so `chars > 0` does NOT mean the figures are reliably extractable. The
township budget form read this way had its columns scrambled badly enough that
only the totals could be trusted.

### 4. Scale and storage

FY2012–FY2025 is 14 years × ~530 municipalities + 93 counties ≈ **8,700+
documents for cities and counties alone**, before townships and the other 22
subdivision types. At the 0.6–2.3 MB observed, that is **roughly 10–20 GB**.

⚠⚠ `reference_large_data_on_g_drive`: 23.4 GB already lives on `G:` behind
junctions (`cache`, `_acfr-work`, 78 `docs` subdirs). ⚠ `cache/` IS one of those
junctions — node cannot resolve `node_modules` from a script placed inside it,
which cost a failed run in-session. Put scripts in `scripts/`, data in `cache/`.

### 5. Cost

⚠ `feedback_api_cost_threshold`: stop and get approval above **$5** of AI/API
spend. OCR of thousands of scanned financial statements is the one part of this
that could blow through that. `pdftotext` and Tesseract are free;
anything hosted is not. **Price any hosted OCR against the full corpus before
running it on more than a handful.**

---

## ⭐ What a figure has to tie to

The good news: there is a known-correct answer for FY2001–FY2011, so an
extractor can be validated instead of trusted.

TT holds 23,050 rows whose totals came from the query. Any FY2011 document can
be extracted and compared against the row TT already has. **Adams County FY2011
was reconciled by hand this session** — the audit's `TOTAL RECEIPTS 19,593,363`
and `TOTAL DISBURSEMENTS 16,241,221` appear verbatim, and `Property Taxes
9,144,959` matches the stored category to the dollar.

⭐⭐ So the first milestone is NOT "extract FY2012". It is **"extract FY2011 and
reproduce what the query already told us"**, across a sample spanning several
audit firms. An extractor that cannot reproduce a known year has no business
being pointed at an unknown one.

⚠ The APA's four-way revenue grouping is NOT the audit's line-item grouping —
the statement itemises Property Taxes, Licenses and Permits, Interest,
Intergovernmental, Charges for Services and Miscellaneous, and the query folds
them into four. Expect to tie **totals**, not categories.

---

## Suggested order

1. ✅ **Text-layer measurement DONE** — 54% overall, counties 83–92%. See above.
2. **Start with COUNTIES, recent years.** ~1,300 documents, ~90% readable,
   ~3 GB. Defer scans and defer cities until the extractor works.
3. **Build the extractor against FY2011**, validating against TT's existing
   rows. Target the cash-basis statement of receipts, disbursements and changes
   in fund balances.
4. **Only then** run FY2012+, and load it as a SEPARATE data_source family —
   it will need its own registry entries (`audit_grade` plausibly
   `audited_ocboa` rather than `compiled_from_audited`, since the figure would
   be read from the audited statement directly rather than from the APA's
   compilation).
5. ⚠ Whatever loads must be registered BEFORE it writes: the RPC refuses an
   unregistered family outright and writes nothing.

---

## Things that will bite

* ⚠⚠ `treasury_sync_city_budget` is NOT source-safe — it overwrites an existing
  (muni, fy, dataset) row and keeps the stale `data_source`. The FY2012+ series
  must not silently overwrite the FY2001–2011 one. `loadNeApa.mjs`'s
  `findConflictingBudget` is the pattern.
* ⚠ Fiscal calendars are already evidenced and wired in
  `scripts/lib/loaderFiscalCalendars.mjs` (`neApaMonthFor`): counties AND
  townships July, municipalities October, **Omaha January, Lincoln September**.
  Reuse it; do not re-derive.
* ⚠ Entity identity is solved. 1,075 governments are seeded with
  `sourceEntityKey = NE-APA-<subtype>-<county>-<name>`, and `rosterEntryFor`
  in `loadNeApa.mjs` maps an APA name to the TT name. Do not match by name.
* ⚠ 134 Nebraska governments have no geoid and 131 no population; that is
  correct, not a gap (Census V2024 covers 20 of 93 counties for MCDs).

## Related

`scripts/lib/neApaExport.mjs` · `scripts/loadNeApa.mjs` ·
`scripts/buildNeApaRoster.mjs` · `scripts/data/neApaEntities.mjs` ·
auto-memory `project_nebraska_apa_next_state`,
`reference_source_url_gate`, `reference_acfr_gf_extractor_howto`
(19 failure modes of the existing ACFR extractor — read before writing a new one),
`reference_acfr_shape_defects_tie_at_zero` (five defects that tied and were wrong).
