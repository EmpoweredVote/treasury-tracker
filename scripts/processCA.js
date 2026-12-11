#!/usr/bin/env node
/**
 * California General Fund Operating (Expenditure) Loader — FY2008-FY2025 ACTUAL
 * Source: State of California Annual Comprehensive Financial Report (ACFR), Governmental Funds
 *   Statement of Revenues, Expenditures and Changes in Fund Balances, GENERAL column
 *   (GAAP basis, in thousands). Published by the State Controller's Office (SCO).
 *   FY2008–FY2019: `https://www.sco.ca.gov/Files-ARD/CAFR/cafr{NN}web.pdf` (CAFR dir)
 *   FY2020–FY2025: `https://www.sco.ca.gov/Files-ARD/ACFR/acfr{NN}web.pdf` (ACFR dir)
 *
 * Phase 99 (ACFR-01): original FY2020–FY2025 loads.
 * Phase 104 (DEEP-01): backward extension to FY2008–FY2019 under /Files-ARD/CAFR/.
 *   The CA state node id is fixed (D-01): e1007bf5-bac9-4b1c-878e-f6834885f850.
 *
 * Control = printed General-column "Total expenditures". Each FY's transcribed
 *   spend-by-function categories must tie to the printed Total within $10M or the loader
 *   refuses to write (process.exit(2)).
 *
 * Extraction: pdftotext -table on local PDF copies in _acfr-tmp/ca/ (NOT -layout).
 *   All retained years tie to 0 diff vs. the printed General-column Total expenditures.
 *   Bookends (recon-confirmed): FY2008 Total revenues 97,774,378k; FY2025 221,591,201k.
 *   Negative GF categories render via clampForRender (ACFR-08).
 *
 * Usage:
 *   node scripts/processCA.js [--dry-run] [--fy YYYY]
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
const STATE_NODE_ID = 'e1007bf5-bac9-4b1c-878e-f6834885f850'; // D-01: upgrade this node in place
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

// Per-FY source: each year's own published State of California ACFR (source_date = Jun 30 FYE).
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
const dataSource = (fy) => `California State ACFR — General Fund (FY${fy} actual, GAAP basis)`;

// General Fund expenditures by function — State of CA ACFR, GENERAL column (in $).
// Function-level totals (depth-1 leaves under the GF root). Verbatim ACFR function names.
// total = printed General-column "Total expenditures". All sums verified to 0 diff.
const EXPENDITURES = {
  // Phase 122 (DEEP-05): FY2002–FY2007, GENERAL column Total expenditures (full dollars = printed thousands ×1,000).
  // Verbatim older CA function names (Resources / Correctional programs / Tax relief / Business and transportation etc.).
  // All 6 years tie exactly ($0) to the printed General-column Total expenditures via extract_gf.py.
  2002: { total: 73_900_709_000, confidence: 'actual', categories: [
    { name: 'General government',            total:  2_472_796_000 },
    { name: 'Education',                     total: 36_962_138_000 },
    { name: 'Health and human services',     total: 21_457_530_000 },
    { name: 'Resources',                     total:  1_654_369_000 },
    { name: 'State and consumer services',   total:    586_310_000 },
    { name: 'Business and transportation',   total:     91_711_000 },
    { name: 'Correctional programs',         total:  5_195_339_000 },
    { name: 'Tax relief',                    total:  2_790_125_000 },
    { name: 'Capital outlay',                total:    274_955_000 },
    { name: 'Principal retirement',          total:  1_158_380_000 },
    { name: 'Interest and fiscal charges',   total:  1_257_056_000 },
  ]},
  2003: { total: 76_571_568_000, confidence: 'actual', categories: [
    { name: 'General government',            total:  2_409_661_000 },
    { name: 'Education',                     total: 37_644_568_000 },
    { name: 'Health and human services',     total: 22_827_502_000 },
    { name: 'Resources',                     total:  1_023_964_000 },
    { name: 'State and consumer services',   total:    459_975_000 },
    { name: 'Business and transportation',   total:     64_658_000 },
    { name: 'Correctional programs',         total:  5_715_949_000 },
    { name: 'Tax relief',                    total:  3_897_106_000 },
    { name: 'Capital outlay',                total:    515_996_000 },
    { name: 'Principal retirement',          total:    491_168_000 },
    { name: 'Interest and fiscal charges',   total:  1_521_021_000 },
  ]},
  2004: { total: 73_714_298_000, confidence: 'actual', categories: [
    { name: 'General government',                  total:  2_033_317_000 },
    { name: 'Education',                           total: 36_349_973_000 },
    { name: 'Health and human services',           total: 23_555_792_000 },
    { name: 'Resources',                           total:    947_332_000 },
    { name: 'State and consumer services',         total:    460_431_000 },
    { name: 'Business and transportation',         total:      8_918_000 },
    { name: 'Correctional programs',               total:  5_230_381_000 },
    { name: 'Tax relief',                          total:  2_983_818_000 },
    { name: 'Capital outlay',                      total:     85_390_000 },
    { name: 'Bond and commercial paper retirement', total:   450_749_000 },
    { name: 'Interest and fiscal charges',         total:  1_608_197_000 },
  ]},
  2005: { total: 80_367_868_000, confidence: 'actual', categories: [
    { name: 'General government',                  total:  2_259_495_000 },
    { name: 'Education',                           total: 40_876_513_000 },
    { name: 'Health and human services',           total: 24_810_689_000 },
    { name: 'Resources',                           total:    858_262_000 },
    { name: 'State and consumer services',         total:    493_037_000 },
    { name: 'Business and transportation',         total:     12_428_000 },
    { name: 'Correctional programs',               total:  6_622_819_000 },
    { name: 'Tax relief',                          total:    949_428_000 },
    { name: 'Capital outlay',                      total:    414_738_000 },
    { name: 'Bond and commercial paper retirement', total: 1_346_146_000 },
    { name: 'Interest and fiscal charges',         total:  1_724_313_000 },
  ]},
  2006: { total: 89_196_958_000, confidence: 'actual', categories: [
    { name: 'General government',                  total:  2_427_166_000 },
    { name: 'Education',                           total: 46_649_106_000 },
    { name: 'Health and human services',           total: 26_157_469_000 },
    { name: 'Resources',                           total:  1_002_126_000 },
    { name: 'State and consumer services',         total:    484_488_000 },
    { name: 'Business and transportation',         total:    245_711_000 },
    { name: 'Correctional programs',               total:  7_528_417_000 },
    { name: 'Tax relief',                          total:    810_236_000 },
    { name: 'Capital outlay',                      total:    748_037_000 },
    { name: 'Bond and commercial paper retirement', total: 1_380_372_000 },
    { name: 'Interest and fiscal charges',         total:  1_763_830_000 },
  ]},
  2007: { total: 96_186_583_000, confidence: 'actual', categories: [
    { name: 'General government',                  total:  2_608_056_000 },
    { name: 'Education',                           total: 49_343_928_000 },
    { name: 'Health and human services',           total: 28_945_062_000 },
    { name: 'Resources',                           total:  1_455_477_000 },
    { name: 'State and consumer services',         total:    538_343_000 },
    { name: 'Business and transportation',         total:     13_624_000 },
    { name: 'Correctional programs',               total:  8_811_099_000 },
    { name: 'Tax relief',                          total:    958_004_000 },
    { name: 'Capital outlay',                      total:    178_936_000 },
    { name: 'Bond and commercial paper retirement', total: 1_416_946_000 },
    { name: 'Interest and fiscal charges',         total:  1_917_108_000 },
  ]},
  2008: { total: 98_975_042_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  2_238_325_000 },
    { name: 'Education',                                        total: 51_091_244_000 },
    { name: 'Health and human services',                        total: 29_147_545_000 },
    { name: 'Resources',                                        total:  1_468_516_000 },
    { name: 'State and consumer services',                      total:    539_094_000 },
    { name: 'Business and transportation',                      total:     11_454_000 },
    { name: 'Correctional programs',                            total:  9_695_223_000 },
    { name: 'Tax relief',                                       total:    957_190_000 },
    { name: 'Capital outlay',                                   total:    268_686_000 },
    { name: 'Bond and commercial paper retirement',             total:  1_455_885_000 },
    { name: 'Interest and fiscal charges',                      total:  2_101_880_000 },
  ]},
  2009: { total: 92_605_222_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  3_402_099_000 },
    { name: 'Education',                                        total: 45_981_446_000 },
    { name: 'Health and human services',                        total: 27_967_454_000 },
    { name: 'Resources',                                        total:  1_255_879_000 },
    { name: 'State and consumer services',                      total:    528_585_000 },
    { name: 'Business and transportation',                      total:    104_366_000 },
    { name: 'Correctional programs',                            total:  8_934_157_000 },
    { name: 'Capital outlay',                                   total:    364_813_000 },
    { name: 'Bond and commercial paper retirement',             total:  1_668_514_000 },
    { name: 'Interest and fiscal charges',                      total:  2_397_909_000 },
  ]},
  2010: { total: 87_247_026_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  2_595_067_000 },
    { name: 'Education',                                        total: 44_197_231_000 },
    { name: 'Health and human services',                        total: 24_105_378_000 },
    { name: 'Resources',                                        total:  1_168_842_000 },
    { name: 'State and consumer services',                      total:    483_020_000 },
    { name: 'Business and transportation',                      total:      7_901_000 },
    { name: 'Correctional programs',                            total:  8_927_213_000 },
    { name: 'Capital outlay',                                   total:    811_816_000 },
    { name: 'Bond and commercial paper retirement',             total:  1_905_413_000 },
    { name: 'Interest and fiscal charges',                      total:  3_045_145_000 },
  ]},
  2011: { total: 90_431_674_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  3_423_934_000 },
    { name: 'Education',                                        total: 43_532_898_000 },
    { name: 'Health and human services',                        total: 27_783_447_000 },
    { name: 'Resources',                                        total:    879_201_000 },
    { name: 'State and consumer services',                      total:    550_020_000 },
    { name: 'Business and transportation',                      total:      8_953_000 },
    { name: 'Correctional programs',                            total:  9_108_430_000 },
    { name: 'Capital outlay',                                   total:    204_631_000 },
    { name: 'Bond and commercial paper retirement',             total:  1_793_294_000 },
    { name: 'Interest and fiscal charges',                      total:  3_146_866_000 },
  ]},
  2012: { total: 88_281_652_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  3_535_755_000 },
    { name: 'Education',                                        total: 42_092_217_000 },
    { name: 'Health and human services',                        total: 27_716_347_000 },
    { name: 'Resources',                                        total:  1_031_292_000 },
    { name: 'State and consumer services',                      total:    598_875_000 },
    { name: 'Business and transportation',                      total:      6_063_000 },
    { name: 'Correctional programs',                            total:  7_908_396_000 },
    { name: 'Capital outlay',                                   total:    528_804_000 },
    { name: 'Bond and commercial paper retirement',             total:  1_680_445_000 },
    { name: 'Interest and fiscal charges',                      total:  3_183_458_000 },
  ]},
  2013: { total: 90_114_980_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  5_179_368_000 },
    { name: 'Education',                                        total: 41_556_256_000 },
    { name: 'Health and human services',                        total: 28_164_652_000 },
    { name: 'Resources',                                        total:  1_144_918_000 },
    { name: 'State and consumer services',                      total:    657_983_000 },
    { name: 'Business and transportation',                      total:      5_978_000 },
    { name: 'Correctional programs',                            total:  8_301_061_000 },
    { name: 'Capital outlay',                                   total:    710_440_000 },
    { name: 'Bond and commercial paper retirement',             total:  1_297_473_000 },
    { name: 'Interest and fiscal charges',                      total:  3_096_851_000 },
  ]},
  2014: { total: 95_337_085_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  4_209_653_000 },
    { name: 'Education',                                        total: 45_443_261_000 },
    { name: 'Health and human services',                        total: 29_126_074_000 },
    { name: 'Resources',                                        total:  1_144_226_000 },
    { name: 'State and consumer services',                      total:     13_494_000 },
    { name: 'Business and transportation',                      total:      6_735_000 },
    { name: 'Correctional programs',                            total:  8_958_251_000 },
    { name: 'Capital outlay',                                   total:  1_486_204_000 },
    { name: 'Bond and commercial paper retirement',             total:  1_995_536_000 },
    { name: 'Interest and fiscal charges',                      total:  2_953_651_000 },
  ]},
  2015: { total: 107_163_567_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  5_225_800_000 },
    { name: 'Education',                                        total: 55_130_065_000 },
    { name: 'Health and human services',                        total: 29_547_182_000 },
    { name: 'Resources',                                        total:  1_322_656_000 },
    { name: 'State and consumer services',                      total:     15_781_000 },
    { name: 'Business and transportation',                      total:     10_728_000 },
    { name: 'Correctional programs',                            total:  9_748_977_000 },
    { name: 'Capital outlay',                                   total:    625_282_000 },
    { name: 'Bond and commercial paper retirement',             total:  2_390_345_000 },
    { name: 'Interest and fiscal charges',                      total:  3_146_751_000 },
  ]},
  2016: { total: 111_804_448_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  4_577_584_000 },
    { name: 'Education',                                        total: 57_456_958_000 },
    { name: 'Health and human services',                        total: 31_685_307_000 },
    { name: 'Natural resources and environmental protection',   total:  1_696_631_000 },
    { name: 'Business, consumer services, and housing',         total:     27_544_000 },
    { name: 'Transportation',                                   total:              0 },
    { name: 'Corrections and rehabilitation',                   total:  9_935_849_000 },
    { name: 'Capital outlay',                                   total:  1_148_774_000 },
    { name: 'Bond and commercial paper retirement',             total:  2_434_028_000 },
    { name: 'Interest and fiscal charges',                      total:  2_841_773_000 },
  ]},
  2017: { total: 116_260_039_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  5_177_883_000 },
    { name: 'Education',                                        total: 59_445_776_000 },
    { name: 'Health and human services',                        total: 32_975_439_000 },
    { name: 'Natural resources and environmental protection',   total:  1_652_353_000 },
    { name: 'Business, consumer services, and housing',         total:     29_732_000 },
    { name: 'Transportation',                                   total:      3_888_000 },
    { name: 'Corrections and rehabilitation',                   total: 10_574_249_000 },
    { name: 'Capital outlay',                                   total:    988_680_000 },
    { name: 'Bond and commercial paper retirement',             total:  2_583_630_000 },
    { name: 'Interest and fiscal charges',                      total:  2_828_409_000 },
  ]},
  2018: { total: 124_239_316_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  5_669_626_000 },
    { name: 'Education',                                        total: 61_331_083_000 },
    { name: 'Health and human services',                        total: 36_130_003_000 },
    { name: 'Natural resources and environmental protection',   total:  2_338_402_000 },
    { name: 'Business, consumer services, and housing',         total:     68_550_000 },
    { name: 'Transportation',                                   total:    144_046_000 },
    { name: 'Corrections and rehabilitation',                   total: 12_960_903_000 },
    { name: 'Capital outlay',                                   total:    405_930_000 },
    { name: 'Bond and commercial paper retirement',             total:  2_467_541_000 },
    { name: 'Interest and fiscal charges',                      total:  2_723_232_000 },
  ]},
  2019: { total: 129_113_153_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  5_895_961_000 },
    { name: 'Education',                                        total: 66_686_716_000 },
    { name: 'Health and human services',                        total: 35_158_002_000 },
    { name: 'Natural resources and environmental protection',   total:  3_155_461_000 },
    { name: 'Business, consumer services, and housing',         total:    535_863_000 },
    { name: 'Transportation',                                   total:     13_878_000 },
    { name: 'Corrections and rehabilitation',                   total: 12_293_950_000 },
    { name: 'Capital outlay',                                   total:     50_506_000 },
    { name: 'Bond and commercial paper retirement',             total:  2_579_311_000 },
    { name: 'Interest and fiscal charges',                      total:  2_743_505_000 },
  ]},
  2020: { total: 138_516_673_000, confidence: 'actual', categories: [
    { name: 'General government',                               total: 10_607_916_000 },
    { name: 'Education',                                        total: 67_094_461_000 },
    { name: 'Health and human services',                       total: 39_469_965_000 },
    { name: 'Natural resources and environmental protection',  total:  2_536_666_000 },
    { name: 'Business, consumer services, and housing',        total:    741_404_000 },
    { name: 'Transportation',                                  total:     30_874_000 },
    { name: 'Corrections and rehabilitation',                  total: 12_776_235_000 },
    { name: 'Capital outlay',                                  total:     24_082_000 },
    { name: 'Bond and commercial paper retirement',            total:  2_548_681_000 },
    { name: 'Interest and fiscal charges',                     total:  2_686_389_000 },
  ]},
  2021: { total: 146_375_674_000, confidence: 'actual', categories: [
    { name: 'General government',                               total: 11_811_215_000 },
    { name: 'Education',                                        total: 70_813_388_000 },
    { name: 'Health and human services',                       total: 43_208_392_000 },
    { name: 'Natural resources and environmental protection',  total:  2_600_638_000 },
    { name: 'Business, consumer services, and housing',        total:    387_139_000 },
    { name: 'Transportation',                                  total:    287_388_000 },
    { name: 'Corrections and rehabilitation',                  total: 11_789_080_000 },
    { name: 'Capital outlay',                                  total:    439_180_000 },
    { name: 'Bond and commercial paper retirement',            total:  2_557_902_000 },
    { name: 'Interest and fiscal charges',                     total:  2_481_352_000 },
  ]},
  2022: { total: 191_119_860_000, confidence: 'actual', categories: [
    { name: 'General government',                               total: 25_791_674_000 },
    { name: 'Education',                                        total: 91_985_006_000 },
    { name: 'Health and human services',                       total: 48_077_423_000 },
    { name: 'Natural resources and environmental protection',  total:  4_491_067_000 },
    { name: 'Business, consumer services, and housing',        total:  2_422_394_000 },
    { name: 'Transportation',                                  total:    292_816_000 },
    { name: 'Corrections and rehabilitation',                  total: 12_671_069_000 },
    { name: 'Capital outlay',                                  total:     67_975_000 },
    { name: 'Bond, commercial paper, and lease principal retirement', total: 2_841_818_000 },
    { name: 'Interest and fiscal charges',                     total:  2_478_618_000 },
  ]},
  2023: { total: 191_010_618_000, confidence: 'actual', categories: [
    { name: 'General government',                               total: 13_557_086_000 },
    { name: 'Education',                                        total: 86_822_520_000 },
    { name: 'Health and human services',                       total: 61_477_274_000 },
    { name: 'Natural resources and environmental protection',  total:  5_906_134_000 },
    { name: 'Business, consumer services, and housing',        total:  1_722_649_000 },
    { name: 'Transportation',                                  total:    656_436_000 },
    { name: 'Corrections and rehabilitation',                  total: 14_903_847_000 },
    { name: 'Capital outlay',                                  total:    165_706_000 },
    { name: 'Bond, commercial paper, and lease principal retirement', total: 2_922_769_000 },
    { name: 'Interest and fiscal charges',                     total:  2_876_197_000 },
  ]},
  2024: { total: 190_318_638_000, confidence: 'actual', categories: [
    { name: 'General government',                               total: 10_385_441_000 },
    { name: 'Education',                                        total: 86_391_760_000 },
    { name: 'Health and human services',                       total: 64_139_315_000 },
    { name: 'Natural resources and environmental protection',  total:  6_443_790_000 },
    { name: 'Business, consumer services, and housing',        total:  1_088_342_000 },
    { name: 'Transportation',                                  total:  1_036_187_000 },
    { name: 'Corrections and rehabilitation',                  total: 14_527_777_000 },
    { name: 'Capital outlay',                                  total:    254_506_000 },
    { name: 'Bond, commercial paper, and lease principal retirement', total: 3_016_679_000 },
    { name: 'Interest and fiscal charges',                     total:  3_034_841_000 },
  ]},
  2025: { total: 221_826_907_000, confidence: 'actual', categories: [
    { name: 'General government',                               total:  8_926_889_000 },
    { name: 'Education',                                        total: 101_426_636_000 },
    { name: 'Health and human services',                       total: 78_939_314_000 },
    { name: 'Natural resources and environmental protection',  total:  7_896_845_000 },
    { name: 'Businesses, consumer services, and housing',      total:  2_086_799_000 },
    { name: 'Transportation',                                  total:  2_754_638_000 },
    { name: 'Corrections and rehabilitation',                  total: 13_650_161_000 },
    { name: 'Capital outlay',                                  total:    185_760_000 },
    { name: 'Bond, commercial paper, and lease principal retirement', total: 3_062_982_000 },
    { name: 'Interest and fiscal charges',                     total:  2_896_883_000 },
  ]},
};

function validate(fy) {
  const { total, categories } = EXPENDITURES[fy]; let ok = true; let catSum = 0;
  for (const cat of categories) catSum += cat.total;
  if (Math.abs(catSum - total) > 10_000_000) { console.error(`FY${fy} sum ${catSum} ≠ total ${total} (diff ${catSum - total})`); ok = false; }
  return ok;
}
function buildTree(fy) {
  const { total, categories } = EXPENDITURES[fy];
  const children = categories.filter(c => c.total > 0).map(cat => ({ n: cat.name, a: cat.total, i: [] }));
  children.sort((a, b) => b.a - a.a);
  return { jsonTree: [{ n: 'California General Fund Budget', a: total, c: children }], total, rowCount: children.length };
}

async function main() {
  const { values: opts } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false }, fy: { type: 'string' } }, strict: false });
  const dryRun = opts['dry-run']; const targetFY = opts.fy ? parseInt(opts.fy, 10) : null;
  const years = targetFY ? [targetFY] : [2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
  console.log(`${STATE_NAME} GF Operating Loader (ACTUAL — ACFR GAAP basis)${dryRun ? ' (dry-run)' : ''}\nFiscal years: ${years.join(', ')}\n`);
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
    const srcPayload = { name: 'California General Fund Operating Budget', api_type: 'pdf_download', dataset_type: 'operating', dataset_id: 'ca-acfr-gf-operating', base_url: 'https://www.sco.ca.gov/ard_state_acfr.html', fiscal_years: [2002,2003,2004,2005,2006,2007,2008,2009,2010,2011,2012,2013,2014,2015,2016,2017,2018,2019,2020,2021,2022,2023,2024,2025], municipality_id: muniId };
    const { data: existing } = await supabase.schema('treasury').from('data_sources').select('id').eq('dataset_id', srcPayload.dataset_id).maybeSingle();
    if (existing?.id) { const { data } = await supabase.schema('treasury').from('data_sources').update(srcPayload).eq('id', existing.id).select().single(); ds = data; console.log(`data_source updated: ${ds.id}`); }
    else { const { data, error } = await supabase.schema('treasury').from('data_sources').insert(srcPayload).select().single(); if (error) { console.error('insert failed:', error.message); process.exit(2); } ds = data; console.log(`data_source created: ${ds.id}`); }
    console.log('');
  }
  for (const fy of years) {
    if (!EXPENDITURES[fy] || !SOURCES[fy]) { console.warn(`No data/source for FY${fy}`); continue; }
    console.log(`── FY${fy} ─────────────────────────────────────────────`);
    if (!validate(fy)) { process.exit(2); }
    console.log(`FY${fy} validation: PASS  (${EXPENDITURES[fy].confidence})`);
    const { jsonTree, total, rowCount } = buildTree(fy);
    const cats = jsonTree[0].c;
    console.log(`\n${'Category'.padEnd(52)} ${'Amount ($)'.padStart(18)}`); console.log('─'.repeat(72));
    for (const cat of cats) console.log(`  ${cat.n.slice(0,50).padEnd(50)}${Math.round(cat.a).toLocaleString().padStart(18)}`);
    console.log('─'.repeat(72)); console.log(`${'TOTAL EXPENDITURES'.padEnd(52)}${Math.round(total).toLocaleString().padStart(18)}`);
    console.log(`Per-capita: $${Math.round(total/POPULATION).toLocaleString()}/person\n`);
    if (dryRun) { console.log(`(dry-run)\n`); continue; }
    const { data: r, error: rpcErr } = await supabase.rpc('treasury_sync_budget_tree', { p_data_source_id: ds.id, p_fiscal_year: fy, p_dataset_type: 'operating', p_total: total, p_tree: jsonTree, p_row_count: rowCount, p_triggered_by: 'bulk_load' });
    if (rpcErr) { console.error(`RPC error: ${rpcErr.message}`); process.exit(2); }
    if (r?.error) { console.error(`RPC error: ${r.error}`); process.exit(2); }
    console.log(`Loaded ${r?.rows_inserted ?? rowCount} rows for FY${fy}`);
    const { data: bud } = await supabase.schema('treasury').from('budgets').select('id').eq('municipality_id', muniId).eq('fiscal_year', fy).eq('dataset_type', 'operating').maybeSingle();
    if (bud?.id) {
      const { error: upErr } = await supabase.schema('treasury').from('budgets').update({ source_url: SOURCES[fy].url, source_date: SOURCES[fy].date, data_source: dataSource(fy) }).eq('id', bud.id);
      if (upErr) { console.error(`source stamp failed: ${upErr.message}`); process.exit(2); }
      console.log(`Stamped source on FY${fy} operating row (GAAP basis)\n`);
    } else { console.error(`Could not find FY${fy} operating budget row to stamp source`); process.exit(2); }
    await supabase.schema('treasury').from('data_sources').update({ last_synced_at: new Date().toISOString() }).eq('id', ds.id);
  }
  console.log('Done.');
}
// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch(e => { console.error('Fatal:', e.message); process.exit(2); });
