-- San José FY2021-22: cite the publisher, because the capture we cited is gone.
--
-- ─────────────────────────────────────────────────────────────────────────────
-- ⭐⭐ THE FIRST FINDING THE SCHEDULED WATCH EVER MADE, AND IT WAS REAL
-- ─────────────────────────────────────────────────────────────────────────────
-- #541 put the credential-free half of `verify:source-urls` on a weekly
-- schedule. Its first run reported this citation `dead`. That report was NOT
-- trusted on its own: the same run had just asked web.archive.org twelve times,
-- and four hand probes afterwards returned 429, so the gate could not be told
-- apart from the limiter it had itself tripped (#374 — "a gate whose repair
-- list changes between runs is measuring itself, not the publishers").
--
-- Re-probed 2027-01-01 WITH A POSITIVE CONTROL BESIDE IT, which is the only
-- reason this migration exists:
--
--   cited capture, `id_` form      404  text/html
--   the same capture, plain form   404  text/html
--   Fremont's replay  (CONTROL)    200  application/pdf      ← same minute
--   www.sanjoseca.gov (publisher)  403  AkamaiGHost
--
-- ⛔⛔ A ZERO IS ONLY EVIDENCE WITH A NON-ZERO BESIDE IT. Without the Fremont
-- control this is indistinguishable from the bad day that produced the first
-- report. With it, the Archive was demonstrably serving us and answered 404.
--
-- ─────────────────────────────────────────────────────────────────────────────
-- ⚠⚠⚠ THE ARCHIVE'S INDEX STILL SAYS THE CAPTURE IS THERE
-- ─────────────────────────────────────────────────────────────────────────────
-- `archive.org/wayback/available` returns `available: true, status 200`, and
-- CDX lists the capture as `application/pdf 200, 23,467,681 bytes` — while both
-- playback forms 404. The index knows the capture EXISTS; it does not know that
-- PLAYBACK SERVES IT. So this may yet be reversible at the Archive's end, and
-- the registry entry is marked `deadSince` rather than deleted precisely so the
-- weekly watch REPORTS IT AS NEWS if that URL ever answers again (#540's guard
-- is tested in both directions).
--
-- 🟢 This cannot corrupt a verdict today: in sourceUrlProbe.mjs a one-byte GET
-- returns immediately unless the status is in FINGERPRINT_REFUSALS = {403,429},
-- so a 404 never reaches the index rung. The false-acquittal path is real for a
-- 403/429 entry, which is worth knowing and is NOT fixed here — distrusting the
-- index would re-break the 429 handling that rung exists for.
--
-- ─────────────────────────────────────────────────────────────────────────────
-- ⛔ THERE IS NOTHING ELSE TO POINT AT. EVERY OTHER ROUTE WAS CLOSED, NOT SKIPPED
-- ─────────────────────────────────────────────────────────────────────────────
--   a second capture     CDX holds exactly ONE capture of this document.
--   the landing page     `/your-government/departments-offices/budget` fails
--                        TWICE OVER. Its 2025-04-16 capture replays 200 and its
--                        BODY IS AKAMAI'S "Access Denied" PAGE — sanjoseca.gov
--                        blocks the Internet Archive's own crawler, so a
--                        capture can be a perfect recording of a refusal.
--                        ⚠⚠ Read the bytes, never just the playback status.
--                        The captures that ARE real (3 of ~40) are
--                        CLIENT-RENDERED SHELLS: 27 KB of chrome, ~30 nav
--                        hrefs, ZERO showpublisheddocument links. Same shape as
--                        Plano's content.civicplus.com/api/assets/<uuid>.
--   another San José row there is no working sanjoseca.gov citation anywhere in
--                        the fleet to copy: FY2022 is the ONLY San José budget
--                        row that has ever carried one. FY2021/23/24/25 are
--                        uncited, and their data_sources still hold `file://`
--                        laptop paths (#381, eight rows). ⛔ NAMED, NOT FIXED —
--                        that is a separate repair with its own proof burden.
--
-- ⏳ One question is UNASKED, not answered: "does the Archive hold any OTHER
-- sanjoseca.gov budget PDF?" The CDX query for it hit archive.org's
-- service-wide `Temporarily Offline` page. That is a BLANK, not a "no", and it
-- does not taint the 404 above — the control answered in the same minute.
--
-- ─────────────────────────────────────────────────────────────────────────────
-- ⚖ THIS REVERSES #383's REASONING, ON PURPOSE, BECAUSE ITS PREMISE EXPIRED
-- ─────────────────────────────────────────────────────────────────────────────
-- 20261111020000 chose the capture over the publisher and said why:
--
--     "Writing a citation we KNOW answers 403 would hand readers a broken link
--      and call it provenance."
--
-- That was correct while the capture served the bytes. It no longer does, so
-- the choice is not 403-versus-200 any more — it is 403 versus 404, and THOSE
-- ARE NOT THE SAME CLAIM. The repo's own rule, from that very migration:
-- "`unreachable` is declarable; `dead` is not."
--
--   404  the document is GONE from the place we cited. An answer. Final.
--   403  sanjoseca.gov refuses OUR CLIENT. It says nothing about the document,
--        and a reader with a browser is not the client being refused.
--
-- So the repair moves these rows from a link proven broken to a link whose
-- state is honestly unknown, at the canonical address the city itself publishes
-- under. The gate will read it `unreachable` and the REFUSED bucket never fails
-- a run — which is the accurate verdict, not a convenient one.
--
-- ⛔⛔ THIS IS NOT A RE-PROOF, AND MUST NOT BE READ AS ONE. We did NOT fetch the
-- publisher URL — we cannot; every client we own gets the WAF page. What is
-- proven is historical: the capture recorded THIS publisher URL serving bytes
-- whose sha256 is fb1a5d44fa07bc36806d6f02c08b555e1d775b3fb8b9d987edfe67dd16ab1b7b
-- (27,687,431 B), and that digest remains the only thing that identifies the
-- document. ⛔ Do not let a later pass cite this as "verified 2027-01-01".
--
-- ⭐ THE FIGURES DO NOT MOVE. This migration writes two URL columns and nothing
-- else; `source_date` stays the fiscal period end already stored, and both
-- totals are fenced below so a stray join cannot touch the money.
--
-- ⛔ A TARGETED UPDATE, NEVER A RE-LOAD — re-running the loader would re-mint
-- budgets.id and stale the frozen registry (#372), and publisherUrlFor() now
-- THROWS for this document anyway, which is the correct outcome.

do $$
declare
  v_rows      int;
  v_dead      text := 'https://web.archive.org/web/20250725223944id_/https://www.sanjoseca.gov/home/showpublisheddocument/78329/637837085648370000';
  v_live      text := 'https://www.sanjoseca.gov/home/showpublisheddocument/78329/637837085648370000';
  v_operating numeric := 1376791870;
  v_revenue   numeric := 1543052390;
begin
  -- FENCE 1: the rows this migration was written against must still be here,
  -- citing what they cited when it was written.
  select count(*) into v_rows from treasury.budgets where source_url = v_dead;
  if v_rows <> 2 then
    raise exception 'expected 2 budget(s) citing the dead capture, found % — the table moved under this migration', v_rows;
  end if;

  select count(*) into v_rows from treasury.data_sources where base_url = v_dead;
  if v_rows <> 2 then
    raise exception 'expected 2 data_source(s) holding the dead capture, found %', v_rows;
  end if;

  -- FENCE 2: ⚠⚠ THE REPLACEMENT MUST BE THE PUBLISHER URL THE DEAD CAPTURE
  -- NAMES. The whole argument above rests on these being the SAME document:
  -- the `id_` form carries the publisher URL inside it, so this is checkable
  -- rather than asserted. A typo here would cite a different document's page.
  if v_dead <> 'https://web.archive.org/web/20250725223944id_/' || v_live then
    raise exception 'the replacement is not the publisher URL carried inside the dead capture URL';
  end if;

  -- FENCE 3: shape. https, a real path, and NEVER another archive URL — the
  -- point of this repair is to stop depending on a replay.
  if v_live !~ '^https://[a-z0-9.-]+/.+' or v_live like '%web.archive.org%' then
    raise exception 'the replacement is not a plain https publisher path';
  end if;

  -- FENCE 4: nothing may already cite the replacement — that would merge two
  -- citations rather than repair one.
  select count(*) into v_rows from treasury.budgets where source_url = v_live;
  if v_rows <> 0 then
    raise exception '% budget(s) already cite the publisher URL', v_rows;
  end if;

  -- FENCE 5: ⛔ THE MONEY. These two totals are what the citation is ABOUT; if
  -- either has moved since this migration was written then the row is not the
  -- row it was written for, and re-pointing its link would misattribute a
  -- figure to a document that does not contain it.
  select count(*) into v_rows
    from treasury.budgets
   where source_url = v_dead
     and ((dataset_type = 'operating' and total_budget = v_operating)
       or (dataset_type = 'revenue'   and total_budget = v_revenue));
  if v_rows <> 2 then
    raise exception 'the two FY2022 totals do not match what this migration was written against (matched %)', v_rows;
  end if;

  -- FENCE 6: the as-of date is already the fiscal period end and this
  -- migration must not touch it. Refuse if it is not what we expect, rather
  -- than silently leaving a date nobody checked.
  select count(*) into v_rows
    from treasury.budgets
   where source_url = v_dead and source_date = date '2022-06-30';
  if v_rows <> 2 then
    raise exception 'expected both rows dated 2022-06-30 (period end), found %', v_rows;
  end if;

  -- ── 1. the provenance record: where the document actually lives ───────────
  update treasury.data_sources
     set base_url = v_live, updated_at = now()
   where base_url = v_dead;
  get diagnostics v_rows = row_count;
  if v_rows <> 2 then
    raise exception 'updated % data_sources row(s), expected 2', v_rows;
  end if;

  -- ── 2. ⭐ THE REPAIR A READER CAN SEE ─────────────────────────────────────
  -- ⚠ source_url ONLY. source_date is deliberately absent from this SET list.
  update treasury.budgets
     set source_url = v_live
   where source_url = v_dead;
  get diagnostics v_rows = row_count;
  if v_rows <> 2 then
    raise exception 'recited % budget(s), expected 2', v_rows;
  end if;

  -- ── 3. read it back, in this transaction ─────────────────────────────────
  -- ⛔ A write that "did not error" is not a write that landed.
  select count(*) into v_rows from treasury.budgets where source_url = v_dead;
  if v_rows <> 0 then
    raise exception '% budget(s) still cite the dead capture', v_rows;
  end if;
  select count(*) into v_rows from treasury.data_sources where base_url = v_dead;
  if v_rows <> 0 then
    raise exception '% data_source(s) still hold the dead capture', v_rows;
  end if;

  select count(*) into v_rows
    from treasury.budgets
   where source_url = v_live
     and source_date = date '2022-06-30'
     and ((dataset_type = 'operating' and total_budget = v_operating)
       or (dataset_type = 'revenue'   and total_budget = v_revenue));
  if v_rows <> 2 then
    raise exception 'after the repair, % row(s) carry the publisher URL with an unmoved total and date, expected 2', v_rows;
  end if;

  raise notice 'San Jose FY2022: 2 budgets + 2 data_sources re-pointed to the publisher; totals and as-of date unmoved.';
end $$;
