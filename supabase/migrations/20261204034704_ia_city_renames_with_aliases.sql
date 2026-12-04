-- The eleven Iowa cities whose Census spelling differs from the stored one by
-- more than case. buildIaCityNameCasing.mjs recased 928 names and REFUSED
-- these deliberately (a period is not a case difference); this is the
-- follow-up that refusal demanded, not a loosening of it.
--
-- ⚠⚠⚠ ORDER: RENAME FIRST, THEN ALIAS — and it is the DATABASE that says so.
-- treasury.guard_alias_is_not_an_entity() enforces "a name is an entity or an
-- alias, never both", so the alias CANNOT exist while the entity still carries
-- that name. The instinct is the other way round, because between the two
-- statements the publisher's spelling resolves to nothing — but this migration
-- is one transaction, so no reader or loader ever observes that gap.
--
-- Why the alias matters at all: treasury_ensure_municipality resolves on
-- lower(name), then on lower(alias_name). Iowa DOM still publishes "ST LUCAS".
-- Without the alias the next sweep takes the CREATE branch and mints a second
-- St. Lucas, with the city's history split across two entities and nothing
-- failing — the Minnesota fork with a different cause.
--
-- The new spellings are the Census place names for the geoid each entity is
-- already matched to, so the rename is sourced rather than invented.

CREATE TEMP TABLE _ia_renames(from_name text, to_name text) ON COMMIT DROP;
INSERT INTO _ia_renames VALUES
  ('ST PAUL',       'St. Paul'),
  ('ST ANSGAR',     'St. Ansgar'),
  ('ST LUCAS',      'St. Lucas'),
  ('ST OLAF',       'St. Olaf'),
  ('ST DONATUS',    'St. Donatus'),
  ('ST MARYS',      'St. Marys'),
  ('SAINT CHARLES', 'St. Charles'),
  ('SAINT ANTHONY', 'St. Anthony'),
  ('LEGRAND',       'Le Grand'),
  ('LUVERNE',       'Lu Verne'),
  ('DE WITT',       'DeWitt');

-- Refuse the whole set unless every one of the eleven is present exactly once,
-- and no target name already belongs to a different government. A rename that
-- collided would be refused by the unique index partway through and leave the
-- set half-applied.
DO $$
DECLARE n int; clash int;
BEGIN
  SELECT count(*) INTO n
    FROM _ia_renames r
    JOIN treasury.municipalities m
      ON m.state = 'IA' AND m.entity_type = 'city' AND m.name = r.from_name;
  IF n <> 11 THEN
    RAISE EXCEPTION 'expected 11 Iowa cities to rename, matched %', n;
  END IF;

  SELECT count(*) INTO clash
    FROM _ia_renames r
    JOIN treasury.municipalities m
      ON m.state = 'IA' AND m.entity_type = 'city'
     AND lower(m.name) = lower(r.to_name)
     AND m.name <> r.from_name;
  IF clash > 0 THEN
    RAISE EXCEPTION '% target name(s) already belong to a separate government — merge, do not rename', clash;
  END IF;
END $$;

UPDATE treasury.municipalities m
   SET name = r.to_name
  FROM _ia_renames r
 WHERE m.state = 'IA' AND m.entity_type = 'city' AND m.name = r.from_name;

INSERT INTO treasury.municipality_aliases
  (municipality_id, alias_name, state, entity_type, source, note)
SELECT m.id, r.from_name, 'IA', 'city', 'Iowa Department of Management',
       format('Iowa DOM prints "%s"; the Census place record for this entity''s geoid says "%s". '
              'Renamed 2026-12-04 so the displayed name is the real one, with this alias so the '
              'DOM spelling still resolves here instead of creating a second government.',
              r.from_name, r.to_name)
  FROM _ia_renames r
  JOIN treasury.municipalities m
    ON m.state = 'IA' AND m.entity_type = 'city' AND m.name = r.to_name
ON CONFLICT DO NOTHING;
