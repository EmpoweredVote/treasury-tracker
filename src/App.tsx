import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { useAdjustOnChange } from './hooks/useAdjustOnChange';
import { scaleMoney } from './data/scaleMoney';
import { FileText, Heart } from 'lucide-react'
import { AppHeader } from './components/AppHeader';
import { SiteFooter } from '@empoweredvote/ev-ui';
import PlainLanguageSummary from './components/dashboard/PlainLanguageSummary';
import OrgTransparencyPanel from './components/dashboard/OrgTransparencyPanel';
import MicroDonationCallout from './components/dashboard/MicroDonationCallout';
import FederalLanding from './components/federal/FederalLanding';
import LensToggle from './components/federal/LensToggle';
import SourceChip from './components/federal/SourceChip';
import MethodologyPanel from './components/federal/MethodologyPanel';
import ComparabilityNote from './components/federal/ComparabilityNote';
import { comparability } from './data/comparability';
import { cityBasisNotes } from './data/cityBasisNotes';
import { figureFlagFor } from './data/figureFlags';
import FigureFlagBanner from './components/FigureFlagBanner';
import { financingInflow } from './data/fundScopeVocabulary';
import { shortNameInCounty } from './data/entityListLabel';
import ScaleToggle, { type FederalScale } from './components/federal/ScaleToggle';
import ProgramOrigins from './components/federal/ProgramOrigins';
import BudgetSearch from './components/dashboard/BudgetSearch';
import { loadBudgetData, SeriesAbsentError, loadFederalContext, loadOrgFinancialSummary, loadLinkedTransactions, listMunicipalities, listMunicipalitiesBySlug, listEntityAliases, hydrateMunicipality, clearCache } from './data/dataLoader';
import EntitySwitcher from './components/EntitySwitcher';
import AlphaLanding from './components/AlphaLanding';
import type { LandingReason } from './components/AlphaLanding';
import { initAuth, getToken, resolveToken, fetchUserSession, getLoginUrl, signOut, watchForSessionReturn } from './utils/auth';
import { identify, pageview, track } from '@empoweredvote/analytics';
import { useTheme } from './hooks/useTheme';
import DatasetTabs from './components/datasets/DatasetTabs';

import YearSelector from './components/YearSelector';
import type { YearSelectorHandle } from './components/YearSelector';
// SCOPE-03: buildPeriodTokens is no longer called here — seriesPeriodTokens wraps
// it, filtering its INPUT so the year list follows the selected series.
import { parsePeriod } from './utils/period'
import { resolveEffectiveDataset } from './utils/resolveDataset';
import FundSeriesToggle from './components/FundSeriesToggle';
import SourceBar from './components/SourceBar';
import { citationLine } from './data/provenanceLine';
import {
  listSeries, defaultSeries, seriesId, encodeSeries, decodeSeries, SERIES_DATASETS,
  seriesPeriodTokens, resolveSeriesYear, shouldResetSeries, initialYearForEntity,
  resolveClampNote, type ClampNoteState,
} from './data/seriesSelection';
import { createRequestSequence } from './data/latestRequest';
import { showsSourceChip } from './data/sourceChipTypes';
import { outageForUrl } from './data/publisherOutages';
import PublisherOutageNotice from './components/PublisherOutageNotice';
import { SERIES_TOGGLE_COPY } from './data/fundScopeVocabulary';
import type { SeriesKey } from './data/budgetSeries';
import { resolveUrlSync } from './utils/spaUrl';
import Breadcrumb from './components/Breadcrumb';
import BudgetVisualization from './components/BudgetVisualization';
import CategoryList from './components/CategoryList';
import LineItemsTable from './components/LineItemsTable';
import LinkedTransactionsPanel from './components/LinkedTransactionsPanel';
import CitiesInCountyPanel from './components/CitiesInCountyPanel';
import CitiesInStatePanel from './components/CitiesInStatePanel';
import CountiesInStatePanel from './components/CountiesInStatePanel';
import StatesInFederalPanel from './components/StatesInFederalPanel';
import { getHeroImage, getHeroBgPosition, type HeroImage } from './utils/wikiImage';
import { useEssentialsCoverage } from './utils/essentialsCoverage';
import { useTriviaCoverage } from './utils/triviaCoverage';
import { resolveFeatureIcons, resolveTriviaIcon } from './utils/featureIcons';
import { FeatureIconRow } from './components/FeatureIconRow';
import type { BudgetCategory, BudgetData, FederalContext, HydratedMunicipality, LinkedTransactionSummary, Municipality, OrgFinancialSummary } from './types/budget';
import { hasDatasets } from './data/municipalityDatasets';
import { fetchEntities, fetchEntityById, fetchEntityIndex } from './data/entityQueries';
import { panelQueryFor, parentsQueryFor } from './data/panelQueries';
import { resolveEntityParam, resolveEntityParamViaLookup, toSlug, displayLabel } from './utils/entityRouting';
import { heroSubtitle } from './data/narrativeCopy';
import { linkedTxView, LINKABLE_DATASETS, type LinkedTxStatus } from './data/linkedTransactionsView';

interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

type DatasetType = 'revenue' | 'operating' | 'salaries' | 'transactions';

// Some entities (notably state General Fund budgets) wrap every category under a
// single synthetic root node ("<Entity> General Fund Budget"). At the top level
// that root is a redundant 100% "click to start" layer, and because the icicle
// colors a branch by its root index, it also collapses every child to one color.
// Hoist the root's children to the top level so the real categories render by
// default — each with its own color — and the duplicate layer disappears.
// metadata.totalBudget is preserved (the children sum to the root total), so the
// headline amount shown above the chart is unchanged. No-op for multi-root trees
// (cities, federal, nonprofit) and for a single leaf root with no children.
function hoistSingleRoot(data: BudgetData | null): BudgetData | null {
  if (!data) return data;
  const top = data.categories ?? [];
  if (top.length === 1 && (top[0].subcategories?.length ?? 0) > 0) {
    return { ...data, categories: top[0].subcategories! };
  }
  return data;
}

// Sync all three params to URL without page reload (D-10, D-11)
// lens param only appears for the federal agency lens (Phase 45)
//
// ...and capture a $pageview when the view actually changes, because a
// pushState is invisible to PostHog. `capturePageview: true` in main.tsx fires
// once on load and never again, so before this the app reported every visitor
// against the bare host: two distinct $current_url values across 90 days, and
// no way to answer "how many people reached a budget?" — which is the
// denominator a published engagement number needed and did not have.
//
// The `changed` guard does the real work. syncURL is called from three places
// and more than once per logical navigation (selecting an entity sets state,
// which re-runs the year/dataset/lens effect below), and on a deep link the
// app resolves the entity out of a URL PostHog has already counted. Pushing
// and capturing unconditionally would inflate the very figure this fixes.
// See utils/spaUrl.ts for what counts as a change and why it compares parsed
// params rather than raw strings.
function syncURL(
  entity: Municipality, year: string, dataset: string, lens?: string,
  series?: { scope: string; basis: string },
) {
  const { search, changed } = resolveUrlSync(
    { entity: toSlug(entity), year, dataset, lens, scope: series?.scope, basis: series?.basis },
    window.location.search
  );
  if (!changed) return;
  window.history.pushState({}, '', search);
  pageview();
}

// Get display text for each dataset
function getDatasetDisplayText(type: DatasetType) {
  const texts: Record<DatasetType, { title: string; description: string; lineItemsDescription: string; transactionsDescription?: string }> = {
    revenue: {
      title: 'funds its budget',
      description: 'Each segment shows where funds come from. Tap any source to explore its breakdown.',
      lineItemsDescription: 'Detailed revenue sources showing approved and actual amounts received.'
    },
    operating: {
      title: 'spends its budget',
      description: 'Each segment shows the share of the total budget. Tap any category to explore its breakdown.',
      lineItemsDescription: 'Individual transactions showing vendors, amounts, dates, and payment details.',
      transactionsDescription: 'Individual transactions showing vendors, amounts, dates, and payment details.'
    },
    salaries: {
      title: 'compensates its workforce',
      description: 'Each segment shows department payroll. Tap any department to see position breakdowns. Department names are shown as each entity reports them to the State Controller.',
      lineItemsDescription: 'Detailed compensation showing base pay, benefits, overtime, and other pay.'
    },
    /**
     * ⚠ The copy says the breakdown is the publisher's own, because it is: a
     * root here is one cell from the register — West Hollywood's `category`,
     * LA City's `department_name`, Plano's `fundname` — carried through
     * unchanged. See scripts/lib/transactionTreeSources.mjs, where enrolment
     * is opt-in and an unchecked naming rule is refused rather than defaulted.
     */
    transactions: {
      title: 'pays its vendors',
      description: 'Each segment shows a share of the payments the government published, grouped as it groups them. Tap any group to see the payments inside it.',
      lineItemsDescription: 'Individual payments showing vendors, amounts, dates, and payment details.',
      transactionsDescription: 'Individual payments showing vendors, amounts, dates, and payment details.'
    }
  };

  return texts[type];
}

// Get dataset label for breadcrumbs
function getDatasetLabel(type: DatasetType): string {
  const labels: Record<DatasetType, string> = {
    revenue: 'Revenue',
    operating: 'Budget',
    salaries: 'Salaries',
    transactions: 'Payments'
  };
  return labels[type];
}

const isFinancialsHost = window.location.hostname === 'financials.empowered.vote';

// A grouper county (e.g. Orange County) has no budget of its own; its cities do.
function isBudgetless(entity: HydratedMunicipality): boolean {
  return (entity.available_datasets?.length ?? 0) === 0;
}

// The linked-transactions request for the category on screen, or null when there
// is nothing to load: not Money Out, not drilled in, no data yet, or a category
// or budget without the keys the lookup needs.
function linkedTxRequest(
  activeDataset: DatasetType, navigationPath: BudgetCategory[], budgetData: BudgetData | null,
): { budgetId: string; linkKey: string } | null {
  // ⚠⚠ `transactions` belongs here as much as `operating` does — arguably
  // more. A Payments root IS a group of payments, so drilling into it is the
  // entire point of the dataset; gating this on `operating` alone would have
  // shipped a breakdown whose categories could not be opened, which is the
  // defect this whole line of work exists to remove.
  if (!LINKABLE_DATASETS.has(activeDataset) || navigationPath.length === 0 || !budgetData) return null;
  const linkKey = navigationPath[navigationPath.length - 1].linkKey;
  if (!linkKey) return null;
  const budgetId = budgetData.budgetId;
  if (!budgetId) return null;
  return { budgetId, linkKey };
}

// The source chip's entity types live in data/sourceChipTypes.ts — membership of
// that set is a real defect surface (it is what failed AUSTIN-TRAVIS-01 UAT test 5),
// and only a pure module can carry a test for it.


function App() {
  const { isDark } = useTheme();
  const darkHeaderStyle = isDark ? {
    backgroundColor: '#020618',
    borderBottom: '1px solid rgba(255,255,255,0.08)',
  } : undefined;

  // Ref for auto-scrolling to chart section
  const chartSectionRef = useRef<HTMLDivElement>(null);
  // Ref for programmatically opening the YearSelector dropdown
  const yearSelectorRef = useRef<YearSelectorHandle>(null);

  // Dataset selection
  const [activeDataset, setActiveDataset] = useState<DatasetType>('operating');

  // Federal lens (Phase 45): which Money Out tree the US entity shows.
  // 'function' = budget functions (default); 'agency' = departments (federal_agency dataset)
  const [federalLens, setFederalLens] = useState<'function' | 'agency'>('function');

  // Federal scale (VIZ-05): display-only transform — loaded data is never mutated.
  const [federalScale, setFederalScale] = useState<FederalScale>('dollars');
  const [federalContextData, setFederalContextData] = useState<FederalContext | null>(null);
  // EV (nonprofit) reconciled financial summary — Phase 76. Null for non-nonprofit
  // entities and on fetch failure (graceful hide, no fallback figures).
  const [orgSummary, setOrgSummary] = useState<OrgFinancialSummary | null>(null);

  // App-level view state: resolving auth → landing or budget
  const [appView, setAppView] = useState<'resolving' | 'landing' | 'budget'>('resolving');
  const [landingReason, setLandingReason] = useState<LandingReason>({ type: 'guest' });
  // Lives here, not in the search box, so Back from a city finds it still typed.
  const [landingQuery, setLandingQuery] = useState('');
  // Set when a `?entity=` slug resolved through an alias — a name the entity
  // used to be published under. Null for every ordinary load, so the banner
  // costs nothing to the 99.99% of links that were never renamed.
  const [aliasNotice, setAliasNotice] = useState<{ requested: string; currentName: string } | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  // False until the start-up session check finishes (utils/auth.ts initAuth).
  // Until then the header shows no account menu at all, so a signed-in
  // visitor never sees "Sign in" flash (security audit F6-04).
  const [authChecked, setAuthChecked] = useState(false);

  // Entity state
  // The lean index (id, name, state, entity_type, county_id, has_data) that
  // backs the entity switcher and the landing search. NOT fetched on page
  // load — `loadIndex` is wired to the switcher's first open and to the
  // landing view's render, so the 1,127 KB request only happens when one of
  // those is actually shown. `fetchEntityIndex` memoizes its promise, so
  // calling `loadIndex` from both triggers still issues at most one request.
  //
  // ⚠ Cast, not typed as `EntityIndexRow[]`. A lean row is missing fields
  // (`population`, `available_datasets`, ...) that `Municipality` declares
  // required-ish elsewhere, and EntitySwitcher/AlphaLanding both take
  // `Municipality[]` and hand rows straight to `onEntityChange`/
  // `onNavigateToCity` → `hydrateMunicipality(m: Municipality)`. Typing this
  // state as `EntityIndexRow[]` would cascade that type through both
  // component prop signatures and every callback between them for no runtime
  // change — `hydrateMunicipality` only reads `available_datasets`, which a
  // lean row correctly lacks either way. Left as a cast; see Finding 1's fix
  // in `hydrateMunicipality` for the actual bug this shape caused.
  const [entityIndex, setEntityIndex] = useState<Municipality[]>([]);
  // True from the moment `loadIndex()` is called until its promise settles.
  // NOT inferred from `entityIndex.length === 0` — that can't distinguish
  // "still loading" from "genuinely fetched, zero rows", and the switcher and
  // the landing search each used to read an empty index as "no jurisdictions
  // match" while it was still in flight. See Finding 4.
  const [indexLoading, setIndexLoading] = useState(false);
  // Split in two so the landing trigger below can raise the loading flag during
  // render and start only the fetch from its effect. The switcher's
  // `onFirstOpen` is an event handler, so it does both at once.
  const startIndexFetch = useCallback(() => {
    fetchEntityIndex()
      .then(rows => setEntityIndex(rows as unknown as Municipality[]))
      .catch(() => setEntityIndex([]))
      .finally(() => setIndexLoading(false));
  }, []);
  const loadIndex = useCallback(() => {
    setIndexLoading(true);
    startIndexFetch();
  }, [startIndexFetch]);
  // ⚠⚠ HYDRATED, not a bare list entry. The list is fetched with
  // `?datasets=summary` and carries no `available_datasets`, so every read
  // below — the series picker, the year picker, the dataset tabs — would see
  // an entity with NO DATA rather than throw. The type makes that a compile
  // error instead; `hydrateMunicipality` is the only way to produce one.
  const [selectedEntity, setSelectedEntity] = useState<HydratedMunicipality | null>(null);

  // Parent jurisdictions + whatever the current page's panels need. Both are
  // narrow queries; neither is the 8,149-row list.
  const [parentPool, setParentPool] = useState<Municipality[]>([]);
  const [panelPool, setPanelPool] = useState<Municipality[]>([]);

  // ⚠ Pools are cleared only when the new entity has NO query. One that has a
  // query keeps the previous pool until its own fetch lands, as it always has.
  // The clear happens during render (useAdjustOnChange), the fetch in the effect.
  useAdjustOnChange([selectedEntity], () => {
    if (!parentsQueryFor(selectedEntity)) setParentPool([]);
  });
  useEffect(() => {
    const q = parentsQueryFor(selectedEntity);
    if (!q) return;
    let live = true;
    fetchEntities(q).then(rows => { if (live) setParentPool(rows); }).catch(() => { if (live) setParentPool([]); });
    return () => { live = false; };
  }, [selectedEntity]);

  // The landing page's search needs the index too, and it never opens the
  // switcher to trigger `onFirstOpen` — so fire the same (memoized) load the
  // moment the landing view is the one on screen. ⚠ On EVERY arrival at the
  // landing view, not just the first: fetchEntityIndex forgets a failed
  // request, so this is also the retry.
  useAdjustOnChange([appView], () => {
    if (appView === 'landing') setIndexLoading(true);
  });
  useEffect(() => {
    if (appView === 'landing') startIndexFetch();
  }, [appView, startIndexFetch]);

  useAdjustOnChange([selectedEntity], () => {
    if (!selectedEntity || !panelQueryFor(selectedEntity)) setPanelPool([]);
  });
  useEffect(() => {
    if (!selectedEntity) return;
    const q = panelQueryFor(selectedEntity);
    if (!q) return;
    let live = true;
    fetchEntities(q).then(rows => { if (live) setPanelPool(rows); }).catch(() => { if (live) setPanelPool([]); });
    return () => { live = false; };
  }, [selectedEntity]);

  // The county parent, fetched by id — the one jurisdiction not covered by
  // parentsQuery()'s federal+states fetch.
  const [countyParent, setCountyParent] = useState<Municipality | null>(null);
  // ⚠ Cleared BEFORE the fetch starts, not just on failure. Otherwise the
  // PREVIOUS entity's county survives in state for one round trip, and the
  // breadcrumb names and links to a government that is not this entity's
  // parent until the fetch resolves.
  useAdjustOnChange([selectedEntity?.county_id], () => setCountyParent(null));
  useEffect(() => {
    const id = selectedEntity?.county_id;
    if (!id) return;
    let live = true;
    fetchEntityById(id)
      .then(row => { if (live) setCountyParent(row); })
      .catch(() => { if (live) setCountyParent(null); });
    return () => { live = false; };
  }, [selectedEntity?.county_id]);

  const [selectedYear, setSelectedYear] = useState('2025');

  // SCOPE-03: which published series the reader is looking at. `null` means "not
  // chosen yet" and resolves to defaultSeries(), so first paint is unchanged.
  const [selectedSeries, setSelectedSeries] = useState<SeriesKey | null>(null);
  // Set when the chosen series has no row for a dataset at this year. Keyed by
  // dataset so Money In and Money Out report independently (Longview, spec §3.1).
  const [absentDatasets, setAbsentDatasets] = useState<Record<string, boolean>>({});
  // Set when switching series stranded the selected year outside its coverage.
  // ⚠ The note and the year it moved the reader TO are one piece of state. Held
  // apart, the note could not survive the re-render its own move triggers — see
  // resolveClampNote, and UAT 2026-08-22 (G5).
  const [clampState, setClampState] = useState<ClampNoteState>({ note: null, movedTo: null });
  const yearClampNote = clampState.note;

  // ⚠ One sequence per loader effect. Both effects can have two loads in flight
  // for the same view (pick an uncovered year, get clamped), and the second is
  // usually served from cache while the first is still on the network — so
  // without these the stale response lands last and stamps its own state over
  // the good one. UAT 2026-08-22 (G6). See data/latestRequest.ts.
  // Lazy state with no setter: created once, the same object on every render.
  const [tilesSequence] = useState(createRequestSequence);
  const [chartSequence] = useState(createRequestSequence);

  const [budgetData, setBudgetData] = useState<BudgetData | null>(null);
  const [operatingBudgetData, setOperatingBudgetData] = useState<BudgetData | null>(null);
  const [revenueData, setRevenueData] = useState<BudgetData | null>(null);
  const [salariesData, setSalariesData] = useState<BudgetData | null>(null);
  /** The check-register total for the Payments tile. */
  const [transactionsData, setTransactionsData] = useState<BudgetData | null>(null);
  const [allFundsRequirementsData, setAllFundsRequirementsData] = useState<BudgetData | null>(null);
  const [loading, setLoading] = useState(false);
  const [budgetLoadError, setBudgetLoadError] = useState(false);
  const [navigationPath, setNavigationPath] = useState<BudgetCategory[]>([]);
  const [linkedTransactions, setLinkedTransactions] = useState<LinkedTransactionSummary | null>(null);
  // ⚠⚠ The SUMMARY alone cannot say whether a request is in flight: `null`
  // meant "not started", "loaded, none found" AND "failed", and the view read
  // all three as loading, so a leaf with no transactions spun forever.
  const [linkedTxStatus, setLinkedTxStatus] = useState<LinkedTxStatus>('idle');
  const [heroImage, setHeroImage] = useState<HeroImage | null>(null);

  // Resolve the hero banner (shared bucket → Wikipedia fallback) when entity changes
  // Cleared while the new one loads.
  useAdjustOnChange([selectedEntity], () => {
    if (selectedEntity) setHeroImage(null);
  });
  useEffect(() => {
    if (!selectedEntity) return;
    getHeroImage(selectedEntity).then(setHeroImage);
  }, [selectedEntity]);

  // Resolve Essentials + CTC coverage for the current entity — the tethered
  // feature-icon row (Phase 126 / 134). data-essentials-coverage below.
  const essentialsCoverage = useEssentialsCoverage(selectedEntity);
  const triviaCoverage = useTriviaCoverage(selectedEntity);
  // Fixed display order: Essentials chip first, then CTC.
  const triviaIcon = resolveTriviaIcon(triviaCoverage);
  const featureIcons = [
    ...resolveFeatureIcons(essentialsCoverage),
    ...(triviaIcon ? [triviaIcon] : []),
  ];

  // Update page title when entity changes
  useEffect(() => {
    if (!selectedEntity) {
      document.title = isFinancialsHost ? 'Empowered Vote Finances' : 'Treasury Tracker';
      return;
    }
    if (selectedEntity.entity_type === 'nonprofit') {
      document.title = `${selectedEntity.name} Finances`;
    } else {
      document.title = `${selectedEntity.name} ${selectedYear} Budget | Treasury Tracker`;
    }
  }, [selectedEntity, selectedYear]);

  // SCOPE-03: the series this entity actually has, widest and best-evidenced first.
  // ⚠ Declared ABOVE availableYears, which now depends on it. `const` is not
  // hoisted, so the reverse order fails `tsc -b` with use-before-declaration.
  const availableSeries = useMemo(
    () => (selectedEntity ? listSeries(selectedEntity.available_datasets) : []),
    [selectedEntity],
  );

  // ⚠ THE DEFAULT IS SEEDED ONCE PER ENTITY AND HELD — it must NOT be recomputed
  // when the reader changes tab.
  //
  // `defaultSeries` takes a dataset, so deriving it live from `activeDataset`
  // means switching between Money In and Money Out silently switches SERIES too,
  // which is exactly what the shared selection exists to prevent. Measured on
  // Plano TX: landing on Money Out gives `unknown · adopted` (operating FY2019–25,
  // revenue FY2019/20/22); clicking Money In recomputed the default for `revenue`,
  // jumped to `unknown · basis not established` — which has NO operating rows at
  // all — and blanked BOTH tiles. Seeding from whichever dataset the reader
  // arrives on preserves first paint without that coupling.
  //
  const [defaultSeriesSeed, setDefaultSeriesSeed] = useState<SeriesKey | null>(null);

  // The series in force: the reader's choice if they made one and it still exists
  // for this entity, otherwise the seeded default.
  const effectiveSeries = useMemo(() => {
    if (!selectedEntity) return null;
    if (selectedSeries) {
      const stillHere = availableSeries.some((s) => s.id === seriesId(selectedSeries));
      if (stillHere) return selectedSeries;
    }
    return defaultSeriesSeed;
  }, [selectedEntity, selectedSeries, availableSeries, defaultSeriesSeed]);

  // AUDIT-GRADE §5.2 — the source bar needs the series ITSELF, not just its
  // label: its `auditGrade` (over-disclosed across the series' datasets by
  // weakestGrade) and its coverage `span`.
  const effectiveSeriesInfo = useMemo(
    () => availableSeries.find(
      (s) => effectiveSeries && s.id === seriesId(effectiveSeries)) ?? null,
    [availableSeries, effectiveSeries],
  );

  const effectiveSeriesLabel = effectiveSeriesInfo?.label ?? '';

  // SCOPE-03: the selection does NOT persist across entities — a series Modesto
  // has, Natick will not, and carrying it over drops the reader into an absent
  // state on arrival. Each entity resolves its own default. Spec §5.
  //
  // ⚠ Keyed on the entity ONLY. Adding activeDataset here would re-seed on every
  // tab change and reintroduce the Plano defect described above.
  // ⚠ Reset on a real CHANGE of entity, never on first sight. Keyed on the entity
  // VALUE this also fired once on mount, AFTER the URL-restore batch had decoded
  // ?scope=&basis= for the SAME entity — wiping the restored selection, so the URL
  // sync dropped both params and a shared link showed a different series than the
  // one sent. The year was already resolved from the URL, so the page rendered
  // FY2025 adopted figures under an "All Funds · actuals, FY 2024" label.
  // Found by UAT 2026-08-21; the predicate is tested in seriesSelection.test.ts.
  //
  // ⚠ Seeded during render (useAdjustOnChange), so it reads the tab of the SAME
  // render that brought the entity: on a deep link that is the URL-restore
  // batch's ?dataset=, which is what makes the Plano rule hold on arrival.
  useAdjustOnChange([selectedEntity] as const, ([previousEntity]) => {
    if (shouldResetSeries(previousEntity?.id ?? null, selectedEntity?.id ?? null)) {
      setSelectedSeries(null);
    }
    setDefaultSeriesSeed(
      selectedEntity ? defaultSeries(selectedEntity.available_datasets, activeDataset) : null,
    );
  });

  // Derive available years and datasets from selected entity
  // Period tokens: annual years descending, with the FY1976 Transition Quarter
  // (a period_label row) inserted right after '1976'. Non-federal entities have
  // no period_label rows, so this is a plain descending year list for them.
  //
  // SCOPE-03: the list follows the chosen series. Offering years the series does
  // not cover would land the reader on an absent state that reads as a bug rather
  // than a fact. Years belonging only to a non-series dataset (salaries) are kept
  // so the Employees tab stays reachable.
  const availableYears = useMemo(() => {
    if (!selectedEntity) return [];
    return seriesPeriodTokens(selectedEntity.available_datasets, effectiveSeries);
  }, [selectedEntity, effectiveSeries]);

  // SCOPE-03: picking a series can strand the selected year outside it. Move to
  // the nearest covered year and record what happened, so the reader is told
  // rather than silently relocated.
  //
  // ⚠ The decision CANNOT be made against `availableYears`. That list keeps years
  // held only by a non-series dataset so the Employees tab stays reachable, so for
  // Anaheim — budget series FY2003–24 and FY2025–26, salaries FY2009–24 — FY2024 is
  // in the list while the adopted series has no operating row for it. This guard
  // used to see an available year, return early, and leave the reader on a blank
  // tile whose copy told them to choose the set they had just chosen. Found by UAT
  // 2026-08-21. `resolveSeriesYear` judges a budget dataset on the rows the series
  // has FOR IT; its tests are in seriesSelection.test.ts, and App.dom.test.tsx
  // pins what the reader sees.
  //
  // ⚠ Adjusted during render, so the stranded year is never committed: no URL
  // push and no budget request for a year the series cannot show. The note's
  // survival across its own move is still resolveClampNote's job (G5).
  useAdjustOnChange(
    [selectedEntity, effectiveSeries, activeDataset, selectedYear, effectiveSeriesLabel],
    () => {
      if (!selectedEntity) return;
      const { token, moved } = resolveSeriesYear(
        selectedEntity.available_datasets, effectiveSeries, activeDataset, selectedYear);
      const note = SERIES_TOGGLE_COPY.yearClamped(selectedYear, token, effectiveSeriesLabel);
      setClampState((prev) => resolveClampNote(prev, moved, token, note, selectedYear));
      if (moved) setSelectedYear(token);
    },
  );

  const availableDatasetTypes = useMemo(() => {
    if (!selectedEntity) return ['operating', 'revenue', 'salaries'];
    return [...new Set(
      selectedEntity.available_datasets
        .filter(d => d.fiscal_year === parsePeriod(selectedYear).fiscalYear)
        .map(d => d.dataset_type)
        .filter(t => t !== 'all_funds_requirements' && t !== 'federal_agency')
    )];
  }, [selectedEntity, selectedYear]);

  // Helper: navigate directly to an entity (used by landing page and auth routing)
  const navigateToEntity = useCallback(async (entity: Municipality) => {
    // ⚠ Hydrate FIRST. initialYearForEntity reads per-row datasets, and a
    // summarised list entry would give it nothing to choose from.
    const full = await hydrateMunicipality(entity);
    // ⚠ NOT the newest row — the newest year the DEFAULT series can render.
    // See initialYearForEntity: an adopted FY2025–26 series made the old rule
    // land on a year the default actuals series has no row for.
    const year = initialYearForEntity(full.available_datasets, null);
    setSelectedEntity(full);
    setSelectedYear(year);
    setAppView('budget');
    syncURL(full, year, 'operating');
  }, []);

  // Counts navigations (first load, Back, Forward) so only the newest one may
  // set state when its lookups finish.
  const routeSeq = useRef(0);

  // Show the budget view a `?entity=` URL names: on first load (a shared or
  // bookmarked link) and on Back/Forward (#281). `isCurrent` is false once a
  // newer navigation has started, so a slow lookup cannot overwrite it.
  const routeToEntityParam = useCallback(async (
    params: URLSearchParams, entityParam: string, isCurrent: () => boolean,
  ) => {
    const yearParam = params.get('year');
    const datasetParam = params.get('dataset');

    // ⚠ Aliases are fetched ALONGSIDE the list, not after it misses: the
    // request is tiny and a second serial round trip would sit in front of
    // every renamed entity's first paint. listEntityAliases() resolves to []
    // on any failure, so this cannot delay or break a link that already works.
    //
    // FALLBACK ONLY. Parents, panels, and the entity switcher now fetch their
    // own slices (see panelQueries.ts / the lean index), so nothing on a
    // normal load needs this. It still exists as (1) the not-found path — an
    // unresolvable slug must land on the searchable landing page, not a
    // blank — and (2) the deploy-order safety net: today's production API
    // ignores `?slug=` on an unknown value and returns the full list, and the
    // resolver re-derives `toSlug` on the returned row rather than trusting
    // the server filter, so a drift surfaces as an honest "not found" rather
    // than the wrong government's budget (TT #158).
    const viaFullList = () =>
      Promise.all([listMunicipalities(), listEntityAliases()]).then(([list, aliases]) => {
        // ⚠ An unmatched slug must NOT resolve to another entity. It used to
        // fall back to Bloomington, IN (then list[0]), so a stale or renamed
        // link silently rendered the wrong government's budget with nothing on
        // the page saying so. See utils/entityRouting.ts.
        return resolveEntityParam(list, entityParam, aliases);
      });

    // ⚠⚠ FAST PATH — every host. This used to be gated on
    // financials.empowered.vote because TT's parents and panels needed the
    // full list; they no longer do (tasks 4-7 moved every consumer onto
    // narrow queries), so every host now tries the slug lookup first and
    // only falls through to viaFullList() when it does not resolve.
    //
    // ⚠ Any failure, and anything short of a resolved entity, FALLS BACK to
    // the full list. So the worst case is the load time we already had, and
    // the not-found landing keeps the searchable list it has today.
    const viaSlugLookup = () =>
      Promise.all([listMunicipalitiesBySlug(entityParam), listEntityAliases()]).then(
        ([requested, aliases]) =>
          resolveEntityParamViaLookup(requested, entityParam, aliases, listMunicipalitiesBySlug)
      );

    let resolution: Awaited<ReturnType<typeof viaFullList>> | null = null;
    try {
      const fast = await viaSlugLookup();
      if (fast.kind !== 'not_found') resolution = fast;
    } catch {
      // fall through to the full list
    }
    if (!resolution) resolution = await viaFullList();
    if (!isCurrent()) return;
    if (resolution.kind === 'not_found') {
      setLandingReason({ type: 'entity_not_found', slug: resolution.slug });
      setAppView('landing');
      return;
    }
    // ⚠ Cleared first: Back from an aliased link to another entity must not
    // carry the old banner along.
    setAliasNotice(null);
    // A retired slug resolved through an alias. Canonicalise the address bar
    // so the next copy of this link carries the current slug, and tell the
    // reader why the name on the page is not the name they asked for —
    // silence here would be the same "looks authoritative, is not what you
    // asked for" failure that the not_found rule exists to prevent, even
    // though an alias (unlike the old fallback) is an exact identity.
    if (resolution.kind === 'aliased') {
      const url = new URL(window.location.href);
      url.searchParams.set('entity', resolution.canonicalSlug);
      window.history.replaceState({}, '', url);
      setAliasNotice({
        // The published NAME, not the slug — "Birchwood is now published as
        // Birchwood Village" says something; "birchwood-mn is" does not.
        // Still run through displaySlug: it is a length and control-character
        // guard on a value that reached us over the network.
        requested: displayLabel(resolution.requestedLabel),
        currentName: resolution.entity.name,
      });
    }
    // ⚠ Hydrate before ANY of the year/dataset resolution below reads it.
    const entity = await hydrateMunicipality(resolution.entity);
    if (!isCurrent()) return;
    setSelectedEntity(entity);

    // Resolved as a local so ?dataset= can be validated against availability
    // for that specific year (REVUX-02 fix). ⚠ An explicit ?year= still wins;
    // otherwise land on what the DEFAULT series can render, not the newest row.
    const resolvedYear = initialYearForEntity(entity.available_datasets, yearParam);
    setSelectedYear(resolvedYear);
    // Validate ?dataset= against the entity's actual availability for the
    // resolved year — falls back to 'operating' for garbage params, missing
    // datasets, or operating-only nodes (e.g. NASBO states). Both guards:
    // (1) static allow-list [operating|revenue|salaries], (2) availability.
    const resolvedYearTypes = entity.available_datasets
      .filter(d => d.fiscal_year === parsePeriod(resolvedYear).fiscalYear)
      .map(d => d.dataset_type)
      .filter(t => t !== 'all_funds_requirements' && t !== 'federal_agency');
    setActiveDataset(resolveEffectiveDataset(resolvedYearTypes, datasetParam));
    // SCOPE-03: restore a deep-linked series. decodeSeries returns null for
    // anything invalid, or for a series this entity does not have, which
    // leaves the default in force rather than erroring.
    setSelectedSeries(decodeSeries(
      params.get('scope'), params.get('basis'),
      listSeries(entity.available_datasets),
    ));
    // Both ways, not only 'agency': Back must also undo a lens change.
    setFederalLens(params.get('lens') === 'agency' && entity.entity_type === 'federal' ? 'agency' : 'function');
    setAppView('budget');
  }, []);

  // On mount: resolve the ?entity= slug (or auth, when there is none), then
  // route. Neither path fetches the full municipality list unconditionally
  // any more — see the two branches below for what each actually needs.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const entityParam = params.get('entity') ?? (isFinancialsHost ? 'empowered-vote-ca' : null);

    // If a URL entity param is present, bypass auth routing entirely (shared/bookmarked link).
    // The session check still runs, in parallel, only to fill in the account menu.
    if (entityParam) {
      initAuth()
        .then(() => setIsAuthenticated(Boolean(getToken())))
        .catch(() => {})
        .finally(() => setAuthChecked(true));
      const seq = ++routeSeq.current;
      routeToEntityParam(params, entityParam, () => routeSeq.current === seq)
        .catch(() => setAppView('budget'));
      return;
    }

    // No URL param — run auth-based routing.
    //
    // ⚠ NO full-list fetch upfront. `municipalities` used to be populated here
    // and held for the rest of the session, but its only real reader was the
    // city match below — everything else that touched it was write-only. Auth
    // resolution runs first; the (possibly 3.05 MB, API-dependent) city fetch
    // only happens for the one path that actually needs it — a Connected/
    // Empowered reader with a jurisdiction on file — and even then it is
    // narrowed to their own state.
    resolveToken().then(async (token) => {
      setAuthChecked(true);
      // Unauthenticated — full access, manual city search
      if (!token) {
        setLandingReason({ type: 'guest' });
        setAppView('landing');
        return;
      }

      const session = await fetchUserSession(token);

      // Profile unreadable — route as a guest. Still signed in if the token
      // survived: a 5xx or network failure never signs anyone out; a token the
      // cookie could not renew has already been cleared.
      if (!session) {
        setIsAuthenticated(Boolean(getToken()));
        setLandingReason({ type: 'guest' });
        setAppView('landing');
        return;
      }

      setIsAuthenticated(true);

      // Stitch this person across every EV app with analyticsId, never the
      // account id (ev-cto P10-02). No analyticsId = no identify.
      if (session.analyticsId) {
        identify(session.analyticsId);
      }

      // Inform tier — full access, manual city search (same as guest)
      if (session.tier === 'inform') {
        setLandingReason({ type: 'guest' });
        setAppView('landing');
        return;
      }

      // Connected/Empowered but no address on file
      if (!session.jurisdiction?.city || !session.jurisdiction?.state) {
        setLandingReason({ type: 'no_location' });
        setAppView('landing');
        return;
      }

      // Try to match their city to a treasury city. Narrowed to the reader's
      // own state — the match below still checks name+state+hasDatasets
      // itself, so an API that ignores `?state=` and returns everything is
      // still matched correctly (see fetchEntities' predicate contract).
      const cityNorm = session.jurisdiction.city.trim().toLowerCase();
      const stateNorm = session.jurisdiction.state.trim().toUpperCase();
      // ⚠⚠ NOT caught here. A caught-and-emptied `candidates` is indistinguishable
      // from a real zero-result state fetch, and falls through to
      // `city_not_available` — "We don't have {city} in Treasury Tracker yet.",
      // a definite coverage claim, on what may just be a network error. Letting
      // the rejection propagate to the outer `.catch()` below sends a failure to
      // the honest guest/search landing instead, exactly as it did before this
      // fetch existed (when this call sat inside the mount `Promise.all`). Do
      // NOT re-wrap this in a local catch.
      const candidates = await fetchEntities({ state: stateNorm });
      const match = candidates.find(
        m =>
          m.name.trim().toLowerCase() === cityNorm &&
          m.state.trim().toUpperCase() === stateNorm &&
          hasDatasets(m)
      );

      if (match) {
        // Auto-navigate to their city
        navigateToEntity(match);
      } else {
        // City not in treasury yet
        setLandingReason({
          type: 'city_not_available',
          cityName: session.jurisdiction.city,
          state: session.jurisdiction.state,
        });
        setAppView('landing');
      }
    }).catch(() => {
      // On any error, fall through to guest landing rather than a broken state
      setAuthChecked(true);
      setLandingReason({ type: 'guest' });
      setAppView('landing');
    });
  }, [navigateToEntity, routeToEntityParam]);

  // The start-up session check could not reach the accounts API: nobody was
  // signed out, we just could not ask. Ask again when the tab comes back or
  // the network returns, and show the signed-in state if the cookie answers.
  // No re-routing: the reader may already be on a city.
  useEffect(() => watchForSessionReturn((token) => {
    setIsAuthenticated(true);
    setAuthChecked(true);
    fetchUserSession(token)
      .then((s) => { if (s?.analyticsId) identify(s.analyticsId); })
      .catch(() => {});
  }), []);

  // Back and Forward (#281). Every view change is a history.pushState (see
  // syncURL), so without this listener Back changed the address bar and left
  // the old view on screen. A URL without an entity is the search landing;
  // its query is kept in `landingQuery`, so the search comes back as typed.
  // ⚠ No auth routing here: a signed-in reader whose city auto-opened would
  // be sent straight forward again, and Back would look broken.
  useEffect(() => {
    const onPopState = () => {
      const seq = ++routeSeq.current;
      const params = new URLSearchParams(window.location.search);
      const entityParam = params.get('entity') ?? (isFinancialsHost ? 'empowered-vote-ca' : null);
      if (!entityParam) {
        setAppView('landing');
        return;
      }
      routeToEntityParam(params, entityParam, () => routeSeq.current === seq)
        .catch(() => setAppView('budget'));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [routeToEntityParam]);

  // All-funds requirements is cleared when this year has none; a year that has
  // one keeps the previous figure until its own load lands, as it always has.
  useAdjustOnChange([selectedYear, selectedEntity, effectiveSeries], () => {
    if (!selectedEntity) return;
    const yearNum = parsePeriod(selectedYear).fiscalYear;
    const hasAllFundsRequirements = selectedEntity.available_datasets.some(
      d => d.fiscal_year === yearNum && d.dataset_type === 'all_funds_requirements');
    if (!hasAllFundsRequirements) setAllFundsRequirementsData(null);
  });

  // Load operating budget and revenue totals for info cards (only if entity has that data)
  useEffect(() => {
    if (!selectedEntity) return;
    const { fiscalYear: yearNum, periodLabel } = parsePeriod(selectedYear);
    const entityDatasets = selectedEntity.available_datasets.filter(d => d.fiscal_year === yearNum);
    const hasOperating = entityDatasets.some(d => d.dataset_type === 'operating');
    const hasRevenue = entityDatasets.some(d => d.dataset_type === 'revenue');
    const hasSalaries = entityDatasets.some(d => d.dataset_type === 'salaries');
    const hasTransactions = entityDatasets.some(d => d.dataset_type === 'transactions');
    const hasAllFundsRequirements = entityDatasets.some(d => d.dataset_type === 'all_funds_requirements');

    // SCOPE-03: an absent series is a FACT about this series, not a failure, so it
    // resolves to null here and is reported per dataset below. Only real failures
    // propagate to the catch.
    const absentToNull = (e: unknown) => {
      if (e instanceof SeriesAbsentError) return null;
      throw e;
    };

    const promises: Promise<BudgetData | null>[] = [
      hasOperating
        ? loadBudgetData(yearNum, selectedEntity.name, selectedEntity.state, 'operating', periodLabel, effectiveSeries, selectedEntity)
            .catch(absentToNull)
        : Promise.resolve(null),
      hasRevenue
        ? loadBudgetData(yearNum, selectedEntity.name, selectedEntity.state, 'revenue', periodLabel, effectiveSeries, selectedEntity)
            .catch(absentToNull)
        : Promise.resolve(null),
      hasSalaries
        // Salaries is NOT a series dataset — see SERIES_DATASETS in seriesSelection.ts.
        // Passing a series would make pickBudgetForSeries hunt for an impossible match.
        ? loadBudgetData(yearNum, selectedEntity.name, selectedEntity.state, 'salaries', periodLabel, null, selectedEntity)
        : Promise.resolve(null),
      hasTransactions
        // ⚠ Not a series dataset either: a check register has no fund scope or
        // basis to choose between — every transactions row carries
        // fund_scope 'unknown' and basis 'unknown'. Passing a series would
        // make pickBudgetForSeries hunt for a match that cannot exist.
        ? loadBudgetData(yearNum, selectedEntity.name, selectedEntity.state, 'transactions', periodLabel, null, selectedEntity)
        : Promise.resolve(null),
    ];

    const isLatestTiles = tilesSequence.claim();

    Promise.all(promises)
      .then(([operating, revenue, salaries, transactions]) => {
        // A superseded year's response must never stamp state — see G6.
        if (!isLatestTiles()) return;
        setOperatingBudgetData(hoistSingleRoot(operating));
        setRevenueData(hoistSingleRoot(revenue));
        setSalariesData(salaries);
        setTransactionsData(transactions);
        // Recorded per dataset so Money In and Money Out report independently —
        // Longview selects one series and loses the other tile (spec §3.1).
        setAbsentDatasets({
          operating: hasOperating && operating === null,
          revenue: hasRevenue && revenue === null,
        });
      })
      .catch(error => {
        if (!isLatestTiles()) return;
        console.error('Failed to load dataset totals:', error);
        setOperatingBudgetData(null);
        setRevenueData(null);
        setSalariesData(null);
        setTransactionsData(null);
        setAbsentDatasets({});
      });

    // Load all_funds_requirements separately so a failure never affects the main data loads
    if (hasAllFundsRequirements) {
      // Not a series dataset — pass null, same reason as salaries above.
      loadBudgetData(yearNum, selectedEntity.name, selectedEntity.state, 'all_funds_requirements', periodLabel, null, selectedEntity)
        .then(data => setAllFundsRequirementsData(data))
        .catch(() => setAllFundsRequirementsData(null));
    }
  }, [selectedYear, selectedEntity, effectiveSeries, tilesSequence]);

  // Load main budget data when dataset, year, entity, or federal lens changes.
  // The agency lens substitutes the federal_agency dataset for 'operating' —
  // tab state stays 'operating' (the lens is a view of Money Out, not a tab).
  //
  // The resets happen during render (useAdjustOnChange); the effect only loads.
  // ⚠ budgetData is NOT cleared when a load starts: the previous chart stays
  // under the loading overlay until the new one lands, as it always has.
  useAdjustOnChange([activeDataset, selectedYear, selectedEntity, federalLens, effectiveSeries], () => {
    if (!selectedEntity) return;
    // Budget-less entities (e.g. a grouper county like Orange County, whose cities
    // carry the data) have nothing to load — render the directory, not an error.
    // Attempting a load would throw "No budget found" and trip the error screen.
    if (isBudgetless(selectedEntity)) {
      setBudgetData(null);
      setBudgetLoadError(false);
      setLoading(false);
      setNavigationPath([]);
      return;
    }
    setLoading(true);
    setBudgetLoadError(false);
    setNavigationPath([]);
  });
  useEffect(() => {
    if (!selectedEntity || isBudgetless(selectedEntity)) return;
    const requestDataset =
      selectedEntity.entity_type === 'federal' && activeDataset === 'operating' && federalLens === 'agency'
        ? 'federal_agency'
        : activeDataset;

    const { fiscalYear, periodLabel } = parsePeriod(selectedYear);
    // SCOPE-03: only the series datasets carry a series; federal_agency, salaries
    // and all_funds_requirements are outside the series model.
    const seriesForRequest =
      requestDataset === 'operating' || requestDataset === 'revenue' ? effectiveSeries : null;
    const isLatestChart = chartSequence.claim();

    loadBudgetData(fiscalYear, selectedEntity.name, selectedEntity.state, requestDataset, periodLabel, seriesForRequest, selectedEntity)
      .then(data => {
        if (!isLatestChart()) return;
        setBudgetData(hoistSingleRoot(data));
        setLoading(false);
      })
      .catch(error => {
        if (!isLatestChart()) return;
        // An absent series is not a load failure — the chart renders empty and the
        // tile note explains why. Only real failures trip the error screen.
        if (error instanceof SeriesAbsentError) {
          setBudgetData(null);
          setLoading(false);
          setBudgetLoadError(false);
          return;
        }
        console.error(`Failed to load ${requestDataset} data:`, error);
        setBudgetData(null);
        setLoading(false);
        setBudgetLoadError(true);
      });
  }, [activeDataset, selectedYear, selectedEntity, federalLens, effectiveSeries, chartSequence]);

  // Entity change handler — computes effective year BEFORE triggering data load (avoids Pitfall 1)
  const handleEntityChange = useCallback(async (listEntry: Municipality) => {
    // ⚠ Hydrate FIRST. Every read below is per-row detail the summarised list
    // does not carry, and an unhydrated entry would resolve to "no years, no
    // datasets" — which renders as an empty entity rather than an error.
    const entity = await hydrateMunicipality(listEntry);
    // Keep the current year only if the new entity's DEFAULT series can render it;
    // otherwise land where that series actually has data. Passing selectedYear as
    // the requested year preserves 'stay put when possible' — initialYearForEntity
    // honours it when the entity has that year at all.
    const operatingYears = [...new Set(
      entity.available_datasets.filter(d => d.dataset_type === 'operating').map(d => d.fiscal_year)
    )].sort((a, b) => b - a);
    const currentHasOperating = operatingYears.includes(parsePeriod(selectedYear).fiscalYear);
    const effectiveYear = currentHasOperating
      ? selectedYear
      : initialYearForEntity(entity.available_datasets, null);

    // Check if current dataset is available for new entity in effective year.
    // Uses the shared helper so both the mount path and handleEntityChange
    // apply the same two-guard logic (static allow-list + availability).
    const entityDatasets = entity.available_datasets
      .filter(d => d.fiscal_year === parsePeriod(effectiveYear).fiscalYear)
      .map(d => d.dataset_type)
      .filter(t => t !== 'all_funds_requirements' && t !== 'federal_agency');
    const effectiveDataset = resolveEffectiveDataset(entityDatasets, activeDataset);

    setSelectedEntity(entity);
    setSelectedYear(effectiveYear);
    setActiveDataset(effectiveDataset as DatasetType);
    setFederalLens('function'); // lens/scale are per-visit; reset when leaving/entering entities
    setFederalScale('dollars');
    syncURL(entity, effectiveYear, effectiveDataset);
    track('treasury_entity_selected', { entity: entity.name, level: entity.entity_type });
  }, [selectedYear, activeDataset]);

  // Federal context for scale denominators (cached fetch; FederalLanding shares it)
  useEffect(() => {
    if (selectedEntity?.entity_type !== 'federal') return;
    loadFederalContext().then(setFederalContextData).catch(() => { /* per-taxpayer mode simply hides */ });
  }, [selectedEntity]);

  // EV (nonprofit) reconciled financial summary — Phase 76. Fetch per entity+year;
  // null for any non-nonprofit entity (never leaks across entities) and on failure.
  useAdjustOnChange([selectedEntity, selectedYear], () => {
    if (selectedEntity?.entity_type !== 'nonprofit') setOrgSummary(null);
  });
  useEffect(() => {
    if (selectedEntity?.entity_type !== 'nonprofit') return;
    loadOrgFinancialSummary(selectedEntity.id, parsePeriod(selectedYear).fiscalYear)
      .then(setOrgSummary)
      .catch(() => setOrgSummary(null));
  }, [selectedEntity, selectedYear]);

  // Per-YEAR per-capita denominators (Phase 50 fix): population + returns vary by the
  // selected fiscal year (federal_context_metrics population_fyN / tax_returns_filed_fyN).
  // The Transition Quarter and any year missing a denominator get null → that scale is
  // hidden/disabled (never divide a year by another year's count).
  const federalDenominators = useMemo(() => {
    if (selectedEntity?.entity_type !== 'federal') return null;
    const { fiscalYear, periodLabel } = parsePeriod(selectedYear);
    if (periodLabel) return { population: 0, populationYear: fiscalYear, taxReturns: null, taxReturnsLabel: null };
    const m = federalContextData?.metrics;
    return {
      population: m?.[`population_fy${fiscalYear}`]?.value ?? 0,
      populationYear: fiscalYear,
      taxReturns: m?.[`tax_returns_filed_fy${fiscalYear}`]?.value ?? null,
      taxReturnsLabel: m?.[`tax_returns_filed_fy${fiscalYear}`]?.label ?? null,
    };
  }, [selectedEntity, selectedYear, federalContextData]);

  // If the active per-capita scale has no denominator for the selected year (the TQ,
  // pre-2005 per-taxpayer, etc.), fall back to dollars so we never show a wrong figure.
  // ⚠ Stored, not derived: the reader stays on dollars after moving back to a
  // year that has the denominator, as they always have.
  useAdjustOnChange([federalDenominators, federalScale], () => {
    if (!federalDenominators) return;
    if (federalScale === 'perPerson' && !federalDenominators.population) setFederalScale('dollars');
    if (federalScale === 'perTaxpayer' && !federalDenominators.taxReturns) setFederalScale('dollars');
  });

  // Sync URL when year, dataset, or federal lens changes (guard avoids Pitfall 2 — no sync on mount)
  useEffect(() => {
    if (!selectedEntity) return;
    syncURL(
      selectedEntity, selectedYear, activeDataset,
      selectedEntity.entity_type === 'federal' && federalLens === 'agency' ? 'agency' : undefined,
      // SCOPE-03: only a DELIBERATE choice reaches the URL. A default selection
      // emits neither param, so today's URLs keep their exact current meaning.
      selectedSeries ? encodeSeries(selectedSeries) : undefined,
    );
  }, [selectedEntity, selectedYear, activeDataset, federalLens, selectedSeries]);

  // Silently refetch revenue once when the user returns to this tab.
  // Fires at most once per entity+year — the listener removes itself after the first visible-return.
  useEffect(() => {
    if (!selectedEntity || selectedEntity.entity_type !== 'nonprofit' || !isFinancialsHost) return;

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', handleVisibility);

      const { fiscalYear: yearNum, periodLabel } = parsePeriod(selectedYear);
      const hasRevenue = selectedEntity.available_datasets.some(
        d => d.fiscal_year === yearNum && d.dataset_type === 'revenue'
      );
      if (!hasRevenue) return;

      clearCache();
      loadBudgetData(yearNum, selectedEntity.name, selectedEntity.state, 'revenue', periodLabel, effectiveSeries, selectedEntity)
        .then(data => setRevenueData(hoistSingleRoot(data)))
        .catch(err => {
          if (err instanceof SeriesAbsentError) return;
          console.error('Post-donation revenue refetch failed:', err);
        });
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [selectedEntity, selectedYear, effectiveSeries]);

  // Lazy-load linked transactions when navigating into a category (operating only).
  // The previous category's transactions are cleared during render; the effect
  // only loads.
  useAdjustOnChange([navigationPath, activeDataset, budgetData], () => {
    setLinkedTransactions(null);
    setLinkedTxStatus(linkedTxRequest(activeDataset, navigationPath, budgetData) ? 'loading' : 'idle');
  });
  useEffect(() => {
    const request = linkedTxRequest(activeDataset, navigationPath, budgetData);
    if (!request) return;

    // ⚠ A late response from a category the reader has already navigated away
    // from must not resurrect a spinner or show another category's rows.
    let cancelled = false;

    loadLinkedTransactions(request.budgetId, request.linkKey)
      .then(summary => {
        if (cancelled) return;
        setLinkedTransactions(summary);
        // ⚠⚠ `loadLinkedTransactions` returns null for a non-ok response, for a
        // thrown fetch AND for "this category has no transactions". All three
        // are FINISHED, not loading -- which is the whole bug.
        setLinkedTxStatus(summary ? 'loaded' : 'empty');
      })
      .catch(err => {
        if (cancelled) return;
        console.error('Failed to load linked transactions:', err);
        setLinkedTransactions(null);
        setLinkedTxStatus('empty');
      });

    return () => { cancelled = true; };
  }, [navigationPath, activeDataset, budgetData]);

  // Drive the treasury_category_drilled + treasury_line_item_viewed funnel events
  // off navigationPath changes, so every drill path is covered — the icicle/sunburst
  // chart (onPathClick), the CategoryList (onCategoryClick), and the dataset summary.
  // category_drilled fires only when the path DEEPENS (a forward drill), not on
  // breadcrumb/back navigation. Must stay above the early returns below so the hook
  // count is stable across renders (React #310).
  const prevNavDepthRef = useRef(0);
  useEffect(() => {
    const depth = navigationPath.length;
    const cat = depth > 0 ? navigationPath[depth - 1] : null;

    if (depth > prevNavDepthRef.current && cat) {
      track('treasury_category_drilled', { category: cat.name, depth });
    }
    prevNavDepthRef.current = depth;

    const isLeafWithLines = !!cat &&
                            !!cat.lineItems && cat.lineItems.length > 0 &&
                            (!cat.subcategories || cat.subcategories.length === 0);
    if (isLeafWithLines && cat) {
      track('treasury_line_item_viewed', { category: cat.name, label: cat.name });
    }
  }, [navigationPath]);

  const handleCategoryClick = useCallback((category: BudgetCategory) => {
    const hasSubs = category.subcategories && category.subcategories.length > 0;
    const hasLines = category.lineItems && category.lineItems.length > 0;
    if (!hasSubs && !hasLines) return;
    setNavigationPath([...navigationPath, category]);
  }, [navigationPath]);

  const handleSummaryCategoryClick = useCallback((categoryName: string, dataset: 'operating' | 'revenue') => {
    // Switch dataset if needed
    if (dataset !== activeDataset) {
      setActiveDataset(dataset as DatasetType);
    }

    // Find the category in the appropriate data
    const data = dataset === 'operating' ? operatingBudgetData : revenueData;
    if (!data) return;

    // Handle single-fund drill: if only 1 top-level category, look in its subcategories
    const topLevel = data.categories || [];
    const isGeneralFundOnly = topLevel.length === 1;
    const searchLevel = isGeneralFundOnly ? (topLevel[0]?.subcategories || []) : topLevel;

    const category = searchLevel.find(c => c.name === categoryName);
    if (!category) return;

    // Build navigation path (same as clicking the chart)
    if (isGeneralFundOnly) {
      setNavigationPath([topLevel[0], category]);
    } else {
      setNavigationPath([category]);
    }

    // Auto-scroll chart into view
    setTimeout(() => {
      chartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  }, [activeDataset, operatingBudgetData, revenueData]);

  const handlePathClick = useCallback((path: BudgetCategory[]) => {
    setNavigationPath(path);
  }, []);

  // Jurisdiction chain for the breadcrumb: Federal → State → County above the
  // current entity. Gives every city a link up to its State and the federal
  // government (and its County when one is linked). The federal entity and all
  // 50 state entities are fetched by parentsQuery(); the county (if any) is
  // fetched separately by id into countyParent.
  const jurisdictionParents = useMemo<Municipality[]>(() => {
    if (!selectedEntity) return [];
    const federal = parentPool.find(m => m.entity_type === 'federal') ?? null;
    const state = parentPool.find(
      m => m.entity_type === 'state' && m.state === selectedEntity.state
    ) ?? null;
    const county = countyParent;

    const keep = (arr: (Municipality | null)[]) =>
      arr.filter((m): m is Municipality => m != null);

    switch (selectedEntity.entity_type) {
      case 'federal':
        return []; // top of the chain
      case 'state':
        return keep([federal]);
      case 'county':
        return keep([federal, state]);
      case 'nonprofit':
        return []; // not a government jurisdiction
      default: // city, town, township, municipality, special_district, etc.
        return keep([federal, state, county]);
    }
  }, [selectedEntity, parentPool, countyParent]);

  const breadcrumbItems: BreadcrumbItem[] = useMemo(() => {
    const items: BreadcrumbItem[] = [];

    // Jurisdiction chain — Federal → State → County links above the current entity
    for (const parent of jurisdictionParents) {
      items.push({
        label: parent.name,
        onClick: () => handleEntityChange(parent),
      });
    }

    // ⚠⚠ Do not say the county twice in a row. A Michigan township is NAMED
    // "Hopkins Township, Allegan County" — it has to be, because 302 townships
    // share 117 names and the municipality key is (name, state, entity_type) —
    // so with the county crumb immediately to its left the trail read
    // "Michigan › Allegan County › Hopkins Township, Allegan County".
    // ⚠ Trimmed only against the county ACTUALLY in this trail, so the suffix
    // survives everywhere the county is not already on screen.
    const countyCrumb = selectedEntity?.county_id
      ? jurisdictionParents.find(p => p.id === selectedEntity.county_id)
      : undefined;
    items.push({
      label: shortNameInCounty(selectedEntity?.name ?? 'City', countyCrumb?.name),
      onClick: navigationPath.length > 0 ? () => setNavigationPath([]) : undefined
    });

    items.push({
      label: getDatasetLabel(activeDataset),
      onClick: navigationPath.length > 0 ? () => setNavigationPath([]) : undefined
    });

    navigationPath.forEach((category, index) => {
      items.push({
        label: category.enrichment?.plainName || category.name,
        onClick: index < navigationPath.length - 1
          ? () => setNavigationPath(navigationPath.slice(0, index + 1))
          : undefined
      });
    });

    return items;
  }, [navigationPath, activeDataset, selectedEntity, jurisdictionParents, handleEntityChange]);

  const displayText = getDatasetDisplayText(activeDataset);

  // Only show search when the city has enriched categories (plain names + tags)
  const hasEnrichment = useMemo(() => {
    const cats = [
      ...(operatingBudgetData?.categories ?? []),
      ...(revenueData?.categories ?? []),
    ];
    return cats.some(c => c.enrichment != null);
  }, [operatingBudgetData, revenueData]);

  // County "grouper" pages (e.g. Orange County) have no budget of their own —
  // their cities carry the data. The page's value is the Cities-in-County
  // directory below, so suppress the budget chrome (year selector, plain-language
  // summary, dataset tabs) and let it read as a clean city directory rather than
  // an empty budget view. Counties that DO have their own budget (e.g. LA County)
  // are unaffected.
  const isCountyDirectoryOnly =
    selectedEntity?.entity_type === 'county' &&
    (selectedEntity.available_datasets?.length ?? 0) === 0;

  // Federal scale transform (VIZ-05): pure display math on a COPY of the tree —
  // amount ÷ sourced denominator (population or returns filed). Never mutates
  // loaded data; formulas disclosed in ScaleToggle tooltips + MethodologyPanel.
  // MUST live above the appView early returns — hooks below them violate the
  // Rules of Hooks when the view transitions (React #310, caught in 45 UAT).
  /**
   * AUDIT-GRADE §5.2 — what the source bar describes.
   *
   * ⚠⚠ IT MUST DESCRIBE WHAT IS ON SCREEN. `availableSeries` is built from
   * `available_datasets` and filtered to SERIES_DATASETS (operating + revenue),
   * so it is INDEPENDENT of `activeDataset` — while `budgetData` is the active
   * dataset. Feeding the bar the series grade/scope/span beside the active
   * dataset's publisher mixed two different things: on the Employees tab it
   * read "Government-reported · All Funds · LA City Open Data · FY2003–25"
   * above a salary table whose own citation said "Not a financial statement".
   * A false claim of assurance is the mirror image of the false confession
   * §5.4 exists to remove. Found in whole-branch review, not by a test.
   *
   * Outside the series model (Employees, transactions) the active dataset
   * answers for itself and there is no span to state. Null while it loads —
   * SourceBar renders nothing rather than a placeholder.
   */
  const sourceBarProvenance = useMemo(() => {
    if (SERIES_DATASETS.includes(activeDataset)) {
      if (!effectiveSeriesInfo || !effectiveSeries) return null;
      return {
        scope: effectiveSeries.fundScope,
        basis: effectiveSeries.basis,
        accountingBasis: budgetData?.metadata.accountingBasis,
        auditGrade: effectiveSeriesInfo.auditGrade,
        span: effectiveSeriesInfo.span,
      };
    }
    if (!budgetData) return null;
    return {
      scope: budgetData.metadata.fundScope,
      basis: budgetData.metadata.basis,
      accountingBasis: budgetData.metadata.accountingBasis,
      auditGrade: budgetData.metadata.auditGrade,
      span: null,
    };
  }, [activeDataset, effectiveSeries, effectiveSeriesInfo, budgetData]);

  /**
   * AUDIT-GRADE §5.2 — the line printed under each chart.
   *
   * ⚠ Built from the DISPLAYED DATASET's own metadata, not from the series:
   * a chart shows one dataset in one year, and the series grade is
   * over-disclosed across both datasets. Using it here would state the weaker
   * of two over a figure drawn from only one of them.
   *
   * ⚠ Null for a nonprofit — inapplicable questions, not unanswered ones (#198).
   */
  const chartCitation = useMemo(() => {
    if (!budgetData || selectedEntity?.entity_type === 'nonprofit') return undefined;
    return citationLine({
      grade: budgetData.metadata.auditGrade,
      scope: budgetData.metadata.fundScope,
      publisher: budgetData.metadata.dataSourceInfo?.displayName ?? null,
      period: selectedYear,
    });
  }, [budgetData, selectedEntity, selectedYear]);

  const displayData = useMemo(() => {
    if (!budgetData || selectedEntity?.entity_type !== 'federal' || federalScale === 'dollars') {
      return budgetData;
    }
    const divisor = federalScale === 'perPerson'
      ? (federalDenominators?.population || 0)
      : (federalDenominators?.taxReturns || 0);
    if (!divisor) return budgetData;
    const scaleCat = (cat: BudgetCategory): BudgetCategory => ({
      ...cat,
      amount: cat.amount / divisor,
      actualAmount: cat.actualAmount !== undefined ? cat.actualAmount / divisor : undefined,
      subcategories: cat.subcategories?.map(scaleCat),
      lineItems: cat.lineItems?.map(li => ({
        ...li,
        // ⚠⚠ `null / divisor` IS 0. Dividing directly turned "no adopted
        // budget" into a hard $0 in the per-person view only — so the two
        // views of one row disagreed. See src/data/scaleMoney.ts (#217).
        approvedAmount: scaleMoney(li.approvedAmount, divisor),
        actualAmount: scaleMoney(li.actualAmount, divisor),
      })),
    });
    return {
      ...budgetData,
      metadata: { ...budgetData.metadata, totalBudget: budgetData.metadata.totalBudget / divisor },
      categories: budgetData.categories.map(scaleCat),
    };
  }, [budgetData, federalScale, selectedEntity, federalDenominators]);

  const profileMenu = !authChecked
    ? null
    : isAuthenticated
    ? { label: 'Account', items: [
        { label: 'Profile', onClick: () => { window.location.href = 'https://login.empowered.vote/profile'; } },
        { label: 'EV Financials', onClick: () => { window.location.href = 'https://financials.empowered.vote'; } },
        { label: 'Sign out', onClick: () => { void signOut(); } },
      ]}
    : { label: 'Account', items: [{ label: 'Sign in', onClick: () => { window.location.href = getLoginUrl(); } }] };

  // Resolving auth — show spinner
  if (appView === 'resolving') {
    return (
      <div className="min-h-screen bg-[#F7F7F8] dark:bg-ev-gray-950 font-manrope">
        <AppHeader style={darkHeaderStyle} />
        <div className="flex items-center justify-center py-16">
          <div role="status" aria-live="polite" aria-label="Loading" className="flex flex-col items-center gap-4">
            <div className="w-8 h-8 rounded-full border-4 border-[#E2EBEF] dark:border-ev-gray-700 border-t-ev-muted-blue animate-spin" />
            <span className="sr-only">Loading…</span>
          </div>
        </div>
      </div>
    );
  }

  // Landing page — guest, no location, or city not in treasury
  if (appView === 'landing') {
    return (
      <AlphaLanding
        reason={landingReason}
        municipalities={entityIndex}
        indexLoading={indexLoading}
        onNavigateToCity={(city) => navigateToEntity(city)}
        profileMenu={profileMenu}
        query={landingQuery}
        onQueryChange={setLandingQuery}
      />
    );
  }

  // Budget view — initial load guard while entity resolves
  if (!selectedEntity) {
    return (
      <div className="min-h-screen bg-[#F7F7F8] dark:bg-ev-gray-950 font-manrope">
        <AppHeader style={darkHeaderStyle} />
        <div className="flex items-center justify-center py-16">
          <div role="status" aria-live="polite" aria-label="Loading budget data" className="flex flex-col items-center gap-4">
            <div className="w-8 h-8 rounded-full border-4 border-[#E2EBEF] dark:border-ev-gray-700 border-t-ev-muted-blue animate-spin" />
            <span className="sr-only">Loading budget data...</span>
          </div>
        </div>
      </div>
    );
  }

  // Show error state when data load fails (after entity is resolved)
  if (!loading && !budgetData && budgetLoadError) {
    return (
      <div className="min-h-screen bg-[#F7F7F8] dark:bg-ev-gray-950 font-manrope">
        <AppHeader style={darkHeaderStyle} />
        <div className="max-w-[1400px] mx-auto px-6 py-16 flex justify-center">
          <div className="bg-white dark:bg-ev-gray-800 border border-[#E2EBEF] dark:border-ev-gray-700 rounded-xl p-8 text-center max-w-md w-full">
            <h2 className="text-base font-bold text-[#1C1C1C] dark:text-ev-gray-100 mb-2">
              Unable to load budget data
            </h2>
            <p className="text-sm text-ev-gray-500 mb-6">
              Unable to load budget data. Check your connection and try again.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-6 py-2 bg-[#005366] text-white text-sm font-medium rounded-lg cursor-pointer transition-colors duration-200 hover:bg-ev-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ev-muted-blue focus-visible:ring-offset-2"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Determine what to display (only when budgetData is loaded)
  const currentCategory = navigationPath.length > 0 ? navigationPath[navigationPath.length - 1] : null;
  // Decided ONCE, from an explicit status -- see linkedTransactionsView.ts.
  const txView = linkedTxView({
    activeDataset,
    linkKey: currentCategory?.linkKey,
    status: linkedTxStatus,
    summary: linkedTransactions,
  });
  const showLineItems = currentCategory &&
                        currentCategory.lineItems &&
                        currentCategory.lineItems.length > 0 &&
                        (!currentCategory.subcategories || currentCategory.subcategories.length === 0);

  const currentCategories = navigationPath.length === 0
    ? (displayData?.categories ?? [])
    : navigationPath[navigationPath.length - 1].subcategories || [];

  const isPastYear = parsePeriod(selectedYear).fiscalYear < new Date().getFullYear();
  // Only use actual data if the categories actually have it (non-zero actualAmount)
  const hasActualData = isPastYear && currentCategories.some(c => (c.actualAmount ?? 0) > 0);
  const displayCategories = currentCategories.filter(c =>
    hasActualData ? (c.actualAmount ?? c.amount) !== 0 : c.amount !== 0
  );

  // Hero info-row population (Phase 134): federal uses the sourced denominator;
  // every other tier uses the entity's own population. Hidden for nonprofits
  // (no meaningful per-resident figure) and when the figure is unknown/0.
  const bannerPopulation =
    selectedEntity.entity_type === 'federal'
      ? (federalDenominators?.population ?? 0)
      : (selectedEntity.population ?? 0);
  const showBannerStat =
    bannerPopulation > 0 && selectedEntity.entity_type !== 'nonprofit';

  return (
    <div className="min-h-screen bg-[#F7F7F8] dark:bg-ev-gray-950 font-manrope">
      <AppHeader
        profileMenu={profileMenu ?? undefined}
        style={darkHeaderStyle}
        onNavigate={(href) => { window.location.href = href === '/' ? 'https://alpha.empowered.vote' : href; }}
      />

      {/* Hero banner */}
      <div
        className={`relative h-48 bg-cover bg-center ${!heroImage ? 'bg-gradient-to-r from-[#005366] to-[#007A8C]' : ''}`}
        style={heroImage ? {
          backgroundImage: `url('${heroImage.url}')`,
          // The crop travels with the image, not with the place — see getHeroBgPosition.
          ...(getHeroBgPosition(heroImage) ? { backgroundPosition: getHeroBgPosition(heroImage)! } : {}),
        } : undefined}
        data-essentials-coverage={essentialsCoverage ? 'covered' : 'none'}
      >
        <div className={`absolute inset-0 ${heroImage ? 'bg-gradient-to-r from-black/60 to-black/30' : ''}`} />
        <div className="relative h-full max-w-[1400px] mx-auto">
          {/* Info row (Phase 134): population stat + tethered feature chips,
              anchored top-left above the title — the Essentials SectionBanner
              format. Renders only when there is a stat or an icon to show. */}
          {(showBannerStat || featureIcons.length > 0) && (
            <div className="absolute top-4 left-6 flex items-center gap-2 z-10">
              {showBannerStat && (
                <div
                  className="flex flex-col items-start gap-0.5 rounded-[10px] px-3 py-1"
                  style={{ background: 'rgba(13,17,23,0.55)', backdropFilter: 'blur(2px)' }}
                >
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-white/70 leading-none">
                    Population
                  </span>
                  <span className="text-sm font-bold text-white tabular-nums leading-tight">
                    {bannerPopulation.toLocaleString()}
                  </span>
                </div>
              )}
              {featureIcons.length > 0 && <FeatureIconRow icons={featureIcons} />}
            </div>
          )}
          {/* Title — bottom-left */}
          <div className="absolute bottom-6 left-6 right-6">
            <h1 className="text-white text-3xl font-bold drop-shadow-lg">
              {selectedEntity.name} Finances
            </h1>
            <p className="text-white/80 text-sm mt-1">
              {heroSubtitle(selectedEntity.entity_type === 'nonprofit')}
            </p>
          </div>
        </div>
        {heroImage?.credit && (
          <span
            className="absolute bottom-1 right-2 text-[10px] leading-none text-white/55"
            title="Banner imagery from Wikimedia Commons, under a free license (CC BY / CC BY-SA / CC0 / Public Domain)."
          >
            Image: {heroImage.credit}
            {/* 🔴 CC BY and CC BY-SA ask that a modification be INDICATED. Essentials
                brightens or levels some banners and publishes the fact; this says so
                beside the credit rather than inside it, so the licensor's author and
                licence stay verbatim. */}
            {heroImage.modification ? ` (${heroImage.modification})` : ''}
          </span>
        )}
      </div>

      {/* Alias notice — the link asked for a name this entity no longer uses.
          The address bar has already been canonicalised; this says why the
          heading does not match what was typed. Dismissible, because it is
          information about the link rather than about the budget. */}
      {aliasNotice && (
        <div className="bg-ev-gray-050 dark:bg-ev-gray-800/60 border-l-4 border-ev-gray-300 dark:border-ev-gray-600">
          <div className="max-w-[1400px] mx-auto px-6 py-2 flex items-start gap-3">
            <p className="text-sm text-ev-gray-700 dark:text-ev-gray-300 flex-1" style={{ fontFamily: "'Manrope', sans-serif" }}>
              <span className="font-semibold">{aliasNotice.requested}</span> is now published as{' '}
              <span className="font-semibold">{aliasNotice.currentName}</span>. Showing the current entity.
            </p>
            <button
              type="button"
              onClick={() => setAliasNotice(null)}
              aria-label="Dismiss renamed-entity notice"
              className="text-ev-gray-500 hover:text-ev-gray-700 dark:text-ev-gray-400 dark:hover:text-ev-gray-200 text-lg leading-none px-1"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* FY notice — shown when selected entity has no FY2026 data yet */}
      {selectedEntity && availableYears.length > 0 && !availableYears.includes('2026') && (
        <div className="bg-[#FFF8ED] dark:bg-ev-yellow-950/30 border-l-4 border-[#F5D98B] dark:border-ev-yellow-700/60">
          <div className="max-w-[1400px] mx-auto px-6 py-2">
            <p className="text-sm text-[#92400E] dark:text-ev-yellow-300" style={{ fontFamily: "'Manrope', sans-serif" }}>
              Latest available: FY{availableYears[0]}. FY2026 data not yet published by {selectedEntity.name}.
            </p>
          </div>
        </div>
      )}

      {/* Header / Controls bar */}
      <div className="bg-white dark:bg-ev-gray-800 shadow-sm dark:shadow-none dark:border-b dark:border-ev-gray-700">
        <div className="max-w-[1400px] mx-auto px-6 py-3">
          <div className="flex items-center gap-3 flex-wrap">
            {!isFinancialsHost && (
              <EntitySwitcher
                municipalities={entityIndex}
                indexLoading={indexLoading}
                onFirstOpen={loadIndex}
                selectedEntity={selectedEntity}
                onEntityChange={handleEntityChange}
              />
            )}
            {!isCountyDirectoryOnly && (
              <YearSelector
                ref={yearSelectorRef}
                selectedYear={selectedYear}
                years={availableYears}
                // Re-resolve the dataset against the NEW year, the same way the
                // mount and entity-change paths do. Without this, moving to a
                // year that lacks the active dataset asks the API for a row that
                // cannot exist — e.g. Brockton MA FY2025 has revenue but no
                // operating, which rendered "Unable to load budget data".
                onYearChange={(year) => {
                  setSelectedYear(year);
                  if (!selectedEntity) return;
                  const typesForYear = selectedEntity.available_datasets
                    .filter(d => d.fiscal_year === parsePeriod(year).fiscalYear)
                    .map(d => d.dataset_type)
                    .filter(t => t !== 'all_funds_requirements' && t !== 'federal_agency');
                  setActiveDataset(resolveEffectiveDataset(typesForYear, activeDataset) as DatasetType);
                }}
              />
            )}
            {/* Funds on Hand moved OUT of this control row and into the
                "Money on hand" stat in PlainLanguageSummary — the balance was
                appearing twice on the page once it led the stat row. It keeps
                its as-of date there: it does NOT move on donation (bank payouts
                lag platform donations), so it must never read as a live number. */}
            {selectedYear === '2025' && selectedEntity?.entity_type === 'nonprofit' && (
              <a
                href="/Empowered%20Vote%20Annual%20Report%202025.pdf"
                download="Empowered Vote Annual Report 2025.pdf"
                className="flex items-center gap-1.5 h-[42px] px-3 py-2 text-sm font-medium bg-white dark:bg-ev-gray-700 border border-[#E2EBEF] dark:border-ev-gray-600 rounded-lg text-ev-gray-600 dark:text-ev-gray-300 hover:bg-[#F7F7F8] dark:hover:bg-ev-gray-600 hover:text-ev-muted-blue transition-colors duration-200 whitespace-nowrap"
                title="Download 2025 Annual Report"
              >
                <FileText size={14} className="shrink-0" />
                <span>Annual Report</span>
              </a>
            )}
            {/* ⚠ NOT ON THE NONPROFIT PAGE. The search prompts for "roads" or
                "police" and looks up government department vocabulary — questions
                that are INAPPLICABLE to Empowered Vote, which has six expense
                categories visible in full on the page below. Same gate and same
                reasoning as PR #198: an inapplicable prompt is worse than silence.
                Government pages keep it exactly as before. */}
            {hasEnrichment && selectedEntity?.entity_type !== 'nonprofit' && (
              // ⚠⚠ FULL WIDTH BELOW `sm`, SHARING THE ROW ABOVE IT. As a plain
              // `flex-1` this shrank to whatever the two dropdowns left over --
              // 38px on a 390px phone. The input inside carries `pl-10 pr-10`,
              // i.e. 80px of padding, and a border box CANNOT shrink below its
              // own padding, so it stayed 82px and hung 17px past the edge,
              // scrolling the WHOLE PAGE sideways. `min-w-0` was already here
              // and could not help: the floor is the padding, not the content.
              //
              // ⚠ The overflow was the smaller half of it. A 82px-wide search
              // box that prompts for "roads" or "police" is unusable, so on a
              // phone this now gets its own line at the full 342px.
              <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                <BudgetSearch
                  cityId={selectedEntity.id}
                  cityName={selectedEntity.name}
                  fiscalYear={parsePeriod(selectedYear).fiscalYear}
                  onResultClick={(result) => {
                    const allCategories = [
                      ...(operatingBudgetData?.categories ?? []),
                      ...(revenueData?.categories ?? []),
                    ];
                    const match = allCategories.find(c => c.name === result.categoryName);
                    if (match) {
                      if (result.datasetType !== activeDataset && ['operating', 'revenue', 'salaries'].includes(result.datasetType)) {
                        setActiveDataset(result.datasetType as DatasetType);
                      }
                      handleCategoryClick(match);
                    }
                  }}
                />
              </div>
            )}
            {selectedEntity?.entity_type === 'nonprofit' &&
              selectedYear === String(new Date().getFullYear()) && (
              <button
                data-donate-btn=""
                onClick={() => { track('treasury_donate_clicked'); window.open('https://empowered.vote/donate?src=financials', '_blank', 'noopener'); }}
                className="flex items-center gap-1.5 h-[42px] px-4 py-2 text-sm font-semibold bg-green-600 hover:bg-green-700 active:bg-green-800 text-white rounded-lg transition-colors duration-200 whitespace-nowrap ml-auto"
              >
                <Heart size={14} className="shrink-0" fill="currentColor" />
                <span>Donate</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {(jurisdictionParents.length > 0 || breadcrumbItems.length > 2) && <Breadcrumb items={breadcrumbItems} />}

      {/* Main content area */}
      <div className="relative">
        {loading && (
          <div
            className="absolute inset-0 flex items-center justify-center bg-[#F7F7F8]/80 dark:bg-ev-gray-950/80 z-10"
            role="status"
            aria-live="polite"
            aria-label="Loading budget data"
          >
            <div className="w-8 h-8 rounded-full border-4 border-[#E2EBEF] dark:border-ev-gray-700 border-t-ev-muted-blue animate-spin" />
            <span className="sr-only">Loading budget data...</span>
          </div>
        )}
        {budgetLoadError && !loading && (
          <div className="max-w-[1400px] mx-auto px-6 py-16 text-center">
            <p className="text-lg font-semibold text-ev-gray-700 dark:text-ev-gray-300 mb-2">
              Couldn't load budget data for {selectedEntity?.name}.
            </p>
            <p className="text-sm text-ev-gray-500 dark:text-ev-gray-400 mb-6">
              This city may not have data available yet, or there was a temporary error.
            </p>
            <button
              onClick={() => { setBudgetLoadError(false); window.history.back(); }}
              className="text-sm text-ev-muted-blue hover:underline"
            >
              ← Go back
            </button>
          </div>
        )}
        <div className="max-w-[1400px] mx-auto px-6 py-8">
          {/* Dashboard Section — only show at top level; hidden for budget-less
              county directory pages (their value is the Cities-in-County panel) */}
          {navigationPath.length === 0 && !isCountyDirectoryOnly && (
            <>
              {/* ⚠⚠ FIGURE FLAG — the Milledgeville Rule, on the page.
                  Shown when the figure currently on screen is one TT has
                  CORROBORATED as inconsistent with the government's own other
                  published accounts. The figure itself is displayed exactly as
                  filed; this says why it looks wrong.

                  Placed ABOVE the narrative summary deliberately. That card
                  states the total as plain fact ("Fulton County spent $569
                  million"), and on a flagged year that sentence is the thing
                  being disputed - so the warning has to be read BEFORE it, not
                  after. A basis note can sit lower because it qualifies a
                  comparison; this qualifies the number itself. It is always visible — only the evidence is
                  behind a toggle. Until this shipped, every flag TT had
                  recorded lived in a repo file no UI code read.

                  Keyed by entity|state|year|dataset. An absent key renders
                  NOTHING, so every other entity, year and dataset is untouched
                  — the additive pattern cityBasisNotes already uses. */}
              {(() => {
                const flag = figureFlagFor(
                  selectedEntity?.name,
                  selectedEntity?.state,
                  parsePeriod(selectedYear).fiscalYear,
                  activeDataset,
                );
                return flag ? (
                  <div className="mb-6">
                    <FigureFlagBanner
                      flag={flag}
                      label={`${selectedEntity?.name} ${parsePeriod(selectedYear).fiscalYear}`}
                    />
                  </div>
                ) : null;
              })()}

              {/* Federal landing: official first-split + deficit context replaces the
                  narrative summary (whose uncontextualized totals would mislead — 45-CONTEXT) */}
              {selectedEntity?.entity_type === 'federal' ? (
                <div className="mb-6">
                  <FederalLanding
                    fiscalYear={parsePeriod(selectedYear).fiscalYear}
                    periodLabel={parsePeriod(selectedYear).periodLabel}
                    isCurrent={selectedYear === availableYears[0]}
                  />
                </div>
              ) : (
                /* Plain language summary — lead with the story */
                <div className="mb-6 space-y-6">
                  {/* Micro-donation mission tile (Phase 81.5) — EV nonprofit only.
                      The new first tile, directly above the "How Empowered Vote uses its
                      funds" narrative (PlainLanguageSummary). */}
                  {selectedEntity?.entity_type === 'nonprofit' && <MicroDonationCallout />}
                  <PlainLanguageSummary
                    entity={selectedEntity}
                    operatingData={operatingBudgetData}
                    revenueData={revenueData}
                    salariesTotal={salariesData?.metadata.totalCompensation ?? salariesData?.metadata.totalBudget ?? null}
                    fiscalYear={selectedYear}
                    isPastYear={isPastYear}
                    onCategoryClick={handleSummaryCategoryClick}
                    onYearClick={() => yearSelectorRef.current?.open()}
                    allFundsRequirementsData={allFundsRequirementsData}
                    orgSummary={selectedEntity?.entity_type === 'nonprofit' ? orgSummary : null}
                    activeDataset={activeDataset}
                  />
                  {/* Funds on Hand + goal progress — placed below the narrative (Chris, 2026-06-21) */}
                  {selectedEntity?.entity_type === 'nonprofit' && orgSummary && (
                    <OrgTransparencyPanel summary={orgSummary} orgName={selectedEntity.name} />
                  )}
                </div>
              )}

              {/* Basis-change disclosure note (D-08, Phase 58-03): shown only when
                  the city's displayed budget series mixes bases across years — the
                  curated cityBasisNotes map is authored only for Long Beach and West
                  Hollywood (the two D-04 layered cities). Absent entry ⇒ nothing
                  renders ⇒ no change for pure-SCO cities, Los Angeles, counties, or
                  federal pages. Additive pattern: safe by construction. */}
              {(() => {
                const basisNote = selectedEntity
                  ? cityBasisNotes[`${selectedEntity.name}|${selectedEntity.state}`]
                  : undefined;
                return basisNote ? (
                  <div className="mb-6">
                    <ComparabilityNote
                      title="Note: budget history spans two reporting bases"
                      intro={basisNote.intro}
                      entries={basisNote.entries}
                    />
                  </div>
                ) : null;
              })()}

              {/* SCOPE-03: which published series is on screen.
                  ⚠ Not for nonprofits — same reasoning as the provenance chips in
                  PlainLanguageSummary. EV has exactly ONE series and it is
                  unknown/unknown, so this rendered a single-option "toggle" reading
                  "Scope not established · basis not established": a choice that offers
                  nothing, described in vocabulary (fund scope, GASB basis) that does
                  not apply to a nonprofit's own bank and platform records. */}
              {selectedEntity?.entity_type !== 'nonprofit' && availableSeries.length > 0 && (
                <div className="mb-4">
                  {/* AUDIT-GRADE §5.2 — provenance stated once, loudly, under the
                      entity name, with the series switcher INSIDE it rather than
                      beside it. Chris rejected a chip on every figure: the same
                      pill five times down a page becomes furniture and stops
                      being read, and it fails silently when it does. */}
                  <SourceBar
                    provenance={sourceBarProvenance}
                    // ⚠ undefined while the dataset LOADS; null only when the API
                    // really returned no publisher. `budgetData` is nulled on every
                    // dataset, year and entity change, so collapsing the two printed
                    // the D5 finding over governments that have a publisher.
                    publisher={budgetData
                      ? (budgetData.metadata.dataSourceInfo?.displayName ?? null)
                      : undefined}
                  >
                  <FundSeriesToggle
                    series={availableSeries}
                    selectedId={effectiveSeries ? seriesId(effectiveSeries) : ''}
                    onSelect={setSelectedSeries}
                  />
                  {yearClampNote && (
                    <p className="mt-1.5 max-w-prose text-[11px] leading-relaxed
                                  text-ev-gray-500 dark:text-ev-gray-400">
                      {yearClampNote}
                    </p>
                  )}
                  </SourceBar>
                </div>
              )}

              {/* Dataset Tabs */}
              <div className="mb-8">
                <DatasetTabs
                  absentDatasets={absentDatasets}
                  activeSeriesLabel={effectiveSeriesLabel}
                  activeDataset={activeDataset}
                  onDatasetChange={(id) => setActiveDataset(id as DatasetType)}
                  revenueTotal={revenueData?.metadata.totalBudget}
                  operatingTotal={allFundsRequirementsData?.metadata.totalBudget ?? operatingBudgetData?.metadata.totalBudget ?? undefined}
                  salariesTotal={salariesData?.metadata.totalBudget}
                  transactionsTotal={transactionsData?.metadata.totalBudget}
                  availableDatasets={availableDatasetTypes}
                  isNonprofit={selectedEntity?.entity_type === 'nonprofit'}
                  // Derived from the revenue categories already loaded — no API
                  // change and no hard-coded source list. Null for most sources.
                  financingInflow={financingInflow(
                    revenueData?.categories,
                    revenueData?.metadata.totalBudget,
                  )}
                />
              </div>
            </>
          )}

          {/* Budget Visualization Section */}
          {budgetData && (
            <div ref={chartSectionRef} className="space-y-6">
              {/* Federal controls: lens toggle (Money Out only, VIZ-03), scale modes
                  (VIZ-05), per-dataset source chip (VIZ-04) */}
              {selectedEntity?.entity_type === 'federal' && (
                <div className="flex items-center gap-3 flex-wrap">
                  {activeDataset === 'operating' && (
                    <LensToggle
                      lens={federalLens}
                      onChange={(l) => { setFederalLens(l); setNavigationPath([]); }}
                    />
                  )}
                  <ScaleToggle
                    scale={federalScale}
                    onChange={(s) => { setFederalScale(s); setNavigationPath([]); }}
                    population={federalDenominators?.population ?? 0}
                    populationYear={federalDenominators?.populationYear ?? null}
                    taxReturns={federalDenominators?.taxReturns ?? null}
                    taxReturnsLabel={federalDenominators?.taxReturnsLabel ?? null}
                  />
                  {budgetData.metadata.dataSourceInfo && (
                    <SourceChip
                      sourceName={budgetData.metadata.dataSourceInfo.displayName}
                      // Federal dataset base_urls are raw fetch endpoints (OMB .xlsx / MTS API JSON),
                      // so federal chips link to the human registry page instead. Cities keep their
                      // datasetUrl (usually a real portal page) — don't regress them.
                      sourceUrl={
                        (selectedEntity?.entity_type === 'federal'
                          ? (budgetData.metadata.dataSourceInfo.url || budgetData.metadata.dataSourceInfo.datasetUrl)
                          : (budgetData.metadata.dataSourceInfo.datasetUrl || budgetData.metadata.dataSourceInfo.url)) || ''
                      }
                      fetchDate={budgetData.metadata.dataSourceInfo.fetchedAt}
                    />
                  )}
                  {/* Visible formula disclosure (UAT note: tooltip-only wasn't enough —
                      and the per-person/per-taxpayer gap needs explaining in place) */}
                  {federalScale !== 'dollars' && (
                    <p className="w-full text-xs text-ev-gray-500 dark:text-ev-gray-400">
                      {federalScale === 'perPerson'
                        ? `Each figure = total ÷ ${(federalDenominators?.population ?? 0).toLocaleString()} (US resident population, July ${federalDenominators?.populationYear ?? '—'}; Census/BEA via FRED).`
                        : `Each figure = total ÷ ${(federalDenominators?.taxReturns ?? 0).toLocaleString()} individual income tax returns filed (IRS SOI). Fewer returns than people — one return often covers a couple or household, and not everyone files — so per-taxpayer figures run about twice per-person.`}
                    </p>
                  )}
                </div>
              )}
              {/* County source chip (D-03, Phase 57): OC county page only.
                  SEPARATE from the federal block above — that block carries federal-only
                  Lens/Scale toggles which must NOT appear on county pages.
                  Renders only when dataSourceInfo is non-null. The EV-Accounts API
                  populates data_source_info for county/municipal budgets from the
                  source_url + source_date + data_source columns when data_source_id is
                  null (treasuryService.ts, deployed 2026-06-16) — so this chip is live. */}
              {showsSourceChip(selectedEntity?.entity_type)
                && budgetData.metadata.dataSourceInfo && (() => {
                  const chipUrl = (budgetData.metadata.dataSourceInfo.datasetUrl
                    || budgetData.metadata.dataSourceInfo.url) || '';
                  // ⚠⚠ THE GATE KNEW THIS AND THE READER DID NOT. 60 citations
                  // over 6,616 budgets have 404'd since Ohio's Auditor of State
                  // was attacked on 2026-10-25, recorded in
                  // scripts/data/publisherOutages.mjs since 2026-11-09 and
                  // surfaced nowhere. Without this the reader clicks a correct
                  // citation and lands on an unexplained 404.
                  // ⭐ The chip keeps its href: the URL is still right, and it
                  // is how a reader checks whether the publisher is back.
                  const outage = outageForUrl(chipUrl);
                  return (
                    <div>
                      <div className="flex items-center gap-3 flex-wrap">
                        <SourceChip
                          sourceName={budgetData.metadata.dataSourceInfo.displayName}
                          sourceUrl={chipUrl}
                          fetchDate={budgetData.metadata.dataSourceInfo.fetchedAt}
                        />
                      </div>
                      {outage && <PublisherOutageNotice outage={outage} />}
                    </div>
                  );
                })()}
              {/* ⛔⛔ A FLAT FEDERAL FUNCTION TREE MUST SAY WHY IT IS FLAT.
                  The newest federal year can only be read from the Monthly Treasury
                  Statement until OMB publishes its account-level file months later,
                  and the MTS stops at the budget function — so that year's categories
                  are real, official and comparable, and they do not open.

                  ⚠ THE CONDITION IS MEASURED FROM THE TREE ON SCREEN, never from a
                  hard-coded year. A year list would be wrong the moment OMB catches
                  up, and wrong again the next time Treasury gets there first; reading
                  the depth means the note appears exactly when the thing it describes
                  is true and removes itself when the year is re-loaded at full depth.
                  The note below it is suppressed on the newest year, which is why this
                  is a sibling rather than another entry in it. */}
              {selectedEntity?.entity_type === 'federal'
                && activeDataset === 'operating'
                && federalLens === 'function'
                && (budgetData?.categories?.length ?? 0) > 0
                && budgetData.categories.every((c) => !c.subcategories?.length) && (
                  <div className="mb-6">
                    <ComparabilityNote
                      title={comparability.shallow_function_year.title}
                      entries={[comparability.shallow_function_year]}
                    />
                  </div>
                )}

              {/* Comparability / definition-drift note (CTX-02): on historical annual
                  years only — suppressed on the current/default year (clean headline)
                  and on the TQ (which gets its own note in FederalLanding). How OMB
                  keeps functions comparable over time + the Cabinet departments created
                  after the viewed year (which is why an old agency lens won't match today). */}
              {selectedEntity?.entity_type === 'federal'
                && parsePeriod(selectedYear).periodLabel === null
                && selectedYear !== availableYears[0]
                && (() => {
                  const viewedYear = parsePeriod(selectedYear).fiscalYear;
                  const laterReorgs = comparability.agency_reorganizations.filter((r) => r.year > viewedYear);
                  return (
                    <ComparabilityNote
                      title="Comparing this year to today"
                      entries={[comparability.function_classification]}
                      reorganizations={laterReorgs}
                      reorgHeading={`Cabinet departments created or reorganized after FY${viewedYear}`}
                    />
                  );
                })()}
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#1C1C1C] dark:text-ev-gray-100">
                    {navigationPath.length === 0
                      ? `How ${budgetData.metadata.cityName} ${displayText.title}`
                      : navigationPath[navigationPath.length - 1].enrichment?.plainName || navigationPath[navigationPath.length - 1].name}
                  </h2>
                  <p className="text-sm text-ev-gray-500 mt-1">
                    {navigationPath.length === 0
                      ? displayText.description
                      : showLineItems
                        ? displayText.lineItemsDescription
                        : null}
                  </p>
                  {navigationPath.length === 0 && (
                    <p className="text-xs text-ev-gray-400 mt-0.5">Tap any category to explore.</p>
                  )}
                  {navigationPath.length > 0 && (() => {
                    const currentCat = navigationPath[navigationPath.length - 1];
                    const shortDesc = currentCat.enrichment?.shortDescription;
                    const desc = currentCat.enrichment?.description;
                    if (!shortDesc && !desc) return null;
                    return (
                      <div className="mt-3 space-y-2">
                        {shortDesc && (
                          <p className="text-[15px] font-medium text-ev-gray-700 dark:text-ev-gray-200 leading-relaxed">
                            {shortDesc}
                          </p>
                        )}
                        {desc && desc !== shortDesc && (
                          <p className="text-[14px] text-ev-gray-600 leading-relaxed">
                            {desc}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Tier 2 program origins (federal pilot) — renders only when the
                  drilled category has a program_details row */}
              {navigationPath.length > 0 && navigationPath[navigationPath.length - 1].programOrigins && (
                <ProgramOrigins origins={navigationPath[navigationPath.length - 1].programOrigins!} />
              )}

              {showLineItems ? (
                <>
                  {activeDataset === 'operating' ? (
                    <>
                      <BudgetVisualization
                        categories={displayData!.categories}
                        navigationPath={navigationPath}
                        totalBudget={displayData!.metadata.totalBudget}
                        onPathClick={handlePathClick}
                        isNonprofit={selectedEntity?.entity_type === 'nonprofit'}
                        citation={chartCitation}
                      />
                      {txView === 'panel' ? (
                        <LinkedTransactionsPanel
                          linkedTransactions={linkedTransactions!}
                          categoryName={currentCategory!.name}
                          linkKey={currentCategory!.linkKey}
                          fiscalYear={parsePeriod(selectedYear).fiscalYear}
                        />
                      ) : currentCategory?.lineItems && currentCategory.lineItems.length > 0 ? (
                        <LineItemsTable
                          lineItems={currentCategory.lineItems}
                          categoryName={currentCategory.name}
                        />
                      ) : null}
                    </>
                  ) : (
                    <LineItemsTable
                      lineItems={currentCategory!.lineItems!}
                      categoryName={currentCategory!.name}
                    />
                  )}
                </>
              ) : displayCategories.length > 0 ? (
                <>
                  <BudgetVisualization
                    categories={displayData!.categories}
                    navigationPath={navigationPath}
                    totalBudget={displayData!.metadata.totalBudget}
                    onPathClick={handlePathClick}
                    isNonprofit={selectedEntity?.entity_type === 'nonprofit'}
                    citation={chartCitation}
                  />
                  {/* Attribution for descriptions */}
                  {(() => {
                    const cats = displayCategories || [];
                    const officialCats = cats.filter(c => c.enrichment?.source === 'official');
                    const aiCats = cats.filter(c => c.enrichment?.source === 'ai' || c.enrichment?.source === 'hybrid');
                    const sourceUrl = officialCats[0]?.enrichment?.sourceUrl;
                    const sourceLabel = officialCats[0]?.enrichment?.sourceLabel || 'official budget documents';

                    if (officialCats.length === 0 && aiCats.length === 0) return null;

                    return (
                      <p className="text-xs text-ev-gray-400 dark:text-ev-gray-500 mb-3">
                        {officialCats.length > 0 && (
                          <>
                            Top-level descriptions from{' '}
                            {sourceUrl ? (
                              <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-ev-muted-blue">
                                {sourceLabel}
                              </a>
                            ) : (
                              sourceLabel
                            )}
                            .{' '}
                          </>
                        )}
                        {aiCats.length > 0 && (
                          <>Subcategory descriptions are summarized from budget line items.</>
                        )}
                      </p>
                    );
                  })()}
                  <CategoryList
                    categories={displayCategories}
                    onCategoryClick={handleCategoryClick}
                    isPastYear={hasActualData}
                  />
                  {txView === 'panel' && currentCategory && (
                    <LinkedTransactionsPanel
                      linkedTransactions={linkedTransactions!}
                      categoryName={currentCategory.name}
                      linkKey={currentCategory.linkKey}
                      fiscalYear={parsePeriod(selectedYear).fiscalYear}
                    />
                  )}
                </>
              ) : navigationPath.length > 0 ? (
                // Leaf node: no subcategories and no line items — show chart context + transactions or message
                <>
                  <BudgetVisualization
                    categories={displayData!.categories}
                    navigationPath={navigationPath}
                    totalBudget={displayData!.metadata.totalBudget}
                    onPathClick={handlePathClick}
                    isNonprofit={selectedEntity?.entity_type === 'nonprofit'}
                    citation={chartCitation}
                  />
                  {/* ⚠⚠ Decided by `linkedTxView`, not by the truthiness of the
                      summary. `null` meant three different things and the
                      spinner was shown for all of them, so a leaf category with
                      no transactions — the normal case, since only two entities
                      carry any — hung on "Loading transactions…" forever. */}
                  {txView === 'panel' ? (
                    <LinkedTransactionsPanel
                      linkedTransactions={linkedTransactions!}
                      categoryName={currentCategory!.name}
                      linkKey={currentCategory!.linkKey}
                      fiscalYear={parsePeriod(selectedYear).fiscalYear}
                    />
                  ) : txView === 'spinner' ? (
                    <div className="bg-white dark:bg-ev-gray-800 border border-[#E2EBEF] dark:border-ev-gray-700 rounded-xl p-8 flex flex-col items-center gap-3">
                      <div className="w-6 h-6 rounded-full border-[3px] border-[#E2EBEF] dark:border-ev-gray-600 border-t-ev-muted-blue animate-spin" />
                      <p className="text-sm text-ev-gray-500">Loading transactions…</p>
                    </div>
                  ) : (
                    <div className="bg-white dark:bg-ev-gray-800 border border-[#E2EBEF] dark:border-ev-gray-700 rounded-xl p-6 text-center">
                      <p className="text-sm font-medium text-[#1C1C1C] dark:text-ev-gray-100 mb-1">No further breakdown available</p>
                      <p className="text-xs text-ev-gray-500">This category has no subcategories or line items in the current dataset.</p>
                    </div>
                  )}
                </>
              ) : (
                <div className="bg-white dark:bg-ev-gray-800 border border-[#E2EBEF] dark:border-ev-gray-700 rounded-xl p-8 text-center">
                  <p className="text-sm text-ev-gray-500">No data available for the selected filters.</p>
                </div>
              )}
            </div>
          )}

          {/* Contextual help — subtle, not preachy */}
          {navigationPath.length === 0 && budgetData && (
            <div className="mt-6 p-4 bg-ev-gray-050 dark:bg-ev-gray-900 border border-ev-gray-200 dark:border-ev-gray-700 rounded-lg text-sm text-ev-gray-500 dark:text-ev-gray-400">
              <strong className="text-ev-gray-700 dark:text-ev-gray-300">How to explore:</strong> Tap any category above to see its breakdown.
              Use the tabs to switch between spending, revenue, and employee compensation.
              Every level lets you dig deeper until you reach individual line items and transactions.
            </div>
          )}

          {/* Federal methodology panel — VIZ-06 + Phase 44 owed disclosures */}
          {navigationPath.length === 0 && selectedEntity?.entity_type === 'federal' && (
            <div className="mt-6">
              {/* ⚠ The SAME period expressions FederalLanding is given above.
                  This panel used to resolve its own year by array position and
                  describe FY2026 while the page described something else. */}
              <MethodologyPanel
                fiscalYear={parsePeriod(selectedYear).fiscalYear}
                periodLabel={parsePeriod(selectedYear).periodLabel}
                isCurrent={selectedYear === availableYears[0]}
              />
            </div>
          )}

          {/* All 50 states — jump-off tags at the bottom of the federal page */}
          {navigationPath.length === 0 && selectedEntity?.entity_type === 'federal' && (
            <StatesInFederalPanel
              municipalities={panelPool}
              onStateClick={handleEntityChange}
            />
          )}

          {/* Cities in County panel — rendered below budget on county pages */}
          {navigationPath.length === 0 && selectedEntity?.entity_type === 'county' && (
            <CitiesInCountyPanel
              county={selectedEntity}
              municipalities={panelPool}
              onCityClick={handleEntityChange}
            />
          )}

          {/* Counties in State panel — rendered below budget on state pages (before cities) */}
          {navigationPath.length === 0 && selectedEntity?.entity_type === 'state' && (
            <CountiesInStatePanel
              state={selectedEntity}
              municipalities={panelPool}
              onCountyClick={handleEntityChange}
            />
          )}

          {/* Cities in State panel — rendered below budget on state pages */}
          {navigationPath.length === 0 && selectedEntity?.entity_type === 'state' && (
            <CitiesInStatePanel
              state={selectedEntity}
              municipalities={panelPool}
              onCityClick={handleEntityChange}
            />
          )}
        </div>
      </div>

      <SiteFooter darkMode={isDark} />
    </div>
  )
}

export default App
