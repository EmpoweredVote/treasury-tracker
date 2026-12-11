#!/usr/bin/env node
/**
 * California General Fund Revenue (by source) Loader — FY2008-FY2025 ACTUAL
 * Source: State of California Annual Comprehensive Financial Report (ACFR), Governmental Funds
 *   Statement of Revenues, Expenditures and Changes in Fund Balances, GENERAL column
 *   (GAAP basis, in thousands). Published by the State Controller's Office (SCO).
 *   FY2008–FY2019: `https://www.sco.ca.gov/Files-ARD/CAFR/cafr{NN}web.pdf` (CAFR dir)
 *   FY2020–FY2025: `https://www.sco.ca.gov/Files-ARD/ACFR/acfr{NN}web.pdf` (ACFR dir)
 *
 * Phase 99 (ACFR-01 + ACFR-05): original FY2020–FY2025 loads.
 * Phase 104 (DEEP-01): backward extension to FY2008–FY2019 under /Files-ARD/CAFR/.
 *   CA state node id (D-01): e1007bf5-bac9-4b1c-878e-f6834885f850.
 *
 * Control = printed General-column "Total revenues". Each FY's transcribed rev-by-source
 *   categories must tie to the printed Total within $10M or the loader refuses to write
 *   (process.exit(2)). Bookends (recon-confirmed): FY2008 97,774,378k; FY2025 221,591,201k.
 *
 * P2 clamp (ACFR-05/ACFR-08): any negative GF revenue category renders at 0 area with the
 *   true signed value preserved in the label; the root total carries the net (which already
 *   nets the negative). CA market-loss years (FY2009, FY2016) may carry negative investment
 *   income lines — the clamp is wired and will fire.
 *
 * Extraction: pdftotext -table on local PDF copies in _acfr-tmp/ca/ (NOT -layout).
 *   All retained years tie to 0 diff vs. the printed General-column Total revenues.
 *
 * Usage:
 *   node scripts/processCARevenueAcfr.js [--dry-run] [--fy YYYY]
 */
import { createClient } from '@supabase/supabase-js';
import { parseArgs }    from 'node:util';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = dirname(fileURLToPath(import.meta.url));
function loadEnv() {
  for (const f of ['../.env.local', '../.env']) {
    try { const lines = readFileSync(resolve(__dirname, f), 'utf8').split('\n'); for (const line of lines) { const [k, ...v] = line.split('='); if (k && v.length && !process.env[k.trim()]) process.env[k.trim()] = v.join('=').trim(); } } catch {}
  }
}
loadEnv();
const STATE_NAME = 'California'; const POPULATION = 39_538_223;
const STATE_NODE_ID = 'e1007bf5-bac9-4b1c-878e-f6834885f850'; // D-01
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

// FY2008–FY2019 use the /Files-ARD/CAFR/ directory (cafr{NN}web.pdf); FY2020+ use /Files-ARD/ACFR/.
const SOURCES = {
  // Phase 122 (DEEP-05): backward extension FY2002–FY2007. FY2006–2007 = cafr{NN}.pdf (no "web");
  // FY2002–2005 = {YYYY}_cafr{NN}.pdf (year-prefixed). FY2002 is the GASB-34 first year (modern layout, no pre-34 flag).
  2002: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/2002_cafr02.pdf', date: '2002-06-30' },
  2003: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/2003_cafr03.pdf', date: '2003-06-30' },
  2004: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/2004_cafr04.pdf', date: '2004-06-30' },
  2005: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/2005_cafr05.pdf', date: '2005-06-30' },
  2006: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr06.pdf', date: '2006-06-30' },
  2007: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr07.pdf', date: '2007-06-30' },
  2008: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr08web.pdf', date: '2008-06-30' },
  2009: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr09web.pdf', date: '2009-06-30' },
  2010: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr10web.pdf', date: '2010-06-30' },
  2011: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr11web.pdf', date: '2011-06-30' },
  2012: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr12web.pdf', date: '2012-06-30' },
  2013: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr13web.pdf', date: '2013-06-30' },
  2014: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr14web.pdf', date: '2014-06-30' },
  2015: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr15web.pdf', date: '2015-06-30' },
  2016: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr16web.pdf', date: '2016-06-30' },
  2017: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr17web.pdf', date: '2017-06-30' },
  2018: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr18web.pdf', date: '2018-06-30' },
  2019: { url: 'https://www.sco.ca.gov/Files-ARD/CAFR/cafr19web.pdf', date: '2019-06-30' },
  2020: { url: 'https://www.sco.ca.gov/Files-ARD/ACFR/acfr20web.pdf', date: '2020-06-30' },
  2021: { url: 'https://www.sco.ca.gov/Files-ARD/ACFR/acfr21web.pdf', date: '2021-06-30' },
  2022: { url: 'https://www.sco.ca.gov/Files-ARD/ACFR/acfr22web.pdf', date: '2022-06-30' },
  2023: { url: 'https://www.sco.ca.gov/Files-ARD/ACFR/acfr23web.pdf', date: '2023-06-30' },
  2024: { url: 'https://www.sco.ca.gov/Files-ARD/ACFR/acfr24web.pdf', date: '2024-06-30' },
  2025: { url: 'https://www.sco.ca.gov/Files-ARD/ACFR/acfr25web.pdf', date: '2025-06-30' },
};
const dataSource = (fy) => `California State ACFR — General Fund Revenue (FY${fy} actual, GAAP basis)`;

// General Fund net revenues by source — State of CA ACFR, GENERAL column (in $).
// Verbatim ACFR revenue source names. total = printed General-column "Total revenues".
// All sums verified to 0 diff. No negative categories in this window (clamp still wired).
const REVENUE = {
  // Phase 122 (DEEP-05): FY2002–FY2007, GENERAL column Total revenues (full dollars = printed thousands ×1,000).
  // Verbatim ACFR source names. All 6 years tie exactly ($0) to the printed General-column Total revenues.
  // No negative GF revenue line in any of FY2002–FY2007 (investment income positive throughout) → P2 clamp does not fire these years.
  2002: { total: 63_942_875_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',      total: 32_874_734_000 },
    { name: 'Sales and use taxes',        total: 21_348_052_000 },
    { name: 'Corporation taxes',          total:  4_553_105_000 },
    { name: 'Insurance taxes',            total:  1_599_064_000 },
    { name: 'Other taxes',                total:  1_434_999_000 },
    { name: 'Intergovernmental',          total:      4_177_000 },
    { name: 'Licenses and permits',       total:     48_346_000 },
    { name: 'Natural resources',          total:     15_363_000 },
    { name: 'Charges for services',       total:    124_927_000 },
    { name: 'Fees',                       total:    246_202_000 },
    { name: 'Penalties',                  total:     39_002_000 },
    { name: 'Investment and interest',    total:    768_452_000 },
    { name: 'Other',                      total:    886_452_000 },
  ]},
  2003: { total: 66_133_497_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',      total: 32_661_274_000 },
    { name: 'Sales and use taxes',        total: 22_425_495_000 },
    { name: 'Corporation taxes',          total:  6_861_200_000 },
    { name: 'Insurance taxes',            total:  1_886_312_000 },
    { name: 'Other taxes',                total:  1_180_387_000 },
    { name: 'Intergovernmental',          total:      3_218_000 },
    { name: 'Licenses and permits',       total:     47_360_000 },
    { name: 'Charges for services',       total:    129_327_000 },
    { name: 'Fees',                       total:     15_484_000 },
    { name: 'Penalties',                  total:     60_808_000 },
    { name: 'Investment and interest',    total:    359_527_000 },
    { name: 'Other',                      total:    503_105_000 },
  ]},
  2004: { total: 74_692_896_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',      total: 37_722_839_000 },
    { name: 'Sales and use taxes',        total: 23_846_748_000 },
    { name: 'Corporation taxes',          total:  8_379_316_000 },
    { name: 'Insurance taxes',            total:  2_119_315_000 },
    { name: 'Other taxes',                total:    822_336_000 },
    { name: 'Intergovernmental',          total:      3_763_000 },
    { name: 'Licenses and permits',       total:     49_097_000 },
    { name: 'Charges for services',       total:    122_394_000 },
    { name: 'Fees',                       total:     82_357_000 },
    { name: 'Penalties',                  total:     25_724_000 },
    { name: 'Investment and interest',    total:    139_700_000 },
    { name: 'Escheat',                    total:    598_681_000 },
    { name: 'Other',                      total:    780_626_000 },
  ]},
  2005: { total: 84_280_930_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',      total: 42_424_929_000 },
    { name: 'Sales and use taxes',        total: 25_782_760_000 },
    { name: 'Corporation taxes',          total: 11_191_937_000 },
    { name: 'Insurance taxes',            total:  2_231_060_000 },
    { name: 'Other taxes',                total:    778_172_000 },
    { name: 'Licenses and permits',       total:     42_328_000 },
    { name: 'Charges for services',       total:    127_607_000 },
    { name: 'Fees',                       total:    172_059_000 },
    { name: 'Penalties',                  total:     54_673_000 },
    { name: 'Investment and interest',    total:    241_824_000 },
    { name: 'Escheat',                    total:    525_897_000 },
    { name: 'Other',                      total:    707_684_000 },
  ]},
  2006: { total: 93_412_784_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',      total: 49_903_435_000 },
    { name: 'Sales and use taxes',        total: 27_613_417_000 },
    { name: 'Corporation taxes',          total: 10_709_792_000 },
    { name: 'Insurance taxes',            total:  2_212_916_000 },
    { name: 'Other taxes',                total:    458_644_000 },
    { name: 'Licenses and permits',       total:     47_286_000 },
    { name: 'Charges for services',       total:    193_390_000 },
    { name: 'Fees',                       total:    577_635_000 },
    { name: 'Penalties',                  total:     65_399_000 },
    { name: 'Investment and interest',    total:    458_406_000 },
    { name: 'Escheat',                    total:    291_549_000 },
    { name: 'Other',                      total:    880_915_000 },
  ]},
  2007: { total: 96_309_497_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',      total: 52_350_764_000 },
    { name: 'Sales and use taxes',        total: 27_402_715_000 },
    { name: 'Corporation taxes',          total: 11_210_267_000 },
    { name: 'Insurance taxes',            total:  2_165_567_000 },
    { name: 'Other taxes',                total:    537_736_000 },
    { name: 'Licenses and permits',       total:     17_331_000 },
    { name: 'Charges for services',       total:    168_934_000 },
    { name: 'Fees',                       total:    586_448_000 },
    { name: 'Penalties',                  total:     50_169_000 },
    { name: 'Investment and interest',    total:    561_766_000 },
    { name: 'Escheat',                    total:    334_002_000 },
    { name: 'Other',                      total:    923_798_000 },
  ]},
  2008: { total: 97_774_378_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 54_214_285_000 },
    { name: 'Sales and use taxes',       total: 26_598_820_000 },
    { name: 'Corporation taxes',         total: 11_201_468_000 },
    { name: 'Insurance taxes',           total:  2_190_870_000 },
    { name: 'Other taxes',               total:    494_427_000 },
    { name: 'Intergovernmental',         total:              0 },
    { name: 'Licenses and permits',      total:        792_000 },
    { name: 'Charges for services',      total:    190_992_000 },
    { name: 'Fees',                      total:    796_517_000 },
    { name: 'Penalties',                 total:     52_724_000 },
    { name: 'Investment and interest',   total:    581_535_000 },
    { name: 'Escheat',                   total:    282_287_000 },
    { name: 'Other',                     total:  1_169_661_000 },
  ]},
  2009: { total: 84_202_979_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 44_685_899_000 },
    { name: 'Sales and use taxes',       total: 23_781_261_000 },
    { name: 'Corporation taxes',         total: 10_738_140_000 },
    { name: 'Insurance taxes',           total:  2_063_555_000 },
    { name: 'Other taxes',               total:    485_966_000 },
    { name: 'Intergovernmental',         total:              0 },
    { name: 'Licenses and permits',      total:    224_071_000 },
    { name: 'Charges for services',      total:    189_899_000 },
    { name: 'Fees',                      total:    298_741_000 },
    { name: 'Penalties',                 total:     85_358_000 },
    { name: 'Investment and interest',   total:    556_511_000 },
    { name: 'Escheat',                   total:    315_642_000 },
    { name: 'Other',                     total:    777_936_000 },
  ]},
  2010: { total: 85_129_367_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 43_086_228_000 },
    { name: 'Sales and use taxes',       total: 26_881_420_000 },
    { name: 'Corporation taxes',         total:  9_467_611_000 },
    { name: 'Insurance taxes',           total:  1_998_425_000 },
    { name: 'Other taxes',               total:    462_311_000 },
    { name: 'Intergovernmental',         total:              0 },
    { name: 'Licenses and permits',      total:  1_385_394_000 },
    { name: 'Charges for services',      total:    243_320_000 },
    { name: 'Fees',                      total:    638_819_000 },
    { name: 'Penalties',                 total:     55_554_000 },
    { name: 'Investment and interest',   total:     76_148_000 },
    { name: 'Escheat',                   total:    149_996_000 },
    { name: 'Other',                     total:    684_141_000 },
  ]},
  2011: { total: 93_479_815_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 50_785_782_000 },
    { name: 'Sales and use taxes',       total: 27_013_675_000 },
    { name: 'Corporation taxes',         total:  9_433_416_000 },
    { name: 'Insurance taxes',           total:  2_076_804_000 },
    { name: 'Other taxes',               total:    566_241_000 },
    { name: 'Intergovernmental',         total:              0 },
    { name: 'Licenses and permits',      total:  1_335_511_000 },
    { name: 'Charges for services',      total:    244_448_000 },
    { name: 'Fees',                      total:    822_308_000 },
    { name: 'Penalties',                 total:    165_567_000 },
    { name: 'Investment and interest',   total:     38_928_000 },
    { name: 'Escheat',                   total:    229_133_000 },
    { name: 'Other',                     total:    768_002_000 },
  ]},
  2012: { total: 86_536_015_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 53_597_172_000 },
    { name: 'Sales and use taxes',       total: 18_618_281_000 },
    { name: 'Corporation taxes',         total:  8_609_935_000 },
    { name: 'Motor vehicle excise taxes',total:              0 },
    { name: 'Insurance taxes',           total:  2_157_094_000 },
    { name: 'Other taxes',               total:    539_119_000 },
    { name: 'Intergovernmental',         total:              0 },
    { name: 'Licenses and permits',      total:     78_198_000 },
    { name: 'Charges for services',      total:    242_208_000 },
    { name: 'Fees',                      total:    961_375_000 },
    { name: 'Penalties',                 total:    270_664_000 },
    { name: 'Investment and interest',   total:     33_092_000 },
    { name: 'Escheat',                   total:    372_215_000 },
    { name: 'Other',                     total:  1_056_662_000 },
  ]},
  2013: { total: 99_379_153_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 66_220_132_000 },
    { name: 'Sales and use taxes',       total: 20_429_772_000 },
    { name: 'Corporation taxes',         total:  7_261_910_000 },
    { name: 'Motor vehicle excise taxes',total:              0 },
    { name: 'Insurance taxes',           total:  2_262_567_000 },
    { name: 'Other taxes',               total:    691_790_000 },
    { name: 'Intergovernmental',         total:              0 },
    { name: 'Licenses and permits',      total:     15_063_000 },
    { name: 'Charges for services',      total:    259_560_000 },
    { name: 'Fees',                      total:    631_376_000 },
    { name: 'Penalties',                 total:    151_782_000 },
    { name: 'Investment and interest',   total:     29_624_000 },
    { name: 'Escheat',                   total:    551_580_000 },
    { name: 'Other',                     total:    873_997_000 },
  ]},
  2014: { total: 104_182_125_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 67_584_256_000 },
    { name: 'Sales and use taxes',       total: 22_287_696_000 },
    { name: 'Corporation taxes',         total:  9_242_454_000 },
    { name: 'Motor vehicle excise taxes',total:              0 },
    { name: 'Insurance taxes',           total:  2_372_326_000 },
    { name: 'Other taxes',               total:    720_206_000 },
    { name: 'Intergovernmental',         total:              0 },
    { name: 'Licenses and permits',      total:      9_278_000 },
    { name: 'Charges for services',      total:    271_117_000 },
    { name: 'Fees',                      total:     12_015_000 },
    { name: 'Penalties',                 total:    226_493_000 },
    { name: 'Investment and interest',   total:     22_578_000 },
    { name: 'Escheat',                   total:    487_869_000 },
    { name: 'Other',                     total:    945_837_000 },
  ]},
  2015: { total: 116_777_374_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 76_879_115_000 },
    { name: 'Sales and use taxes',       total: 23_639_933_000 },
    { name: 'Corporation taxes',         total: 10_780_647_000 },
    { name: 'Motor vehicle excise taxes',total:              0 },
    { name: 'Insurance taxes',           total:  2_456_208_000 },
    { name: 'Other taxes',               total:    690_901_000 },
    { name: 'Intergovernmental',         total:              0 },
    { name: 'Licenses and permits',      total:      8_025_000 },
    { name: 'Charges for services',      total:    298_709_000 },
    { name: 'Fees',                      total:    257_260_000 },
    { name: 'Penalties',                 total:    590_604_000 },
    { name: 'Investment and interest',   total:     25_412_000 },
    { name: 'Escheat',                   total:    400_768_000 },
    { name: 'Other',                     total:    749_792_000 },
  ]},
  2016: { total: 117_573_422_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 78_510_777_000 },
    { name: 'Sales and use taxes',       total: 24_837_111_000 },
    { name: 'Corporation taxes',         total:  9_214_173_000 },
    { name: 'Motor vehicle excise taxes',total:    113_000_000 },
    { name: 'Insurance taxes',           total:  2_569_104_000 },
    { name: 'Other taxes',               total:    599_375_000 },
    { name: 'Intergovernmental',         total:              0 },
    { name: 'Licenses and permits',      total:      6_929_000 },
    { name: 'Charges for services',      total:    329_038_000 },
    { name: 'Fees',                      total:    288_858_000 },
    { name: 'Penalties',                 total:    273_936_000 },
    { name: 'Investment and interest',   total:     42_819_000 },
    { name: 'Escheat',                   total:    304_945_000 },
    { name: 'Other',                     total:    483_357_000 },
  ]},
  2017: { total: 125_121_644_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 84_253_851_000 },
    { name: 'Sales and use taxes',       total: 24_921_347_000 },
    { name: 'Corporation taxes',         total: 11_125_198_000 },
    { name: 'Motor vehicle excise taxes',total:     80_033_000 },
    { name: 'Insurance taxes',           total:  2_427_851_000 },
    { name: 'Managed care organization enrollment tax', total: 0 },
    { name: 'Other taxes',               total:    604_685_000 },
    { name: 'Intergovernmental',         total:              0 },
    { name: 'Licenses and permits',      total:      5_563_000 },
    { name: 'Charges for services',      total:    298_997_000 },
    { name: 'Fees',                      total:    242_054_000 },
    { name: 'Penalties',                 total:    288_560_000 },
    { name: 'Investment and interest',   total:    106_614_000 },
    { name: 'Escheat',                   total:    325_638_000 },
    { name: 'Other',                     total:    441_253_000 },
  ]},
  2018: { total: 135_625_020_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 92_808_996_000 },
    { name: 'Sales and use taxes',       total: 25_090_956_000 },
    { name: 'Corporation taxes',         total: 12_597_928_000 },
    { name: 'Motor vehicle excise taxes',total:    101_307_000 },
    { name: 'Insurance taxes',           total:  2_563_904_000 },
    { name: 'Managed care organization enrollment tax', total: 0 },
    { name: 'Other taxes',               total:    614_421_000 },
    { name: 'Intergovernmental',         total:              0 },
    { name: 'Licenses and permits',      total:      6_193_000 },
    { name: 'Charges for services',      total:    389_297_000 },
    { name: 'Fees',                      total:     44_302_000 },
    { name: 'Penalties',                 total:    248_828_000 },
    { name: 'Investment and interest',   total:    264_675_000 },
    { name: 'Escheat',                   total:    378_177_000 },
    { name: 'Other',                     total:    516_036_000 },
  ]},
  2019: { total: 140_503_627_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 95_026_913_000 },
    { name: 'Sales and use taxes',       total: 25_701_417_000 },
    { name: 'Corporation taxes',         total: 14_038_348_000 },
    { name: 'Motor vehicle excise taxes',total:     95_590_000 },
    { name: 'Insurance taxes',           total:  2_734_068_000 },
    { name: 'Managed care organization enrollment tax', total: 0 },
    { name: 'Other taxes',               total:    588_040_000 },
    { name: 'Intergovernmental',         total:              0 },
    { name: 'Licenses and permits',      total:      8_119_000 },
    { name: 'Charges for services',      total:    380_347_000 },
    { name: 'Fees',                      total:     17_205_000 },
    { name: 'Penalties',                 total:    270_302_000 },
    { name: 'Investment and interest',   total:    687_833_000 },
    { name: 'Escheat',                   total:    447_399_000 },
    { name: 'Other',                     total:    508_046_000 },
  ]},
  2020: { total: 155_923_876_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 110_352_220_000 },
    { name: 'Sales and use taxes',       total:  25_461_893_000 },
    { name: 'Corporation taxes',         total:  13_722_735_000 },
    { name: 'Motor vehicle excise taxes',total:     142_729_000 },
    { name: 'Insurance taxes',           total:   3_158_183_000 },
    { name: 'Other taxes',               total:     636_243_000 },
    { name: 'Intergovernmental',         total:               0 },
    { name: 'Licenses and permits',      total:       7_799_000 },
    { name: 'Charges for services',      total:     376_317_000 },
    { name: 'Fees',                      total:      19_477_000 },
    { name: 'Penalties',                 total:     372_130_000 },
    { name: 'Investment and interest',   total:     575_818_000 },
    { name: 'Escheat',                   total:     614_394_000 },
    { name: 'Other',                     total:     483_938_000 },
  ]},
  2021: { total: 196_987_037_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 129_514_535_000 },
    { name: 'Sales and use taxes',       total:  29_114_297_000 },
    { name: 'Corporation taxes',         total:  32_122_361_000 },
    { name: 'Motor vehicle excise taxes',total:     145_522_000 },
    { name: 'Insurance taxes',           total:   3_156_993_000 },
    { name: 'Other taxes',               total:     644_877_000 },
    { name: 'Intergovernmental',         total:               0 },
    { name: 'Licenses and permits',      total:       8_105_000 },
    { name: 'Charges for services',      total:     367_807_000 },
    { name: 'Fees',                      total:      15_250_000 },
    { name: 'Penalties',                 total:     546_536_000 },
    { name: 'Investment and interest',   total:     125_167_000 },
    { name: 'Escheat',                   total:     640_226_000 },
    { name: 'Other',                     total:     585_361_000 },
  ]},
  2022: { total: 199_159_368_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 123_335_790_000 },
    { name: 'Sales and use taxes',       total:  32_794_344_000 },
    { name: 'Corporation taxes',         total:  35_824_715_000 },
    { name: 'Motor vehicle excise taxes',total:     156_593_000 },
    { name: 'Insurance taxes',           total:   3_516_612_000 },
    { name: 'Other taxes',               total:     702_572_000 },
    { name: 'Intergovernmental',         total:       1_117_000 },
    { name: 'Licenses and permits',      total:       7_884_000 },
    { name: 'Charges for services',      total:     302_701_000 },
    { name: 'Fees',                      total:      17_634_000 },
    { name: 'Penalties',                 total:     767_567_000 },
    { name: 'Investment and interest',   total:     408_597_000 },
    { name: 'Escheat',                   total:     660_143_000 },
    { name: 'Other',                     total:     663_099_000 },
  ]},
  2023: { total: 192_452_181_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 112_736_701_000 },
    { name: 'Sales and use taxes',       total:  33_128_145_000 },
    { name: 'Corporation taxes',         total:  36_662_999_000 },
    { name: 'Motor vehicle excise taxes',total:     156_321_000 },
    { name: 'Insurance taxes',           total:   3_720_620_000 },
    { name: 'Other taxes',               total:     682_050_000 },
    { name: 'Intergovernmental',         total:       3_200_000 },
    { name: 'Licenses and permits',      total:       7_806_000 },
    { name: 'Charges for services',      total:     420_749_000 },
    { name: 'Fees',                      total:      16_717_000 },
    { name: 'Penalties',                 total:     872_820_000 },
    { name: 'Investment and interest',   total:   2_435_353_000 },
    { name: 'Escheat',                   total:     876_109_000 },
    { name: 'Other',                     total:     732_591_000 },
  ]},
  2024: { total: 195_343_696_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 114_316_015_000 },
    { name: 'Sales and use taxes',       total:  33_179_166_000 },
    { name: 'Corporation taxes',         total:  37_298_102_000 },
    { name: 'Motor vehicle excise taxes',total:     169_780_000 },
    { name: 'Insurance taxes',           total:   3_964_555_000 },
    { name: 'Other taxes',               total:     642_873_000 },
    { name: 'Intergovernmental',         total:      17_841_000 },
    { name: 'Licenses and permits',      total:       5_961_000 },
    { name: 'Charges for services',      total:     372_133_000 },
    { name: 'Fees',                      total:      19_225_000 },
    { name: 'Penalties',                 total:     549_560_000 },
    { name: 'Investment and interest',   total:   3_028_301_000 },
    { name: 'Escheat',                   total:     848_242_000 },
    { name: 'Other',                     total:     931_942_000 },
  ]},
  2025: { total: 221_591_201_000, confidence: 'actual', categories: [
    { name: 'Personal income taxes',     total: 134_221_314_000 },
    { name: 'Sales and use taxes',       total:  33_680_105_000 },
    { name: 'Corporation taxes',         total:  42_299_552_000 },
    { name: 'Motor vehicle excise taxes',total:     168_853_000 },
    { name: 'Insurance taxes',           total:   4_278_061_000 },
    { name: 'Managed care organization enrollment tax', total: 0 },
    { name: 'Other taxes',               total:     661_069_000 },
    { name: 'Intergovernmental',         total:     341_540_000 },
    { name: 'Licenses and permits',      total:       5_599_000 },
    { name: 'Charges for services',      total:     364_036_000 },
    { name: 'Fees',                      total:      18_431_000 },
    { name: 'Penalties',                 total:     649_929_000 },
    { name: 'Investment and interest',   total:   3_169_096_000 },
    { name: 'Escheat',                   total:     969_434_000 },
    { name: 'Other',                     total:     764_182_000 },
  ]},
};

// P2: clamp negative rendered area to 0; preserve signed value in the label.
function clampForRender(amount) { return Math.max(amount, 0); }

function validate(fy) {
  const { total, categories } = REVENUE[fy]; let ok = true; let catSum = 0;
  for (const cat of categories) catSum += cat.total;
  if (Math.abs(catSum - total) > 10_000_000) { console.error(`FY${fy} sum ${catSum} ≠ total ${total} (diff ${catSum - total})`); ok = false; }
  return ok;
}
function buildTree(fy) {
  const { total, categories } = REVENUE[fy];
  const children = categories.filter(c => c.total !== 0).map(cat => {
    const rendered = clampForRender(cat.total);
    const label = cat.total < 0 ? `${cat.name} (net loss — shown at 0)` : cat.name;
    return { n: label, a: rendered, i: [] };
  });
  children.sort((a, b) => b.a - a.a);
  return { jsonTree: [{ n: 'California General Fund Revenue', a: total, c: children }], total, rowCount: children.length };
}

async function main() {
  const { values: opts } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false }, fy: { type: 'string' } }, strict: false });
  const dryRun = opts['dry-run']; const targetFY = opts.fy ? parseInt(opts.fy, 10) : null;
  const years = targetFY ? [targetFY] : [2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
  console.log(`${STATE_NAME} GF Revenue Loader (ACTUAL — ACFR GAAP basis)${dryRun ? ' (dry-run)' : ''}\nFiscal years: ${years.join(', ')}\n`);
  if (!SUPABASE_KEY && !dryRun) { console.error('Missing SUPABASE_SERVICE_KEY'); process.exit(2); }
  const supabase = dryRun ? null : createClient(SUPABASE_URL, SUPABASE_KEY);
  let muniId = STATE_NODE_ID;
  if (!dryRun) {
    const { data: muni, error } = await supabase.schema('treasury').from('municipalities').select('id,name').eq('id', STATE_NODE_ID).single();
    if (error || !muni) { console.error(`${STATE_NAME} state node ${STATE_NODE_ID} not found`); process.exit(2); }
    muniId = muni.id; console.log(`Municipality: ${muni.name} (${muniId})\n`);
  }
  let ds;
  if (!dryRun) {
    const srcPayload = { name: 'California General Fund Revenue', api_type: 'pdf_download', dataset_type: 'revenue', dataset_id: 'ca-acfr-gf-revenue', base_url: 'https://www.sco.ca.gov/ard_state_acfr.html', fiscal_years: [2002,2003,2004,2005,2006,2007,2008,2009,2010,2011,2012,2013,2014,2015,2016,2017,2018,2019,2020,2021,2022,2023,2024,2025], municipality_id: muniId };
    // Ephemeral RPC parameter vehicle (WR-05 / LOAD-01): budgets rows carry text-stamp provenance, so a persistent data_sources row is unreferenceable residue — create fresh here, delete at end of run.
    await supabase.schema('treasury').from('data_sources').delete().eq('dataset_id', srcPayload.dataset_id);
    const { data: dsRow, error: dsErr } = await supabase.schema('treasury').from('data_sources').insert(srcPayload).select().single(); if (dsErr) { console.error('insert failed:', dsErr.message); process.exit(2); } ds = dsRow; console.log(`data_source created (ephemeral): ${ds.id}`);
    console.log('');
  }
  for (const fy of years) {
    if (!REVENUE[fy] || !SOURCES[fy]) { console.warn(`No data/source for FY${fy}`); continue; }
    console.log(`── FY${fy} ─────────────────────────────────────────────`);
    if (!validate(fy)) { process.exit(2); }
    console.log(`FY${fy} validation: PASS  (${REVENUE[fy].confidence})`);
    const { jsonTree, total, rowCount } = buildTree(fy);
    const cats = jsonTree[0].c;
    console.log(`\n${'Category'.padEnd(46)} ${'Amount ($)'.padStart(18)}`); console.log('─'.repeat(66));
    for (const cat of cats) console.log(`  ${cat.n.slice(0,44).padEnd(44)}${Math.round(cat.a).toLocaleString().padStart(18)}`);
    const neg = REVENUE[fy].categories.filter(c => c.total < 0);
    for (const c of neg) console.log(`  [Note: ${c.name} true value: ${c.total.toLocaleString()} (net loss — shown at 0)]`);
    console.log('─'.repeat(66)); console.log(`${'TOTAL REVENUES'.padEnd(46)}${Math.round(total).toLocaleString().padStart(18)}`);
    console.log(`Per-capita: $${Math.round(total/POPULATION).toLocaleString()}/person\n`);
    if (dryRun) { console.log(`(dry-run)\n`); continue; }
    const { data: r, error: rpcErr } = await supabase.rpc('treasury_sync_budget_tree', { p_data_source_id: ds.id, p_fiscal_year: fy, p_dataset_type: 'revenue', p_total: total, p_tree: jsonTree, p_row_count: rowCount, p_triggered_by: 'bulk_load' });
    if (rpcErr) { console.error(`RPC error: ${rpcErr.message}`); process.exit(2); }
    if (r?.error) { console.error(`RPC error: ${r.error}`); process.exit(2); }
    console.log(`Loaded ${r?.rows_inserted ?? rowCount} rows for FY${fy}`);
    const { data: bud } = await supabase.schema('treasury').from('budgets').select('id').eq('municipality_id', muniId).eq('fiscal_year', fy).eq('dataset_type', 'revenue').maybeSingle();
    if (bud?.id) {
      const { error: upErr } = await supabase.schema('treasury').from('budgets').update({ source_url: SOURCES[fy].url, source_date: SOURCES[fy].date, data_source: dataSource(fy) }).eq('id', bud.id);
      if (upErr) { console.error(`source stamp failed: ${upErr.message}`); process.exit(2); }
      console.log(`Stamped source on FY${fy} revenue row (GAAP basis)\n`);
    } else { console.error(`Could not find FY${fy} revenue budget row to stamp source`); process.exit(2); }
  }
  if (!dryRun && ds) await supabase.schema('treasury').from('data_sources').delete().eq('id', ds.id); // ephemeral cleanup — leaves 0 residue (WR-05 / LOAD-01)
  console.log('Done.');
}
// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch(e => { console.error('Fatal:', e.message); process.exit(2); });
