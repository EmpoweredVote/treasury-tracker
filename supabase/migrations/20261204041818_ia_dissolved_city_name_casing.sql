-- The six dissolved Iowa cities, recased from the vintage that still names them.
--
-- ⚠ buildIaCityNameCasing.mjs skipped these because they had no geoid, and it
-- would skip them STILL now they do: it reads Vintage 2024, which cannot name
-- a government that dissolved before it. Their spelling comes instead from the
-- ladder vintage that resolved their geoid (V2014 or V2019), so it is sourced
-- exactly as the other 928 were.
--
-- ⚠⚠ CASE-ONLY, enforced below. Everything that made the 928 safe holds here:
-- municipalities_name_ci_state_type_uniq is on lower(name), and
-- treasury_ensure_municipality resolves on lower(name), so no identity moves
-- and no alias is needed.
--
-- MOUNT STERLING is deliberately absent — it last filed FY2011 and no vintage
-- on the ladder names it, so there is no sourced spelling to use.

CREATE TEMP TABLE _ia_recase(from_name text, to_name text) ON COMMIT DROP;
INSERT INTO _ia_recase VALUES
  ('PIONEER',         'Pioneer'),
  ('HEPBURN',         'Hepburn'),
  ('MILLVILLE',       'Millville'),
  ('CENTER JUNCTION', 'Center Junction'),
  ('MOUNT UNION',     'Mount Union'),
  ('DELPHOS',         'Delphos');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM _ia_recase WHERE lower(from_name) <> lower(to_name);
  IF n > 0 THEN
    RAISE EXCEPTION '% entry(ies) are not case-only — that is a RENAME and needs an alias', n;
  END IF;
  SELECT count(*) INTO n
    FROM _ia_recase r JOIN treasury.municipalities m
      ON m.state = 'IA' AND m.entity_type = 'city' AND m.name = r.from_name;
  IF n NOT IN (0, 6) THEN
    RAISE EXCEPTION 'expected 6 dissolved Iowa cities to recase, matched %', n;
  END IF;
END $$;

UPDATE treasury.municipalities m
   SET name = r.to_name
  FROM _ia_recase r
 WHERE m.state = 'IA' AND m.entity_type = 'city' AND m.name = r.from_name
   AND lower(m.name) = lower(r.to_name);
