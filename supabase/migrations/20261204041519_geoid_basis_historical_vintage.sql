-- A geoid for a government the CURRENT vintage cannot name.
--
-- ⚠⚠ A V2024 file cannot name a government that stopped existing before 2024,
-- so the discipline that protects every live entity silently refuses every
-- dead one. scripts/fetchCensusVintages.mjs exists for exactly that, but until
-- now there was nowhere to RECORD the answer: municipalities_geoid_shape maps
-- basis -> required length with ELSE -1, so any unknown basis is rejected.
--
-- ⚠⚠⚠ THAT CHECK IS THE REAL GATE. The basis list lives in FOUR places —
-- this constraint, BASIS in scripts/lib/geoid.mjs, LEGAL_BASIS in
-- scripts/verifyGeoidBackfill.mjs, and tests/geoidMatch.test.mjs. Adding a
-- value to the scripts alone gets the write refused by Postgres.
--
-- These two say "the Census named this, but not in the current vintage".
-- Keeping them distinct from -exact matters: a reader, and any coverage count,
-- must be able to tell a live match from a historical one.
--
-- ⚠ The VINTAGE is not encoded here. A place code is stable across vintages,
-- so it is the POPULATION that is vintage-bound, and `population_year` carries
-- that.

ALTER TABLE treasury.municipalities
  DROP CONSTRAINT IF EXISTS municipalities_geoid_shape;

ALTER TABLE treasury.municipalities
  ADD CONSTRAINT municipalities_geoid_shape CHECK (
    geoid IS NULL OR (
      geoid ~ '^[0-9]+$' AND length(geoid) =
      CASE geoid_basis
        WHEN 'static-state-fips'            THEN 2
        WHEN 'census-pep-050-exact'         THEN 5
        WHEN 'census-pep-162-exact'         THEN 7
        WHEN 'census-pep-162-historical'    THEN 7
        WHEN 'census-pep-061-county-scoped' THEN 10
        WHEN 'census-pep-061-state-scoped'  THEN 10
        WHEN 'census-pep-061-historical'    THEN 10
        ELSE -1
      END
    )
  );

-- Prove the gate still rejects an unknown basis rather than trusting that it
-- does. The original migration wrote the same self-test for the same reason.
DO $$
DECLARE bad int := 0;
BEGIN
  BEGIN
    INSERT INTO treasury.municipalities (name, state, entity_type, geoid, geoid_basis)
    VALUES ('__shape_probe__', 'ZZ', 'city', '1234567', 'census-pep-999-invented');
    bad := bad + 1;
    RAISE WARNING 'CHECK accepted an unknown geoid_basis';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO treasury.municipalities (name, state, entity_type, geoid, geoid_basis)
    VALUES ('__shape_probe__', 'ZZ', 'city', '12345', 'census-pep-162-historical');
    bad := bad + 1;
    RAISE WARNING 'CHECK accepted a 5-digit geoid on a historical PLACE basis';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  DELETE FROM treasury.municipalities WHERE name = '__shape_probe__';
  IF bad > 0 THEN
    RAISE EXCEPTION 'geoid shape CHECK is not enforcing the new basis values';
  END IF;
END $$;
