import { useMemo, useRef } from 'react';
import { AppHeader } from './AppHeader';
import { SiteFooter } from '@empoweredvote/ev-ui';
import { MapPin, ArrowRight, Building2, Search, X } from 'lucide-react';
import type { Municipality } from '../types/budget';
import { getLoginUrl } from '../utils/auth';
import { useTheme } from '../hooks/useTheme';
import { hasDatasets, latestDatasetYear } from '../data/municipalityDatasets';
import { displaySlug } from '../utils/entityRouting';
import { placeDetail, shortNameInCounty } from '../data/entityListLabel';
import { topMunicipalities } from '../utils/searchRanking';

export type LandingReason =
  | { type: 'guest' }
  | { type: 'no_location' }
  | { type: 'city_not_available'; cityName: string; state: string }
  // A `?entity=` deep link whose slug matches nothing. Carries the slug so the
  // page can name what was asked for — see entityRouting.ts for why this is a
  // state of its own rather than a fallback to some other entity's budget.
  | { type: 'entity_not_found'; slug: string };

interface AlphaLandingProps {
  reason: LandingReason;
  municipalities: Municipality[];
  onNavigateToCity: (city: Municipality) => void;
  /** null = the session check has not finished: show no account menu yet (no "Sign in" flash). */
  profileMenu?: { label: string; items: { label: string; onClick: () => void }[] } | null;
  // True while the lean index is in flight. Suppresses the "isn't in our
  // Alpha yet" not-found message — see CitySearch's `noMatch`, which cannot
  // otherwise tell an empty-so-far index from a genuine zero-result search.
  indexLoading?: boolean;
  // The search text. Owned by App so it survives a trip to a budget and Back.
  query: string;
  onQueryChange: (query: string) => void;
}

const STEPS = [
  { n: '01', heading: 'Choose Your City', body: 'Search for your city or town to get started.', active: true },
  { n: '02', heading: 'Explore the Budget', body: 'Interactive charts break revenue and spending into digestible slices.' },
  { n: '03', heading: 'Trace the Money', body: 'Drill down to individual payments and see exactly who was paid.' },
];

function readUserAddress(): { state: string; addr: string } | null {
  try {
    const match = document.cookie.split('; ').find(c => c.startsWith('evUserAddress='));
    if (!match) return null;
    const parsed = JSON.parse(decodeURIComponent(match.split('=').slice(1).join('=')));
    const TTL_MS = 30 * 24 * 60 * 60 * 1000;
    if (parsed?.ts && Date.now() - parsed.ts > TTL_MS) return null;
    if (!parsed?.state) return null;
    return { state: parsed.state, addr: parsed.addr ?? '' };
  } catch { return null; }
}

// Max city rows rendered in the search results list at once.
//
// ⚠ Raised 50 -> 100 on 2026-12-03. The cap exists to bound RENDERING, but
// while results were unsorted it silently bounded CORRECTNESS too: "union"
// matches 59 governments, "washington" 56 and "franklin" 54, so the wanted city
// could fall outside an arbitrary 50. Ranking (searchRanking.ts) is the real
// fix; the higher cap is margin, and it is nearly free because `topMunicipalities`
// costs the same whether the window is 50 or 100 — it never sorts the tail.
const MAX_CITY_RESULTS = 100;

// ── City search ──
function CitySearch({
  municipalities,
  onNavigateToCity,
  indexLoading,
  query,
  setQuery,
}: {
  municipalities: Municipality[];
  onNavigateToCity: (city: Municipality) => void;
  indexLoading?: boolean;
  query: string;
  setQuery: (query: string) => void;
}) {

  const { results, hiddenCount } = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return { results: [] as Municipality[], hiddenCount: 0 };
    // ⚠⚠ RANKED BEFORE IT IS CAPPED. This used to filter and slice with no
    // sort at all, so for any term matching more than MAX_CITY_RESULTS
    // governments the survivors were whatever order the index arrived in —
    // "union" (59), "washington" (56) and "franklin" (54) all exceed the cap,
    // so a real city could be missing from its own search and read as a
    // coverage gap. See src/utils/searchRanking.ts for why the ordering is on
    // match quality rather than on entity_type.
    // ⭐ `topMunicipalities`, not rank-then-slice: a one-character query matches
    // most of the index, and sorting all of it on every keystroke costs ~21 ms
    // against a 16.7 ms frame. Keeping a running best-N is ~3 ms for identical
    // output.
    const { results: top, total } = topMunicipalities(
      municipalities.filter(hasDatasets), q, MAX_CITY_RESULTS);
    return { results: top, hiddenCount: Math.max(0, total - MAX_CITY_RESULTS) };
  }, [query, municipalities]);

  // County names by id, for each result's "City in Fulton County, Georgia" line
  // (#280). The index holds every county a place points at.
  const countyNames = useMemo(
    () => new Map(municipalities.filter(m => m.entity_type === 'county').map(m => [m.id, m.name])),
    [municipalities],
  );

  // ⚠ Not while the index is still loading — an empty `municipalities` in
  // flight is not a genuine zero-result search, and rendering the not-found
  // message here for a slow index load is the same false coverage claim the
  // switcher's placeholder rule already guards against.
  const noMatch = !indexLoading && query.trim().length >= 2 && results.length === 0;

  return (
    <div>
      <div className="relative">
        <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ev-gray-400 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search by city name or state…"
          className="w-full pl-10 pr-10 py-3 bg-white dark:bg-ev-gray-800 border border-[#E2EBEF] dark:border-ev-gray-700 rounded-xl text-sm text-[#1C1C1C] dark:text-ev-gray-200 placeholder-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#005366] focus:border-transparent"
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-ev-gray-400 hover:text-ev-gray-500"
            aria-label="Clear search"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {results.length > 0 && (
        <div className="mt-2 bg-white dark:bg-ev-gray-800 border border-[#E2EBEF] dark:border-ev-gray-700 rounded-xl overflow-hidden shadow-sm dark:shadow-black/40">
          {results.map(city => {
            const latestYear = latestDatasetYear(city);
            const countyName = city.county_id ? countyNames.get(city.county_id) : undefined;
            return (
              <button
                key={city.id}
                onClick={() => onNavigateToCity(city)}
                className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-[#F7F7F8] dark:hover:bg-ev-gray-700 border-b border-[#E2EBEF] dark:border-ev-gray-700 last:border-0 transition-colors duration-150"
              >
                <Building2 size={14} className="text-[#005366] shrink-0" />
                <span className="flex-1 min-w-0">
                  {/* The county moves to the second line, so a Michigan
                      township's ", Allegan County" suffix is not said twice. */}
                  <span className="block text-sm font-medium text-[#1C1C1C] dark:text-ev-gray-200">
                    {shortNameInCounty(city.name, countyName)}, {city.state}
                  </span>
                  <span className="block text-xs text-ev-gray-500 dark:text-ev-gray-400">
                    {placeDetail(city, countyNames)}
                  </span>
                </span>
                <span className="text-xs text-ev-gray-400">{latestYear}</span>
                <ArrowRight size={13} className="text-ev-gray-400 shrink-0" />
              </button>
            );
          })}
          {hiddenCount > 0 && (
            <p className="px-4 py-2.5 text-xs text-ev-gray-500 text-center">
              {hiddenCount} more {hiddenCount === 1 ? 'match' : 'matches'} — keep typing to narrow results
            </p>
          )}
        </div>
      )}

      {noMatch && (
        <div className="mt-2 bg-[#FFF8ED] dark:bg-ev-yellow-950/30 border border-[#F5D98B] dark:border-ev-yellow-700/50 rounded-xl px-4 py-3">
          <p className="text-sm font-medium text-[#92400E] dark:text-ev-yellow-300">That city isn't in our Alpha yet.</p>
          <p className="text-sm text-ev-gray-500 mt-0.5">
            We're expanding soon — check back for updates.
          </p>
        </div>
      )}

      <p className="text-xs text-ev-gray-500 mt-2 pl-1">Zip code search coming soon — for now, search by city name.</p>
    </div>
  );
}

// ── Main component ──
export default function AlphaLanding({ reason, municipalities, onNavigateToCity, profileMenu, indexLoading, query, onQueryChange }: AlphaLandingProps) {
  const cityPickerRef = useRef<HTMLDivElement>(null);
  const { isDark } = useTheme();

  // Detect preloaded city from cookie address
  const userAddress = readUserAddress();
  const preloadedCity = useMemo((): Municipality | null => {
    if (!userAddress) return null;
    const available = municipalities.filter(hasDatasets);
    const addrLower = userAddress.addr.toLowerCase();
    const match = available.find(m =>
      m.entity_type !== 'state' &&
      m.state === userAddress.state &&
      addrLower.includes(m.name.toLowerCase())
    );
    return match ?? null;
  }, [municipalities, userAddress]);

  const darkHeaderStyle = isDark ? {
    backgroundColor: '#020618',
    borderBottom: '1px solid rgba(255,255,255,0.08)',
  } : undefined;

  const defaultProfileMenu = {
    label: 'Account',
    items: [{ label: 'Sign in', onClick: () => { window.location.href = getLoginUrl(); } }],
  };

  return (
    <div className="min-h-screen bg-[#F7F7F8] dark:bg-ev-gray-950 font-manrope">
      <AppHeader
        profileMenu={profileMenu === null ? undefined : (profileMenu ?? defaultProfileMenu)}
        style={darkHeaderStyle}
        onNavigate={(href) => { window.location.href = href; }}
      />

      {/* ── Hero ── */}
      <section className="min-h-[calc(100vh-73px)] flex items-center bg-ev-teal-100 dark:bg-[#020618]">
        <div className="w-full px-12 sm:px-16 lg:px-24 py-16">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-16 lg:gap-24 items-center">

            {/* Left: headline + copy + CTA */}
            <div>
              <p className="text-ev-teal-600 dark:text-ev-skyblue-500 text-xs font-bold uppercase tracking-widest mb-5">
                Treasury Tracker
              </p>
              <h1 className="text-5xl sm:text-6xl font-bold leading-tight text-ev-gray-900 dark:text-white">
                See how your government<br />spends its money,
              </h1>
              <p className="text-5xl sm:text-6xl font-bold text-ev-teal-600 dark:text-ev-skyblue-500 leading-tight mt-1 mb-8">
                down to the last dollar.
              </p>
              <p className="text-ev-gray-500 dark:text-ev-gray-400 text-lg leading-relaxed mb-3">
                Dense budget documents, turned into plain-language visuals anyone can understand.
              </p>
              <p className="text-ev-gray-600 dark:text-[#D1D5DB] text-lg leading-relaxed mb-10">
                Our Alpha communities show exactly where we're headed: full transparency for every city, county, and district.
              </p>

              {preloadedCity ? (
                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={() => onNavigateToCity(preloadedCity)}
                    className="inline-flex items-center gap-2 bg-ev-yellow text-black font-bold px-8 py-4 rounded-xl hover:bg-ev-yellow-dark transition-colors text-lg"
                  >
                    <MapPin size={18} />
                    Go to {preloadedCity.name} →
                  </button>
                  <button
                    onClick={() => cityPickerRef.current?.scrollIntoView({ behavior: 'smooth' })}
                    className="inline-flex items-center gap-1 text-sm text-ev-gray-400 dark:text-ev-gray-400 hover:text-ev-gray-900 dark:hover:text-white transition-colors px-2"
                  >
                    Search other cities
                  </button>
                </div>
              ) : (
                <div className="max-w-md">
                  <CitySearch municipalities={municipalities} onNavigateToCity={onNavigateToCity} indexLoading={indexLoading} query={query} setQuery={onQueryChange} />
                </div>
              )}
            </div>

            {/* Right: step cards */}
            <div className="space-y-3">
              {STEPS.map(({ n, heading, body, active }) => (
                <div
                  key={n}
                  style={{
                    backgroundColor: isDark
                      ? (active ? '#1a2235' : '#0d1424')
                      : (active ? '#EAF4F7' : '#F5F9FA'),
                    borderColor: isDark
                      ? (active ? '#59B0C4' : 'rgba(255,255,255,0.1)')
                      : (active ? '#005366' : '#D3D7DE'),
                  }}
                  className="flex items-start gap-4 p-5 rounded-2xl border transition-colors"
                >
                  <div
                    style={{
                      backgroundColor: isDark
                        ? (active ? 'rgba(89,176,196,0.2)' : 'rgba(255,255,255,0.1)')
                        : (active ? 'rgba(0,83,102,0.12)' : 'rgba(0,0,0,0.06)'),
                      color: isDark
                        ? (active ? '#59B0C4' : '#6B7280')
                        : (active ? '#005366' : '#6B7280'),
                    }}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
                  >
                    {n}
                  </div>
                  <div>
                    <p
                      style={{ color: isDark
                        ? (active ? 'white' : '#9CA3AF')
                        : (active ? '#1C1C1C' : '#374151') }}
                      className="font-bold mb-1"
                    >
                      {heading}
                    </p>
                    <p
                      style={{ color: isDark
                        ? (active ? '#D1D5DB' : '#374151')
                        : (active ? '#6B7280' : '#535964') }}
                      className="text-sm leading-relaxed"
                    >
                      {body}
                    </p>
                  </div>
                </div>
              ))}
            </div>

          </div>
        </div>
      </section>

      {/* ── City picker ── */}
      <div ref={cityPickerRef} className="scroll-mt-4 max-w-[900px] mx-auto px-6 py-12 space-y-10">

        {/* Preloaded city — prominent card */}
        {preloadedCity && (
          <div className="bg-white dark:bg-ev-gray-800 border-2 border-[#005366] dark:border-ev-muted-blue rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1">
                <MapPin size={15} className="text-[#005366]" />
                <p className="text-sm font-bold text-[#1C1C1C] dark:text-ev-gray-100">Your City</p>
              </div>
              <p className="text-lg font-semibold text-[#005366] dark:text-ev-muted-blue">{preloadedCity.name}, {preloadedCity.state}</p>
              <p className="text-sm text-ev-gray-500 mt-0.5">Based on your saved address</p>
            </div>
            <button
              onClick={() => onNavigateToCity(preloadedCity)}
              className="shrink-0 inline-flex items-center gap-2 px-6 py-3 bg-[#FED12E] text-[#1C1C1C] text-sm font-bold rounded-xl hover:bg-[#D0A301] transition-colors duration-200"
            >
              Explore Budget
              <ArrowRight size={14} />
            </button>
          </div>
        )}

        {/* ── Connected, no address ── */}
        {reason.type === 'no_location' && (
          <>
            <div className="bg-[#EAF4F7] dark:bg-ev-teal-950/50 border border-[#B3D9E3] dark:border-ev-teal-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="flex-1">
                <p className="text-sm font-semibold text-[#005366] dark:text-ev-muted-blue">Set your location to see your city's budget</p>
                <p className="text-sm text-ev-gray-500 mt-0.5">
                  Treasury Tracker uses your stored address to route you automatically on future visits.
                </p>
              </div>
              <a
                href="https://profile.empowered.vote/location"
                className="shrink-0 inline-flex items-center gap-2 px-5 py-2.5 bg-[#005366] text-white text-sm font-medium rounded-lg hover:bg-[#004455] transition-colors duration-200"
              >
                Set Location
                <ArrowRight size={14} />
              </a>
            </div>

            <div>
              <h2 className="text-base font-bold text-[#1C1C1C] dark:text-ev-gray-100 mb-3">Or search for a city</h2>
              <CitySearch municipalities={municipalities} onNavigateToCity={onNavigateToCity} indexLoading={indexLoading} query={query} setQuery={onQueryChange} />
            </div>
          </>
        )}

        {/* ── Connected, city not in treasury yet ── */}
        {reason.type === 'city_not_available' && (
          <>
            <div className="bg-[#FFF8ED] dark:bg-ev-yellow-950/30 border border-[#F5D98B] dark:border-ev-yellow-700/50 rounded-xl p-5">
              <p className="text-sm font-semibold text-[#92400E] dark:text-ev-yellow-300">
                We don't have {reason.cityName}, {reason.state} in Treasury Tracker yet.
              </p>
              <p className="text-sm text-ev-gray-500 mt-1">
                We're actively expanding — check back for updates.
              </p>
            </div>

            <div>
              <h2 className="text-base font-bold text-[#1C1C1C] dark:text-ev-gray-100 mb-3">Find another city</h2>
              <CitySearch municipalities={municipalities} onNavigateToCity={onNavigateToCity} indexLoading={indexLoading} query={query} setQuery={onQueryChange} />
            </div>
          </>
        )}

        {/* ── A shared/bookmarked ?entity= link that matches nothing ── */}
        {reason.type === 'entity_not_found' && (
          <>
            <div className="bg-[#FFF8ED] dark:bg-ev-yellow-950/30 border border-[#F5D98B] dark:border-ev-yellow-700/50 rounded-xl p-5">
              <p className="text-sm font-semibold text-[#92400E] dark:text-ev-yellow-300">
                We couldn't find a government matching &ldquo;{displaySlug(reason.slug)}&rdquo;.
              </p>
              <p className="text-sm text-ev-gray-500 mt-1">
                The link may be out of date, or that entity may have been renamed. Search below
                to find it.
              </p>
            </div>

            <div>
              <h2 className="text-base font-bold text-[#1C1C1C] dark:text-ev-gray-100 mb-3">Search for a government</h2>
              <CitySearch municipalities={municipalities} onNavigateToCity={onNavigateToCity} indexLoading={indexLoading} query={query} setQuery={onQueryChange} />
            </div>
          </>
        )}

      </div>
      <SiteFooter darkMode={isDark} />
    </div>
  );
}
