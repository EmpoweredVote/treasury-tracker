/**
 * Budget Data Types
 */

import type { FundScope } from '../data/fundScopeVocabulary';

export interface SearchResult {
  categoryId: string;
  budgetId: string;
  categoryName: string;
  plainName: string;
  shortDescription: string;
  amount: number;
  percentage: number;
  datasetType: string;
  fiscalYear: number;
  cityName: string;
  cityState: string;
  tags: string[];
  source: string;
  confidence: string;
}

export interface LineItem {
  description: string;
  /**
   * ⚠⚠ NULL MEANS "THIS SOURCE PUBLISHED NO ADOPTED BUDGET" — issue #217.
   * It is NOT zero. The API preserves the database's NULL rather than coercing
   * it, because a BARS or GAAP statement reports what was SPENT and never what
   * was budgeted. Rendering a null as $0 told a reader the City of Redmond
   * budgeted nothing and spent $140,249,393.
   */
  approvedAmount: number | null;
  /** ⚠ Nullable for the mirrored reason: an adopted-budget-only source has no
   * actuals, and 0 there says the government spent nothing. */
  actualAmount: number | null;
  metadata?: {
    // For salaries
    basePay?: number;
    benefits?: number;
    overtime?: number;
    other?: number;
    startDate?: string;
    // For transactions
    vendor?: string;
    date?: string;
    paymentMethod?: string;
    invoiceNumber?: string;
    fund?: string;
    expenseCategory?: string;
  };
}

export interface LinkedTransaction {
  description: string;
  amount: number;
  vendor: string;
  date: string;
  paymentMethod?: string;
  invoiceNumber?: string;
  fund: string;
  expenseCategory: string;
}

export interface LinkedTransactionSummary {
  totalAmount: number;
  transactionCount: number;
  vendorCount: number;
  topVendors: Array<{ name: string; amount: number; count: number }>;
  transactions: LinkedTransaction[];
  hasMore?: boolean; // True if there are more transactions available in the index file
}

export interface CategoryEnrichment {
  plainName: string;
  shortDescription: string;
  description: string;
  tags: string[];
  source: string;       // 'ai' | 'official' | 'hybrid'
  sourceLabel?: string | null;
  sourceUrl?: string | null;
  confidence: string;   // 'high' | 'medium' | 'low'
}

/**
 * Program origins (Tier 2 details, federal pilot): enabling statute, public
 * law, sponsor — structured from Congress.gov/GovInfo records, every claim
 * with a paired URL. Sponsor fields are null for pre-1973 laws (no structured
 * sponsor data exists); details carries the sponsor_note boundary claim.
 */
export interface ProgramOrigins {
  programName: string;
  enablingBill?: string | null;
  enablingBillUrl?: string | null;
  publicLaw?: string | null;
  publicLawUrl?: string | null;
  enactedYear?: number | null;
  sponsor?: string | null;
  sponsorUrl?: string | null;
  cosponsorsCount?: number | null;
  cosponsorsUrl?: string | null;
  details?: Array<{ field: string; value: string; source_url: string }> | null;
  sourceApi: string;
}

export interface BudgetCategory {
  name: string;
  amount: number;
  actualAmount?: number;
  percentage: number;
  color: string;
  subcategories?: BudgetCategory[];
  description?: string;
  enrichment?: CategoryEnrichment | null;
  programOrigins?: ProgramOrigins | null;
  whyMatters?: string;
  historicalChange?: number;
  items?: number; // Number of line items aggregated into this category
  lineItems?: LineItem[]; // Detailed line items at the lowest level
  linkKey?: string; // Key for linking to transactions (priority|service|fund|expenseCategory)
  linkedTransactions?: LinkedTransactionSummary; // Linked transaction data from transactions dataset
  metadata?: {
    // For salaries
    employeeCount?: number;
    avgCompensation?: number;
    count?: number;
    avgTotal?: number;
    avgBase?: number;
    avgBenefits?: number;
    avgOvertime?: number;
    positionType?: string;
    // For transactions
    transactionCount?: number;
    vendorCount?: number;
    avgTransaction?: number;
  };
}

/** Municipality with available dataset metadata — matches ListMunicipalities API response */
export interface Municipality {
  id: string;
  name: string;
  state: string;
  entity_type:
    | 'city'
    | 'county'
    | 'township'
    // ⚠ A Michigan village is a legally distinct class from a city: incorporated,
    // but still part of its township. 253 of them arrived with the F-65 sweep.
    | 'village'
    // ⚠⚠ A Pennsylvania borough likewise — 949 arrived with the DCED statewide
    // sweep (#133) and 36% of PA's municipalities are one. THIS UNION WAS THE
    // ROOT OF THE DRIFT: `borough` reached the database and the CHECK constraint
    // (migration 20260903000000) but never this type, so it could not be added to
    // CITY_TIER_TYPES or SOURCE_CHIP_ENTITY_TYPES without `tsc` rejecting it —
    // and the omission read as a choice rather than as a compile error nobody
    // had hit yet. Added 2026-09-07 with those sets. Keep this union, the CHECK
    // constraint, and src/utils/cityTierTypes.ts in step.
    | 'borough'
    | 'nonprofit'
    | 'state'
    | 'municipality'
    | 'special_district'
    | 'school_district'
    | 'conservancy'
    | 'library'
    | 'town'
    | 'federal';
  population: number;
  population_year?: number | null;
  /**
   * Census FIPS geoid: 5 digits for a county, 7 for a place. Served by
   * `/treasury/cities` since ev-accounts #1987; null where the entity has not been
   * matched to one (special districts, nonprofits, some school districts).
   *
   * 🔴 IT IS A JOIN KEY, AND THE REASON IT EXISTS HERE IS THE BANNER LIBRARY.
   * Essentials keys its county banners by exactly this geoid, so a county resolves by
   * KEY rather than by a slug built from its name. A name join misses by construction:
   * Essentials stores Palm Beach County as `palm-beach-fl` and Adams County as
   * `adams-county-ne`, and no single slug rule matches both.
   *
   * ⚠ OPTIONAL BECAUSE OLDER RESPONSES DO NOT CARRY IT. Treat absent as "no banner by
   * key" and fall through, never as a reason to guess at a different place's photograph.
   */
  geoid?: string | null;
  hero_image_url?: string | null;
  county_id?: string | null;           // UUID reference to parent county municipality row
  /**
   * ⚠⚠ ABSENT ON THE LIST RESPONSE. `/treasury/cities` is fetched with
   * `?datasets=summary` (see fetchCityList), which returns `dataset_summary`
   * instead — the per-row array was 97.1% of a 23.5 MB payload.
   *
   * A HYDRATED entity always has this: see `hydrateMunicipality` and the
   * `HydratedMunicipality` type below. Anything needing the AXES — fund scope,
   * basis, derivation, audit grade — needs a hydrated entity, because a summary
   * cannot answer for them.
   */
  available_datasets?: Array<{
    fiscal_year: number;
    /**
     * ⚠ `transactions` was missing from this union until 2026-11-07, while the
     * API had been returning it all along — every check and demand register in
     * the fleet. The type said the value could not occur, so nothing was
     * written to handle it and no compiler error ever pointed at the gap.
     *
     * ⚠⚠ A register TT cannot break down does NOT carry this type in the
     * database; see migration 20261107250000. So `transactions` here means
     * "has a publisher-sourced breakdown", and the tab can rely on that.
     */
    dataset_type: 'operating' | 'revenue' | 'salaries' | 'transactions' | 'all_funds_requirements' | 'federal_agency';
    period_label?: string | null; // non-null only for sub-annual periods (FY1976 Transition Quarter)
    // SCOPE-01: which funds the row's total covers. OPTIONAL because the API only
    // began returning it in 2026-08 -- absent must be read as 'unknown', never guessed.
    // Normalise through normalizeScope() in src/data/fundScopeVocabulary.ts.
    fund_scope?: FundScope | null;
    basis?: string | null;
    reporting_entity?: string | null;
    // SCOPE-04: 'published' | 'derived'. Optional for the same reason as
    // fund_scope -- an older API build omits it. Normalise through
    // normalizeDerivation() in src/data/derivation.ts, which reads absent as
    // 'published'; every row predating SCOPE-04 is.
    derivation?: string | null;
    // AUDIT-GRADE: what independent assurance stands behind the row. Optional for
    // the same reason as fund_scope -- an older API build omits it, and absent
    // must be read as 'unknown'. Normalise through normalizeAuditGrade() in
    // src/data/auditGrade.ts.
    audit_grade?: string | null;
    // ACCOUNTING-BASIS: what measurement basis the figure is ON — GAAP, cash,
    // modified cash. Optional for the same reason as the three above, and the
    // reason is LIVE right now rather than historical: `ev-accounts-api`
    // selects budget columns one by one and does not yet return this one, so
    // every row arrives without it. Absent must read as 'unknown'. Normalise
    // through normalizeAccountingBasis() in
    // src/data/accountingBasisVocabulary.ts.
    //
    // ⚠ This is a SEPARATE QUESTION from audit_grade. Duvall's figures are
    // AUDITED and NOT GAAP — an unmodified opinion on the BARS regulatory
    // basis and an adverse opinion on U.S. GAAP, in the same report. No single
    // axis can carry both facts, which is why there are two.
    accounting_basis?: string | null;
  }>;
  /**
   * The compact alternative, returned by `?datasets=summary`. Read it through
   * src/data/municipalityDatasets.ts rather than directly, so a caller never has
   * to know which shape it was handed.
   */
  dataset_summary?: { years: number[]; dataset_types: string[] };
}

/**
 * A municipality whose full per-row `available_datasets` has been fetched.
 *
 * ⚠⚠ THE TYPE IS THE ENFORCEMENT. Everything that reads a fund scope, basis,
 * derivation or audit grade — the series picker, the year picker, the scope
 * label — needs this and not a list entry. Making the field optional on
 * `Municipality` and required here means the compiler refuses the mistake
 * instead of the app rendering an entity as having no data at all.
 */
export type HydratedMunicipality = Municipality & {
  available_datasets: NonNullable<Municipality['available_datasets']>;
};

export interface BudgetData {
  budgetId?: string; // API budget UUID for follow-up queries (e.g., transactions)
  metadata: {
    cityName: string;
    fiscalYear: number;
    population: number;
    totalBudget: number;
    generatedAt: string;
    hierarchy: string[];
    dataSource: string;
    dataSourceInfo?: {
      displayName: string;
      url: string;
      datasetUrl?: string | null;  // exact dataset URL (federal source chips)
      // API field name is historical: this is `budgets.source_date` — the date the
      // figures are AS OF (period end / publication), not a retrieval timestamp.
      fetchedAt?: string | null;
    } | null;
    datasetType?: string;
    // SCOPE-01: which funds totalBudget covers. Optional for the same reason as
    // available_datasets.fund_scope above; absent means 'unknown'.
    fundScope?: FundScope | null;
    basis?: import('../data/budgetSeries').Basis | null;
    reportingEntity?: import('../data/fundScopeVocabulary').ReportingEntity | null;
    // SCOPE-04: did a government publish this total, or did TT compute it from
    // published components? Absent means 'published'.
    derivation?: import('../data/derivation').Derivation | null;
    // AUDIT-GRADE: how much independent checking stands behind totalBudget.
    // Absent means 'unknown' -- nobody has looked -- never a guess.
    //
    // ⚠⚠ NOT a ranked scale. `audited_ocboa` is the same assurance as
    // `audited_gaap` on a non-GAAP measurement basis; assurance and
    // comparability are separate questions. See src/data/auditGrade.ts.
    auditGrade?: import('../data/auditGrade').AuditGrade | null;
    // ACCOUNTING-BASIS: the measurement basis totalBudget is ON. Absent means
    // 'unknown' -- TT has not recorded it -- never a guess, because asserting
    // a basis nobody read is the exact failure this axis exists to prevent.
    //
    // ⚠⚠ ORTHOGONAL TO auditGrade, and the pair is the whole point: Duvall's
    // figures are AUDITED (unmodified opinion on the BARS regulatory basis)
    // and NOT GAAP (adverse opinion on U.S. GAAP), stated in one report. The
    // chip copy says DIFFERENT, never worse. See
    // src/data/accountingBasisVocabulary.ts.
    accountingBasis?: import('../data/accountingBasisVocabulary').AccountingBasis | null;
    // For salaries
    totalCompensation?: number;
    totalEmployees?: number;
    avgCompensation?: number;
    includesEmployeeNames?: boolean;
    // For transactions
    totalSpending?: number;
    totalTransactions?: number;
    avgTransaction?: number;
    // For revenue
    totalRevenue?: number;
  };
  categories: BudgetCategory[];
  // For transactions analytics
  analytics?: {
    monthlySpending?: Array<{
      month: string;
      amount: number;
      transactionCount: number;
    }>;
    topVendors?: Array<{
      name: string;
      totalSpent: number;
      transactionCount: number;
    }>;
  };
}

// ── Federal context (Phase 45) — /api/treasury/federal/context ───────────────
// Always-sourced landing data for the United States entity. Every row carries
// its source columns, written by the Phase 44 loaders.

export interface FederalAnnualSummaryRow {
  fiscal_year: number;
  receipts: number;
  outlays: number;
  /** Raw OMB sign convention: negative = deficit. Never re-derive. */
  surplus_or_deficit: number;
  mandatory: number | null;
  discretionary_defense: number | null;
  discretionary_nondefense: number | null;
  net_interest: number | null;
  source_name: string;
  source_url: string;
  source_date: string;
}

export interface FederalContextMetric {
  value: number;
  as_of_date: string;
  label: string;
  source_name: string;
  source_url: string;
  source_date: string;
}

export interface FederalContext {
  annual_summary: FederalAnnualSummaryRow[];
  metrics: Record<string, FederalContextMetric>;
  source_display_names: Record<string, string>;
}

/**
 * Comparability / definition-drift content (Phase 51, CTX-02).
 * Authored inline from fetched official text and stored, git-reviewed, in
 * data/federal-comparability.json (the committed audit trail). Every entry
 * carries source_name / source_url / source_date; scripts/verifyComparabilitySources.mjs
 * asserts the URLs resolve.
 */
export interface ComparabilitySource {
  /** Optional heading for the note. */
  title?: string;
  text: string;
  /** Optional verbatim excerpt from the source. */
  quote?: string;
  source_name: string;
  source_url: string;
  source_date: string;
}

export interface AgencyReorganization {
  agency: string;
  year: number;
  note: string;
  quote?: string;
  enabling_law: string;
  source_name: string;
  source_url: string;
  source_date: string;
}

export interface ComparabilityContent {
  transition_quarter: ComparabilitySource;
  function_classification: ComparabilitySource;
  /**
   * Shown on a year whose function tree is FLAT — read from the Monthly
   * Treasury Statement because OMB has not published its account-level file for
   * that year yet. See scripts/loadFederalFunctionsMTS.js.
   *
   * ⚠ `title` is REQUIRED here, unlike the other entries. This note is rendered
   * under its own heading rather than inside one the caller supplies, and
   * `ComparabilityNote` takes a `string`. Stating that in the type is what
   * keeps the heading in the data file: the alternative — a `?? 'some literal'`
   * at the call site — compiles just as well while making the JSON's title dead
   * text that someone could edit with no effect.
   */
  shallow_function_year: ComparabilitySource & { title: string };
  agency_reorganizations: AgencyReorganization[];
}

// ── Org financial summary (Phase 76) — /api/treasury/orgs/:id/financial-summary ──
// One reconciled, always-sourced row per (org, fiscal year) for a nonprofit (EV).
// Bank-authoritative balance/expenses + platform-authoritative income (gross→net).
// Served by the ev-accounts API; goal_amount/goal_label are null until the manual
// goal is set (Phase 76 D-01). Amounts in DOLLARS.

export interface IncomeBySource {
  source: string;
  gross: number;
  fee: number;
  net: number;
}

export interface ReconBySource {
  source: string;
  platform_net: number;
  bank_deposits: number;
  variance: number;
}

export interface UnmatchedDeposit {
  date: string;
  amount: number;
  description: string;
}

export interface OrgFinancialSummary {
  municipality_id: string;
  fiscal_year: number;
  // cash truth (bank-authoritative)
  balance: number;
  balance_as_of: string;
  // burn / runway — runway is stored but NOT displayed (D-06); burn pace is shown
  monthly_burn: number;
  burn_window_months: number;
  runway_months: number | null;
  // income gross→net (platform-authoritative)
  income_gross: number;
  income_fees: number;
  income_net: number;
  /**
   * Donations arrived since the last reconcile (Givebutter webhook), gross.
   * Optional: an API deploy predating 2026-09-22 omits it, which must read as 0.
   * ⚠⚠ RAISED, never ON HAND — never add this to `balance`.
   */
  pending_gross?: number | null;
  income_by_source: IncomeBySource[];
  // reconciliation
  recon_variance: number | null;
  recon_explanation: string | null;
  recon_by_source: ReconBySource[];
  unmatched_deposits: UnmatchedDeposit[];
  // fundraising goal (manual value, D-01); progress = (income_net + pending_gross) / goal_amount (D-02)
  goal_amount: number | null;
  goal_label: string | null;
  // always-sourced standard
  source_name: string;
  source_url: string | null;
  source_date: string;
}
