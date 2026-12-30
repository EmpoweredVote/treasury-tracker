#!/usr/bin/env python3
"""
McKinney, TX — General Fund REVENUE extractor (coordinate-based).

⛔⛔ WHY THIS EXISTS, AND WHY IT DOES NOT USE `pdftotext -layout`.

`scripts/processRevenuePDF.js` read these same PDFs through
`pdftotext -layout` from the first load until 2026-12-29, and every one of the
five stored figures was WRONG. The text layer is not merely awkward for this
table — it is structurally corrupt. Poppler binds each money cell to the
PRECEDING printed row, so inside every category the amounts are shifted UP by
one line against their labels, and the shift RESETS at each category header:

    Licenses & Permits                 1,002,418 ...  1,405,445   <- Business Licenses'
          Business Licenses and Permits 8,247,734 ... 6,700,000   <- Building Permits'
          Building Permits                                        <- nothing at all

Read by WORD COORDINATES the same page is unambiguous: 1,405,445 sits at the
same `top` as "Business Licenses and Permits". The two readings are decided by
the publisher's OWN ARITHMETIC, not by preferring one library:

    coordinates  1,405,445 + 6,700,000 + 1,569,400 + 1,352,000 = 11,026,845  == printed subtotal
    -layout                  6,700,000 + 1,569,400 + 1,352,000 =  9,621,400  != printed subtotal

⚠⚠ A PARSER PATCH CANNOT FIX THIS. The row association is destroyed before any
JS sees it, so there is nothing in the text layer left to repair. That is why
the extraction METHOD changed rather than `parseMcKinneyFormat`.

⚠ DO NOT "simplify" this by trusting the rightmost money column alone. The
adopted column is located from the `Adopted` HEADER word and then ASSERTED to be
the rightmost — two independent facts that must agree, so a future book that
adds a column to the right fails loudly instead of silently publishing the
wrong year.

⭐ THE CROSS-FOOT IS A GATE, NOT A REPORT. This script exits NON-ZERO and emits
nothing when the publisher's own three checks disagree with what was read:
  1. every category's detail rows sum to its printed subtotal
  2. subtotals + uncategorised lines sum to printed "Total Revenues"
  3. "Total Revenues" + "Transfers" == printed "Total Revenues and Transfers"
Loading an unverified tree is what produced the defect this file replaces.

SCOPE: "Total Revenues" — Transfers EXCLUDED. That matches what the stored rows
have always meant (their roots summed to total_budget with no Transfers node),
so the repair corrects figures without silently re-scoping the series.

Usage:
  py -3 scripts/extractMcKinneyRevenue.py <pdf> [--page N] [--verbose]

Emits JSON on stdout:
  {fiscal_year, page_index, total_revenues, transfers,
   total_revenues_and_transfers, categories:[{name, amount, items:[{name,amount}]}],
   checks:{...}}
"""

import sys
import re
import json

import pdfplumber

TITLE_RE = re.compile(r'STATEMENT\s+OF\s+GENERAL\s+FUND\s+REVENUES', re.I)
CLOSER_RE = re.compile(r'Total\s+Revenues\s+and\s+Transfers', re.I)

# A money token. Comma-grouped by construction: every figure in this statement is
# >= $65,900, so requiring a comma group cannot miss a real amount, and it keeps
# page numbers, fiscal-year labels ("20-21") and percentages ("4.5%") out.
MONEY_RE = re.compile(r'^\(?\$?-?\d{1,3}(?:,\d{3})+\)?$')

# Rows that are structure, not revenue.
SKIP_LABEL_RE = re.compile(
    r'^(BEGINNING\s+FUND\s+BALANCE|REVENUES|City of McKinney|Page\s+\d+|Return to Top)',
    re.I)

ROW_TOL = 3.0      # pt: words within this of each other are the same printed row
COL_TOL = 20.0     # pt: money mid-points within this belong to the same column


def parse_money(tok):
    """'$ 1,405,445' / '(4,330)' -> int. Parentheses are negative."""
    s = tok.strip()
    neg = s.startswith('(') or s.startswith('-')
    s = re.sub(r'[()$,\s-]', '', s)
    if not s:
        return None
    return -int(s) if neg else int(s)


def cluster_rows(words):
    """Group words into printed rows by vertical proximity (not a fixed grid)."""
    rows = []
    for w in sorted(words, key=lambda w: (w['top'], w['x0'])):
        if rows and abs(w['top'] - rows[-1][0]['top']) <= ROW_TOL:
            rows[-1].append(w)
        else:
            rows.append([w])
    return [sorted(r, key=lambda w: w['x0']) for r in rows]


def mid(w):
    return (w['x0'] + w['x1']) / 2.0


def find_page(pdf, hint=None):
    """Locate the statement page. The TOC also matches the title, so the page
    must ALSO carry the closing 'Total Revenues and Transfers' line."""
    if hint is not None:
        return hint
    order = list(range(40, 61)) + [i for i in range(len(pdf.pages))
                                   if not 40 <= i < 61]
    for i in order:
        if i >= len(pdf.pages):
            continue
        text = (pdf.pages[i].extract_text() or '').replace('\n', ' ')
        if TITLE_RE.search(text) and CLOSER_RE.search(text):
            return i
    return None


def money_columns(rows):
    """Cluster the x mid-points of every money token into columns."""
    mids = sorted(mid(w) for row in rows for w in row if MONEY_RE.match(w['text']))
    cols = []
    for m in mids:
        if cols and m - cols[-1][-1] <= COL_TOL:
            cols[-1].append(m)
        else:
            cols.append([m])
    return [sum(c) / len(c) for c in cols]


def adopted_column(rows, cols):
    """Find the adopted-budget column from the 'Adopted' HEADER word, then assert
    it is also the rightmost money column. Two facts that must agree."""
    header = None
    for row in rows:
        for w in row:
            if w['text'].strip().lower() == 'adopted':
                header = mid(w)
                break
        if header is not None:
            break
    if header is None:
        raise SystemExit('FAIL: no "Adopted" column header found')
    if not cols:
        raise SystemExit('FAIL: no money columns found')

    by_header = min(range(len(cols)), key=lambda i: abs(cols[i] - header))
    rightmost = len(cols) - 1
    if by_header != rightmost:
        raise SystemExit(
            f'FAIL: "Adopted" header sits over column {by_header} '
            f'(x={cols[by_header]:.0f}) but the rightmost money column is '
            f'{rightmost} (x={cols[rightmost]:.0f}). The layout changed — '
            'resolve by hand before trusting any figure from this book.')
    return by_header


def row_label_and_values(row, cols):
    """Split a printed row into its label and its per-column money values."""
    label_parts, values = [], [None] * len(cols)
    first_money_x = min((w['x0'] for w in row if MONEY_RE.match(w['text'])),
                        default=None)
    for w in row:
        t = w['text'].strip()
        if MONEY_RE.match(t):
            m = mid(w)
            i = min(range(len(cols)), key=lambda k: abs(cols[k] - m))
            if abs(cols[i] - m) <= COL_TOL and values[i] is None:
                values[i] = parse_money(t)
        elif first_money_x is None or w['x0'] < first_money_x:
            if t not in ('$',) and not t.endswith('%'):
                label_parts.append(t)
    return ' '.join(label_parts).strip(), values


def extract(path, hint=None, verbose=False):
    with pdfplumber.open(path) as pdf:
        page_index = find_page(pdf, hint)
        if page_index is None:
            raise SystemExit('FAIL: no General Fund revenue statement page found')
        page = pdf.pages[page_index]
        rows = cluster_rows(page.extract_words(use_text_flow=False,
                                               keep_blank_chars=False))

    cols = money_columns(rows)
    adopted_idx = adopted_column(rows, cols)

    # Fiscal year: the "FY NN-NN" label sitting over the adopted column.
    # Its row is also where the TABLE starts — everything above is the page
    # title and the stacked column headings, which must not be read as revenue.
    fiscal_year = None
    best = None
    header_row = None
    for idx, row in enumerate(rows):
        for w in row:
            m = re.match(r'^(\d{2})-(\d{2})$', w['text'].strip())
            if not m:
                continue
            d = abs(mid(w) - cols[adopted_idx])
            if best is None or d < best:
                best, fiscal_year, header_row = d, 2000 + int(m.group(2)), idx
    if header_row is None:
        raise SystemExit('FAIL: no "FY NN-NN" column heading found')
    rows = rows[header_row + 1:]

    # The End-of-Year Estimate column sits immediately left of Adopted. The
    # loader has always carried it as `actual_amount`, so it is extracted — and
    # VALIDATED — rather than left to be filled in with something unchecked.
    eoy_idx = adopted_idx - 1
    if eoy_idx < 0:
        raise SystemExit('FAIL: no column left of Adopted to read as End-of-Year')

    # ⚠ ONE list, in PRINTED ORDER. Franchise Fees is a revenue block with no
    # sub-items, and it is printed SECOND, between Taxes and Licenses &
    # Permits. Collecting standalone lines separately and appending them would
    # silently reorder the tree the reader sees.
    blocks = []
    totals = {'revenues': {}, 'transfers': {}, 'rev_and_transfers': {}}
    current = None

    for row in rows:
        label, vals = row_label_and_values(row, cols)
        if not label or SKIP_LABEL_RE.match(label):
            continue
        if re.match(r'^(Original|Actual|Adopted|End-of-Year|FY\b|%)', label):
            continue
        cell = {'amount': vals[adopted_idx], 'eoy': vals[eoy_idx]}

        low = label.lower()
        if CLOSER_RE.match(label):
            totals['rev_and_transfers'] = cell
            break
        if low == 'total revenues':
            totals['revenues'] = cell
            current = None
            continue
        if low.startswith('total '):
            if current is not None and current['name'].lower() == low[6:]:
                current.update(cell)
                current = None
            continue
        if low == 'transfers':
            totals['transfers'] = cell
            continue

        if cell['amount'] is None:
            # No money on the line: a category header opening a block.
            current = {'name': label, 'amount': None, 'eoy': None,
                       'items': [], 'standalone': False}
            blocks.append(current)
        elif current is not None:
            current['items'].append({'name': label, **cell})
        else:
            # A revenue line printed with no category of its own (Franchise
            # Fees). It is its own block, in place, with itself as sole child.
            blocks.append({'name': label, **cell,
                           'items': [{'name': label, **cell}],
                           'standalone': True})

    # ── The publisher's own arithmetic, as a GATE ────────────────────────────
    # Run over BOTH stored columns. A column that is emitted is a column that
    # was checked; that is the whole lesson of the defect this file replaces.
    #
    # ⚠ THE TWO COLUMNS ARE HELD TO DIFFERENT STANDARDS, DELIBERATELY.
    # `adopted` becomes the PUBLISHED total_budget, so it is exact: a single
    # dollar of disagreement means the read is wrong and nothing is emitted.
    # `end_of_year` is a management estimate carried only as `actual_amount`,
    # and McKinney's OWN FY2025 book does not foot in it — its printed
    # "Total Other Revenues" EOY is 11,211,917 while its own four detail rows
    # sum to 11,211,918. That $1 is the publisher's rounding, confirmed against
    # the word boxes, and it must not block a repair of the adopted figures.
    # It is tolerated up to ROUNDING_SLACK and REPORTED — never swallowed.
    ROUNDING_SLACK = {'amount': 0, 'eoy': 2}
    problems, rounding = [], []

    def judge(key, what, got, printed):
        if got == printed:
            return
        delta = got - printed
        msg = (f'[{key}] {what}: details/parts sum to {got:,} but the book '
               f'prints {printed:,} (delta {delta:+,})')
        if abs(delta) <= ROUNDING_SLACK[key]:
            rounding.append(msg)
        else:
            problems.append(msg)

    for key in ('amount', 'eoy'):
        for c in blocks:
            if c[key] is None:
                problems.append(f'[{key}] category "{c["name"]}" has no printed subtotal')
                continue
            if c['standalone']:
                continue   # its own sole child; nothing independent to check
            judge(key, f'category "{c["name"]}"',
                  sum(i[key] or 0 for i in c['items']), c[key])
        tr = totals['revenues'].get(key)
        if tr is None:
            problems.append(f'[{key}] no printed "Total Revenues" figure')
        else:
            judge(key, '"Total Revenues"',
                  sum(c[key] or 0 for c in blocks), tr)
        tf, rt = totals['transfers'].get(key), totals['rev_and_transfers'].get(key)
        if None not in (tr, tf, rt):
            judge(key, '"Total Revenues and Transfers"', tr + tf, rt)

    for r in rounding:
        print(f'NOTE (publisher rounding, tolerated): {r}', file=sys.stderr)
    if problems:
        for p in problems:
            print(f'FAIL: {p}', file=sys.stderr)
        raise SystemExit(
            'Refusing to emit a tree the publisher\'s own arithmetic rejects.')

    # Franchise Fees and its kind keep the one-child shape the stored rows use,
    # and keep their printed position.
    out_cats = [{'name': c['name'], 'amount': c['amount'], 'eoy': c['eoy'],
                 'standalone': c['standalone'],
                 'items': [{'name': i['name'], 'amount': i['amount'],
                            'eoy': i['eoy']} for i in c['items']]}
                for c in blocks]

    if verbose:
        print(f'page index {page_index}, {len(cols)} money columns, '
              f'adopted = column {adopted_idx} (x={cols[adopted_idx]:.0f}), '
              f'end-of-year = column {eoy_idx} (x={cols[eoy_idx]:.0f})',
              file=sys.stderr)

    return {
        'fiscal_year': fiscal_year,
        'page_index': page_index,
        'columns': {
            'count': len(cols),
            'adopted_index': adopted_idx,
            'end_of_year_index': eoy_idx,
        },
        'total_revenues': totals['revenues']['amount'],
        'total_revenues_eoy': totals['revenues']['eoy'],
        'transfers': totals['transfers'].get('amount'),
        'total_revenues_and_transfers': totals['rev_and_transfers'].get('amount'),
        'categories': out_cats,
        'checks': {
            'detail_sums_match_subtotals': True,
            'subtotals_match_total_revenues': True,
            'revenues_plus_transfers_match': True,
            'columns_checked': ['adopted', 'end_of_year'],
            'adopted_column_exact': True,
            'publisher_rounding_tolerated': rounding,
        },
    }


def main():
    args = [a for a in sys.argv[1:]]
    if not args:
        raise SystemExit('Usage: extractMcKinneyRevenue.py <pdf> [--page N] [--verbose]')
    verbose = '--verbose' in args
    hint = None
    if '--page' in args:
        hint = int(args[args.index('--page') + 1])
    path = args[0]
    print(json.dumps(extract(path, hint, verbose), indent=2))


if __name__ == '__main__':
    main()
