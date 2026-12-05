/**
 * Nebraska APA name -> Census V2024 place name, for the governments whose two
 * publishers disagree by more than punctuation.
 *
 * NO SHEBANG — tests import from here.
 *
 * ⚠ THIS FILE IS DELIBERATELY TINY, AND THAT IS THE POINT. The APA and the
 * Census disagree on 11 of 530 Nebraska municipalities. NINE of those are pure
 * punctuation and spacing — `DeWitt`/`De Witt`, `ONeill`/`O'Neill`,
 * `St Paul`/`St. Paul`, `LaVista`/`La Vista` — and are handled by the
 * normalizer in buildNeApaRoster.mjs, not here. Listing them here as well would
 * be a second mechanism for a solved problem and would rot the moment the APA
 * tidied one of its own spellings.
 *
 * Only a genuine DIFFERENT NAME belongs here. Mirrors
 * scripts/data/flCensusAliases.mjs and miCensusAliases.mjs.
 *
 * ⚠⚠ AN ALIAS IS A CLAIM THAT TWO PUBLISHERS MEAN THE SAME GOVERNMENT. Each
 * one below names the evidence for that claim. Do not add an entry to make a
 * match rate look better — a wrong alias does not fail, it silently files one
 * government's budget under another's geoid and population.
 */

export const NE_CENSUS_ALIASES = Object.freeze({
  // The APA files this village as "Boelus"; the Census carries it as
  // "Howard City (Boelus) village" — the parenthetical is the Census's own way
  // of recording a place known by a second name. Same county (Howard), and no
  // separate "Boelus" or "Howard City" place exists in NE, so the two cannot be
  // different governments.
  Boelus: 'Howard City (Boelus)',

  // The APA files "Greeley"; the Census carries "Greeley Center village". The
  // village sits in Greeley County and is the county seat — the APA drops the
  // "Center" that distinguishes the village from the county. ⚠ Note this is
  // the one alias where the APA name collides with a COUNTY name, which is why
  // the roster keys municipalities and counties separately rather than by name.
  Greeley: 'Greeley Center',
});

/**
 * Governments the APA reports that Census V2024 cannot name at all, with why.
 *
 * ⚠ These are NOT aliases and must never become them. They are dissolved: the
 * current vintage is right not to carry them. They seed with no geoid and no
 * population, and the vintage ladder
 * (scripts/backfillHistoricalGeoids.mjs, auto-memory
 * reference_census_vintage_ladder) is what types them later from the newest
 * vintage that still names them.
 *
 * ⚠⚠ A NULL GEOID IS A CORRECT ANSWER HERE. Forcing a match would hand a
 * dissolved village the geoid of whatever survived nearby — the New York
 * Lyons failure in auto-memory reference_geoid_basis_four_declarations, where
 * a dissolved VILLAGE matched the surviving TOWN of the same name and would
 * have been written with the town's 5,407 residents.
 *
 * ⚠⚠⚠ EACH ONE DECLARES ITS OWN `entityType`, AND THAT IS NOT BOILERPLATE.
 * These rows have no Census NAME suffix to read the legal class from — that is
 * the whole reason they are here — so the class cannot be derived and must not
 * be DEFAULTED. An earlier revision of this file let them fall through to
 * 'village' and typed ELKHORN, a city of ~8,000 whose annexation reached the
 * Nebraska Supreme Court as *City of Elkhorn v. City of Omaha*, as a village.
 * `treasury_ensure_municipality` keys on (name, state, entity_type), so that
 * does not mislabel a row — it creates the WRONG GOVERNMENT, and seven years of
 * budgets hang off it with every figure still tying to its own export row.
 */
export const NE_DISSOLVED_NOT_IN_V2024 = Object.freeze({
  // Villages: both well under Nebraska's 800-resident village threshold
  // (§ 17-201) for the whole period they filed.
  Preston: {
    entityType: 'village',
    why: 'Richardson County — filed with the APA through the figure years; not in Census V2024.',
  },
  Seneca: {
    entityType: 'village',
    why: 'Thomas County — filed with the APA through the figure years; not in Census V2024.',
  },

  // ⭐ ANNEXED BY OMAHA, and the APA data tells the story on its own. Elkhorn
  // filed FY2001-FY2007 and then stops dead, with FY2007 revenue ($5,792,043)
  // roughly HALF of FY2006 ($9,242,570) — a part year.
  //
  // That matches the record: Omaha's annexation ordinance took effect
  // 2005-03-24; the Nebraska Supreme Court held on 2007-01-12 that Elkhorn
  // ceased to exist as a separate municipality on that date (City of Elkhorn v.
  // City of Omaha); the US Supreme Court declined the appeal 2007-02-22; the
  // final Elkhorn city council meeting was 2007-02-27 and the city government
  // wound up 2007-03-01. The APA kept receiving filings through the litigation,
  // which is why the figures run two years past the legal date.
  //
  // ⚠⚠ SO THIS IS A DISSOLUTION, NOT A RENAME, AND MUST NEVER BE ALIASED TO
  // OMAHA. Elkhorn is today a NEIGHBOURHOOD of Omaha. Aliasing it would merge
  // seven years of a separate city's budgets into Omaha's own entity, where
  // every figure would still tie against its own export row.
  Elkhorn: {
    // ⭐ A CITY, not a village — the litigation is captioned *City of Elkhorn
    // v. City of Omaha* and it carried ~8,000 residents.
    entityType: 'city',
    why: 'Douglas County — annexed by Omaha (ordinance effective 2005-03-24, '
      + 'government wound up 2007-03-01). Filed FY2001-FY2007; not in Census V2024.',
  },
});
