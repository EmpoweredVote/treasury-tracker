#!/usr/bin/env node
/**
 * Generates src/utils/banners.generated.ts — every shared-library banner Treasury Tracker
 * can display, with its attribution, keyed the way TT can actually look it up.
 *
 * 🔴 THIS FILE EXISTS BECAUSE THE TABLE IT REPLACES WAS TRANSCRIBED BY HAND, AND
 * TRANSCRIPTION PUBLISHED THE WRONG PHOTOGRAPHER TWICE. Washington on 2026-08-16 and Texas
 * on 2026-09-10: Essentials swapped the photograph behind a stable URL, our snapshot kept
 * the old author, and nothing could see it — no test, no typecheck, no 404, because the URL
 * never changed. TT ran three weeks crediting Texas to the previous banner's author. Civic
 * Spaces found that one while regenerating its own table and warned us off porting theirs.
 *
 * Attribution on a CC BY / CC BY-SA image is a CONDITION OF THE LICENCE. A drifted credit is
 * not a cosmetic defect.
 *
 * ── Where each field comes from ───────────────────────────────────────────────────────────
 *
 * CREDITS come from Essentials' published /banners.json, joined on bucket PATH. Never from
 * the registry's prose comment block: the same place name can hold two different
 * photographs (Portland OR and Portland ME), and only the filename separates them.
 *
 * PATHS and FOCUS come from the registry's own structured tables — the CURATED_COUNTY and
 * CURATED_LOCAL object literals, which are code, not prose. banners.json carries neither a
 * geoid nor a focus, so this step cannot be skipped.
 *
 * 🔴🔴 `license_note` IS OVERLOADED, AND DROPPING IT WHOLESALE LOSES TWO THINGS THAT MATTER.
 * Measured across all 466 published assets on 2026-12-08:
 *
 *     260  absent
 *     192  "( … )"   crop metadata — "(3941x2954, anchor 0.35)". Dropped: it describes
 *                    Essentials' crop, not the licensor's terms.
 *       6  "[ … ]"   A MODIFICATION — "[brightened]". CC BY and CC BY-SA ask that
 *                    modifications be indicated, so this is carried, as its own field.
 *       1  "US"      PART OF THE LICENCE NAME. states/WI.jpg is CC BY-SA 3.0 **US**, and
 *                    license_note is where the "US" ended up. Drop it and we publish the
 *                    wrong licence identifier.
 *       4  prose fragments — Essentials' own comment parser truncating a long note.
 *                    Allow-listed below by path, with the reason, so a NEW unrecognised
 *                    shape stops this run instead of being silently thrown away.
 *
 * ⚠ ESSENTIALS INDICATES A MODIFICATION IN TWO PLACES AND WE CAN ONLY READ ONE. Six assets
 * use "[brightened]" in the note; `cities/lynn.jpg` and `cities/newton.jpg` put "(horizon
 * leveled)" and "(leveled)" inside the TITLE instead. A title is free prose — it also holds
 * "(September 2023) 02" and "(6)" — so parsing parentheses out of it would manufacture
 * modification claims. Those two are therefore NOT carried. ▶ Worth asking Essentials to
 * move them into the note, where they can be read.
 *
 * ── Why counties are keyed on geoid and cities on a name slug ─────────────────────────────
 *
 * Essentials keys its county tier by Census FIPS geoid, and `/treasury/cities` now serves
 * one per entity, so counties join on a KEY. Cities have no such key on either side — the
 * registry keys them by place name — so they keep the `slug|STATE` join TT already used.
 * ▶ That asymmetry is the point, not an oversight: where an exact key exists, use it.
 *
 * Stale is safe. Essentials never repurposes a slug, so an out-of-date table under-covers —
 * those places fall through to the Wikipedia path — and can never name the wrong place.
 *
 *   node scripts/generateBanners.mjs [--registry <buildingImages.js>] [--banners <url|path>]
 */
import { readFileSync, writeFileSync } from 'node:fs';

const arg = (flag, fallback) => {
  const i = process.argv.indexOf(flag);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const REGISTRY = arg('--registry', 'C:/Transparent Motivations/essentials/src/lib/buildingImages.js');
const BANNERS = arg('--banners', 'https://essentials.empowered.vote/banners.json');
const OUT = 'src/utils/banners.generated.ts';

async function loadJson(where, label) {
  if (!/^https?:/.test(where)) return JSON.parse(readFileSync(where, 'utf8'));
  const res = await fetch(where);
  const text = await res.text();
  // A single-page-app origin answers an unknown path with index.html, not a 404 — so a
  // missing export arrives as HTML with status 200. Say so plainly rather than dying in
  // a JSON parser three frames down.
  if (!res.ok || text.trimStart().startsWith('<')) {
    throw new Error(
      `${label} is not published at ${where} (got ${res.status} ${text.trimStart().slice(0, 14)}…). ` +
        `Pass --${label} a local path, e.g. <essentials>/public/${label}.json`
    );
  }
  return JSON.parse(text);
}

const banners = await loadJson(BANNERS, 'banners');

if (banners.unmatched_credits?.length) {
  // Essentials asks to hear about this: a credit matching no shipping asset is their bug,
  // and it means some asset may be quietly uncredited.
  console.warn(`⚠ banners.json reports ${banners.unmatched_credits.length} unmatched_credits — tell the Essentials team.`);
}

const BASE = (banners.bucket_base || '').replace(/\/$/, '');
if (!BASE) throw new Error('banners.json carries no bucket_base');
const byPath = new Map(banners.assets.map((a) => [a.path, a]));
const uncredited = new Set((banners.uncredited || []).map((u) => u.path));

/**
 * Essentials' own comment parser truncates a long note into a prose fragment. These four
 * carry no licence information — they are the tail of a sentence about the crop — and are
 * listed by path so that any OTHER unrecognised note fails the run.
 * ▶ Shrink this list; never grow it to make a run pass.
 */
const KNOWN_TRUNCATED_NOTES = new Map([
  ['cities/bend-v2.jpg', 'Full-width 4510x1433 window of the 4510x2995 original,'],
  ['cities/madison.jpg', 'Full-width window of the 2408x932 original at vertical'],
  ['cities/fairview-or.jpg', '(in the Fairview array below;'],
  ['cities/gary.jpg', '(own work,'],
]);

/** A bare jurisdiction token on a Creative Commons licence: "CC BY-SA 3.0" + "US". */
const JURISDICTION = /^[A-Z]{2,3}$/;

/**
 * Splits a published asset into the credit the licence requires and, separately, any
 * modification that must be indicated.
 */
function creditOf(a) {
  const note = a.license_note;
  let license = a.license;
  let modification = null;

  if (note !== undefined && note !== null && note !== '') {
    if (/^\(.*\)$/.test(note)) {
      // crop metadata — not the licensor's terms
    } else if (/^\[.*\]$/.test(note)) {
      modification = note.slice(1, -1).trim();
    } else if (JURISDICTION.test(note)) {
      license = `${license} ${note}`;
    } else if (KNOWN_TRUNCATED_NOTES.get(a.path) === note) {
      // a recorded Essentials parse artefact; carries nothing
    } else {
      throw new Error(
        `${a.path}: license_note "${note}" is a shape this script does not recognise. ` +
          'It may be licence-bearing — read it, then either handle the shape or add it to ' +
          'KNOWN_TRUNCATED_NOTES with the reason. Do not drop it silently.'
      );
    }
  }

  return { credit: `${a.author}, ${license}, via Wikimedia Commons`, modification };
}

/* ── the registry's structured tables ──────────────────────────────────────────────────── */
const src = readFileSync(REGISTRY, 'utf8');
const localStart = src.indexOf('const CURATED_LOCAL = {');
const countyStart = src.indexOf('const CURATED_COUNTY = {');
if (localStart < 0 || countyStart < 0) throw new Error('registry has no CURATED_LOCAL / CURATED_COUNTY');

// Same rule as Essentials' own resolveImageFocus: two space-separated tokens, each a
// percentage, a px length, or a keyword. 🔴 A BAD VALUE FAILS THE RUN rather than being
// dropped — dropping it is the silent re-centre this field exists to prevent, and the
// browser discards the whole declaration on an invalid value, so it debugs as "the focus
// did nothing" in the wrong file.
const FOCUS_TOKEN = /^(-?\d+(\.\d+)?(%|px)|left|right|top|bottom|center)$/;
function fieldsOf(body) {
  const st = body.match(/state:\s*'([A-Z]{2})'/);
  const sr = body.match(/src:\s*'([^']+)'/);
  const fo = body.match(/focus:\s*'([^']+)'/);
  let focus = null;
  if (fo) {
    const parts = fo[1].trim().split(/\s+/);
    if (parts.length !== 2 || !parts.every((p) => FOCUS_TOKEN.test(p))) {
      throw new Error(`registry focus "${fo[1]}" is not a valid object-position — fix it in Essentials`);
    }
    focus = parts.join(' ');
  }
  return { state: st ? st[1] : null, src: sr ? sr[1] : null, focus };
}

/* counties: geoid -> { src, focus } */
const countyByGeoid = new Map();
for (const c of src.slice(countyStart).matchAll(/'(\d{5})':\s*\{([^{}]*)\}/g)) {
  const f = fieldsOf(c[2]);
  if (f.src) countyByGeoid.set(c[1], f);
}

/* cities: "name|ST" -> { src, focus }. Each entry is bounded by the NEXT entry; a
   fixed-width window overruns into the following one and, because a later match wins,
   silently gives a place its neighbour's photograph. An entry may hold an ARRAY of
   state-scoped variants (Portland OR and Portland ME), so every field is read out of its
   OWN object literal — a focus can never be paired with a sibling variant's src. */
const localBody = src.slice(localStart, countyStart);
const cityByNameState = new Map();
const keyRe = /^ {2}(?:'([^']+)'|([a-z0-9-]+)):\s*(\[|\{)/gm;
const starts = [];
let m;
while ((m = keyRe.exec(localBody))) starts.push({ name: m[1] || m[2], index: m.index });
for (let i = 0; i < starts.length; i++) {
  const entry = localBody.slice(starts[i].index, i + 1 < starts.length ? starts[i + 1].index : localBody.length);
  for (const obj of entry.matchAll(/\{([^{}]*)\}/g)) {
    const f = fieldsOf(obj[1]);
    // TT's own toSlug: lowercase, trim, spaces to hyphens. Kept identical on purpose —
    // this is the key wikiImage.ts builds from an entity name at run time.
    if (f.state && f.src) cityByNameState.set(`${starts[i].name.toLowerCase().trim().replace(/\s+/g, '-')}|${f.state}`, f);
  }
}

/* ── resolve each registry entry against the published catalog ─────────────────────────── */
const skipped = { uncredited: [], notPublished: [] };
function resolve(entry, label) {
  const path = entry.src.replace(`${BASE}/`, '');
  if (uncredited.has(path)) { skipped.uncredited.push(`${label} (${path})`); return null; }
  const asset = byPath.get(path);
  // 🔴 A banner we cannot credit is a banner we cannot show. Returning null here sends the
  // place to the Wikipedia fallback, which is worse-looking and correct.
  if (!asset) { skipped.notPublished.push(`${label} (${path})`); return null; }
  const { credit, modification } = creditOf(asset);
  return { path, credit, modification, focus: entry.focus };
}

const counties = new Map();
for (const [geoid, entry] of countyByGeoid) {
  const r = resolve(entry, `county ${geoid}`);
  if (r) counties.set(geoid, r);
}

const cities = new Map();
for (const [key, entry] of cityByNameState) {
  const r = resolve(entry, key);
  if (r) cities.set(key, r);
}

const states = {};
for (const a of banners.assets.filter((x) => x.kind === 'state' && x.state)) {
  const { credit, modification } = creditOf(a);
  states[a.state] = { path: a.path, credit, modification };
}

const federal = banners.assets.find((a) => a.kind === 'federal');
if (!federal) throw new Error('banners.json has no federal asset');

/* ── emit ──────────────────────────────────────────────────────────────────────────────── */
const q = (s) => JSON.stringify(s);
const row = (k, v, quoteKey) =>
  `  ${quoteKey ? q(k) : k}: { path: ${q(v.path)}, credit: ${q(v.credit)}` +
  `${v.modification ? `, modification: ${q(v.modification)}` : ''}` +
  `${v.focus ? `, focus: ${q(v.focus)}` : ''} },`;

const lines = [
  '/**',
  ' * GENERATED FILE — DO NOT EDIT BY HAND.',
  ' *   npm run gen:banners',
  ' *',
  " * Every shared-library banner Treasury Tracker can display, with its attribution,",
  ` * generated ${new Date().toISOString().slice(0, 10)} from Essentials' /banners.json (credits, joined on`,
  " * bucket PATH) and its registry's CURATED_COUNTY / CURATED_LOCAL tables (paths, focus).",
  ' *',
  ' * 🔴 Attribution is a licence condition, and the hand-kept table this replaces published',
  ' * the wrong photographer twice. Assets Essentials publishes with no author are absent by',
  ' * design: a banner we cannot credit is a banner we cannot show, so those places fall',
  ' * through to the Wikipedia path instead. See scripts/generateBanners.mjs.',
  ' */',
  '',
  '/** A banner in the shared bucket: its path, the credit the licence requires, and the',
  "  * operator's crop. `focus` is a CSS background-position; absent means centre. */",
  'export interface SharedBanner {',
  '  path: string;',
  '  credit: string;',
  '  /**',
  "   * A modification Essentials made to the licensor's image, e.g. \"brightened\".",
  '   * 🔴 CC BY and CC BY-SA ask that modifications be INDICATED, so this is shown',
  '   * beside the credit. Absent means Essentials published none.',
  '   */',
  '  modification?: string;',
  '  focus?: string;',
  '}',
  '',
  `export const FEDERAL_BANNER: SharedBanner = { path: ${q(federal.path)}, credit: ${q(creditOf(federal).credit)} };`,
  '',
  '/** All 50 states, keyed by USPS abbreviation. Paths are whatever Essentials designates',
  "  * canonical, including -vN. DC is absent: there is no DC banner. */",
  'export const STATE_BANNERS: Record<string, SharedBanner> = {',
  ...Object.keys(states).sort().map((ab) => row(ab, states[ab], false)),
  '};',
  '',
  '/** Counties, keyed by Census FIPS geoid — exactly what `/treasury/cities` serves as',
  '  * `geoid`. An EXACT key, which is why counties do not use the name join below. */',
  'export const COUNTY_BANNERS: Record<string, SharedBanner> = {',
  ...[...counties.keys()].sort().map((g) => row(g, counties.get(g), true)),
  '};',
  '',
  '/** Cities, keyed "slug|STATE" where slug is TT\'s own toSlug of the place name.',
  '  * ⚠ A NAME JOIN, because neither side holds a place key. State-scoped because a name',
  "  * recurs across states — Portland OR and Portland ME are different photographs. */",
  'export const CITY_BANNERS: Record<string, SharedBanner> = {',
  ...[...cities.keys()].sort().map((k) => row(k, cities.get(k), true)),
  '};',
  '',
];

writeFileSync(OUT, `${lines.join('\n')}`);

console.log(`wrote ${OUT}`);
console.log(`  federal: 1   states: ${Object.keys(states).length}   counties: ${counties.size}   cities: ${cities.size}`);
console.log(`  with a focus: counties ${[...counties.values()].filter((v) => v.focus).length}, cities ${[...cities.values()].filter((v) => v.focus).length}`);
const mods = [...counties.values(), ...cities.values(), ...Object.values(states)].filter((v) => v.modification);
console.log(`  carrying a modification note: ${mods.length} — ${mods.map((v) => v.path).join(', ')}`);
if (skipped.uncredited.length) console.log(`  skipped — Essentials publishes no author: ${skipped.uncredited.join('; ')}`);
if (skipped.notPublished.length) console.log(`  skipped — in the registry, not in banners.json: ${skipped.notPublished.join('; ')}`);
