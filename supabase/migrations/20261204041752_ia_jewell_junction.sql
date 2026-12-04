-- JEWELL is the only one of Iowa's eight unresolved cities that is still ALIVE.
--
-- ⭐ Two independent sources agree. It still FILES with Iowa DOM (through
-- FY2026, 168 budget rows) and the Census still NAMES it in Vintage 2024 — as
-- "Jewell Junction city". The other seven stopped filing around the same year
-- the Census stopped naming them; this one did neither.
--
-- ⚠⚠ So the gap was never a dissolution and never a missing geoid. It was a
-- NAME: Iowa DOM prints "JEWELL", the Census prints "Jewell Junction", so a
-- name-matched backfill found nothing and a geoid-matched one had no geoid to
-- match on. It fell between the two.
--
-- ⚠ buildIaCityNameCasing.mjs would REFUSE this, correctly — adding a word is
-- not a recasing — and applyIaCityRenames.mjs's sameGovernment() refuses it
-- too. Both gates are right; this is the deliberate decision they protected.
--
-- ⚠⚠⚠ RENAME FIRST, THEN ALIAS — treasury.guard_alias_is_not_an_entity()
-- forbids a name being an entity and an alias at once, so the two must share
-- this transaction. Without the alias, the next Iowa sweep passing "JEWELL"
-- would CREATE a second government and split 168 budget rows across two
-- entities with nothing failing.

DO $$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id
    FROM treasury.municipalities
   WHERE state = 'IA' AND entity_type = 'city' AND name = 'JEWELL';
  IF v_id IS NULL THEN
    RAISE NOTICE 'JEWELL (IA/city) not found — already applied';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM treasury.municipalities
              WHERE state = 'IA' AND entity_type = 'city'
                AND lower(name) = 'jewell junction' AND id <> v_id) THEN
    RAISE EXCEPTION 'Jewell Junction already exists as a separate entity — merge, do not rename';
  END IF;

  UPDATE treasury.municipalities
     SET name = 'Jewell Junction',
         geoid = '1939675',
         geoid_basis = 'census-pep-162-exact',
         population = 1234,
         population_year = 2024
   WHERE id = v_id;

  INSERT INTO treasury.municipality_aliases
    (municipality_id, alias_name, state, entity_type, source, note)
  VALUES (v_id, 'JEWELL', 'IA', 'city', 'Iowa Department of Management',
    'Iowa DOM prints "JEWELL"; the city''s Census place record is '
    || '"Jewell Junction city" (geoid 1939675), and it still files through FY2026. '
    || 'Renamed 2026-12-04 to the real name, with this alias so the DOM spelling '
    || 'still resolves here instead of creating a second government.')
  ON CONFLICT DO NOTHING;
END $$;
