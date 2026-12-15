-- HOW the figure got off the page and into this row, as its own axis.
--
-- ── WHY ──────────────────────────────────────────────────────────────────────
--
-- PR #484 shipped the scanned-source note to READERS: 2,166 banners across
-- 1,083 Nebraska entity-years, each saying whether the statement page was an
-- image and who turned that image into characters. It did nothing for anything
-- reading the API, which still could not tell a figure our own OCR produced
-- from one lifted out of a digital file. On 2026-12-15, 650 rows of OCR-derived
-- figures were live and the database said nothing about it.
--
-- `derivation` cannot carry this: it is CHECK (derivation IN ('published',
-- 'derived')) and answers whether WE computed the figure, not how the page was
-- read. A single column cannot answer two questions.
--
-- ── THE VALUES, AND WHY FOUR AND NOT TWO ─────────────────────────────────────
--
--   born_digital         the publisher's file carried real text; nothing was
--                        recognised.
--   scan_publisher_text  the page is an IMAGE whose text layer arrived inside
--                        the file. We read characters somebody else made.
--   scan_our_ocr         the page is an IMAGE and WE produced the characters,
--                        with local Tesseract. The strongest claim here, and
--                        the one that must never be silent.
--   scan_text_unknown    the page is an image and the transcriber is not
--                        established. No row is shaped this way today; the
--                        value exists so a future corpus cannot be forced into
--                        a claim about who did the reading.
--   unknown              nobody looked. The default.
--
-- Collapsing the middle two would either overclaim about a publisher's own scan
-- or dilute the rows where "we OCR'd this" is true.
--
-- ── ⚠⚠ SAFETY: THE FAILURE DIRECTION IS A FALSE `born_digital` ──────────────
--
-- Additive only. Every existing row becomes 'unknown', which is the honest
-- value for a page nobody has opened, and no existing value is read or changed.
-- No backfill happens here.
--
-- ⛔⛔ NOTHING IS CLASSIFIED BY ABSENCE. The Nebraska cash censuses reject a
-- GAAP filing BEFORE opening the statement page, so those rows carry no flags
-- at all — all 969 municipal and 41 county GAAP_BASIS rows, measured
-- 2026-12-15. Reading "no scan flag" off one and writing `born_digital` would
-- publish a measurement nobody made. scripts/lib/neTranscription.mjs therefore
-- keys on `statementPageScanned` being DEFINED, and the county GAAP census —
-- which has that field on no row — classifies nothing, leaving its 62 live
-- rows at 'unknown'.
--
-- ⚠ This axis says nothing about whether a figure is RIGHT. A scan is a defect
-- of the copy, not of the audit; the opinion still stands behind the number,
-- which is why these rows are described rather than downgraded or withheld.

ALTER TABLE treasury.budgets
  ADD COLUMN transcription text NOT NULL DEFAULT 'unknown'
    CONSTRAINT budgets_transcription_check
      CHECK (transcription IN ('born_digital','scan_publisher_text','scan_our_ocr',
                               'scan_text_unknown','unknown'));

COMMENT ON COLUMN treasury.budgets.transcription IS
  'How the figure got off the page: born_digital, scan_publisher_text, '
  'scan_our_ocr, scan_text_unknown, or unknown. Stamped per DOCUMENT from a '
  'census that actually opened the page; unknown means nobody looked. Says '
  'nothing about whether the figure is right — a scan is a defect of the copy, '
  'not of the audit. NOT derivation (published vs derived).';
