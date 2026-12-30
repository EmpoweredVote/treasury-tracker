"""Selftests for scripts/extractMcKinneyRevenue.py.

⚠ Every geometry case here is reconstructed from the REAL word boxes of
`City of McKinney Annual Budget FY 2021`, page index 48 — the
"STATEMENT OF GENERAL FUND REVENUES" page — measured with pdfplumber. The
x mid-points are the measured ones; x0/x1 are chosen to reproduce them.

⚠⚠ THE CASE THAT MATTERS IS `test_detail_row_keeps_its_own_money`.
`pdftotext -layout` binds each money cell to the PRECEDING printed row, so on
that page it reports 1,405,445 against "Licenses & Permits" (a category
header that prints NO money) and 6,700,000 against "Business Licenses and
Permits" (whose real figure is 1,405,445). Five published McKinney totals were
wrong for years because of it. Read by coordinate the association is plain,
and that is what these tests pin.

⚠ The other half of the defect is INVISIBLE in a total: the shifted labels
mean a surviving line item carries a NEIGHBOUR's money under its own name.
`test_category_block_binds_labels_to_their_own_money` pins the whole block, not
just its sum, because a sum can be right while every label is wrong.

Run:  py -3 scripts/extractMcKinneyRevenue.selftest.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import extractMcKinneyRevenue as M  # noqa: E402

FAILS = []
RAN = 0


def check(name, got, want):
    global RAN
    RAN += 1
    if got != want:
        FAILS.append(f'{name}\n     got  {got!r}\n     want {want!r}')


def word(text, midx, top, width=None):
    """A pdfplumber-shaped word box centred on `midx` at vertical `top`."""
    w = width if width is not None else max(6.0, 4.6 * len(text))
    return {'text': text, 'x0': midx - w / 2.0, 'x1': midx + w / 2.0, 'top': top}


# The five money columns on that page, from the measured mid-points.
COLS = [245.0, 307.0, 368.0, 430.0, 491.0]


# ── parse_money ──────────────────────────────────────────────────────────────
def test_parse_money():
    check('plain', M.parse_money('1,405,445'), 1405445)
    check('with dollar', M.parse_money('$ 62,352,012'), 62352012)
    # FY2025 Interest Income prints an actual in parentheses.
    check('parenthesised is negative', M.parse_money('(5,756,968)'), -5756968)
    check('leading minus', M.parse_money('-1,234,567'), -1234567)


# ── the row the text layer gets wrong ────────────────────────────────────────
def test_detail_row_keeps_its_own_money():
    # Real row, top=207: "Business Licenses and Permits" with its five figures.
    row = [
        word('Business', 89, 207), word('Licenses', 121, 207),
        word('and', 144, 207), word('Permits', 166, 207),
        word('1,002,418', 245, 207), word('1,223,530', 308, 207),
        word('1,127,900', 369, 207), word('1,349,695', 431, 207),
        word('1,405,445', 492, 207), word('4.1%', 540, 207),
    ]
    label, vals = M.row_label_and_values(row, COLS)
    check('label', label, 'Business Licenses and Permits')
    # ⛔ pdftotext reports 6,700,000 here. The adopted figure is 1,405,445.
    check('adopted', vals[4], 1405445)
    check('end-of-year', vals[3], 1349695)
    check('percent is not money', len(vals), 5)


def test_percent_and_dollar_never_enter_the_label():
    row = [
        word('BEGINNING', 77, 120), word('FUND', 111, 120),
        word('BALANCE', 140, 120),
        word('$', 212, 120), word('62,352,012', 245, 120),
        word('$', 459, 120), word('60,710,858', 491, 120),
        word('0.0%', 540, 120),
    ]
    label, vals = M.row_label_and_values(row, COLS)
    check('label has no $', label, 'BEGINNING FUND BALANCE')
    check('skipped as structure', bool(M.SKIP_LABEL_RE.match(label)), True)
    check('adopted still read', vals[4], 60710858)


def test_category_header_carries_no_money():
    row = [word('Licenses', 71, 195), word('&', 91, 195), word('Permits', 110, 195)]
    label, vals = M.row_label_and_values(row, COLS)
    check('header label', label, 'Licenses & Permits')
    check('header has no adopted figure', vals[4], None)


def test_category_block_binds_labels_to_their_own_money():
    """The whole Licenses & Permits block, label by label.

    ⚠ A total can be right while every label is wrong. This pins the pairing.
    """
    rows = [
        [word('Licenses', 71, 195), word('&', 91, 195), word('Permits', 110, 195)],
        [word('Business', 89, 207), word('Licenses', 121, 207), word('and', 144, 207),
         word('Permits', 166, 207), word('1,405,445', 492, 207)],
        [word('Building', 88, 216), word('Permits', 118, 216),
         word('6,700,000', 492, 216)],
        [word('Engineering', 95, 228), word('Inspections', 138, 228),
         word('1,569,400', 492, 228)],
        [word('Police/Fire', 92, 237), word('Permits', 127, 237),
         word('1,352,000', 492, 237)],
    ]
    got = []
    for r in rows:
        label, vals = M.row_label_and_values(r, COLS)
        got.append((label, vals[4]))
    check('block pairing', got, [
        ('Licenses & Permits', None),
        ('Business Licenses and Permits', 1405445),
        ('Building Permits', 6700000),
        ('Engineering Inspections', 1569400),
        ('Police/Fire Permits', 1352000),
    ])
    # And the publisher's own subtotal for that block.
    check('details foot to the printed subtotal',
          sum(a for _, a in got if a is not None), 11026845)


# ── row clustering ───────────────────────────────────────────────────────────
def test_cluster_rows_separates_adjacent_printed_lines():
    # Real tops: Recreation 294, Fines 303 — 9pt apart, two distinct rows.
    words = [
        word('Recreation', 93, 294), word('596,700', 495, 294),
        word('Fines', 83, 303), word('1,533,000', 492, 303),
    ]
    rows = M.cluster_rows(words)
    check('two rows', len(rows), 2)
    if len(rows) != 2:
        return   # report the count, not an IndexError, when lines merge
    check('first row', [w['text'] for w in rows[0]], ['Recreation', '596,700'])
    check('second row', [w['text'] for w in rows[1]], ['Fines', '1,533,000'])


def test_cluster_rows_joins_a_single_printed_line():
    # Words on one printed line can differ by a fraction of a point.
    words = [
        word('Total', 83, 315.0), word('Charges', 109, 315.4),
        word('and', 132, 315.0), word('Fines', 151, 315.2),
        word('8,599,393', 492, 315.1),
    ]
    rows = M.cluster_rows(words)
    check('one row', len(rows), 1)
    check('left to right', [w['text'] for w in rows[0]],
          ['Total', 'Charges', 'and', 'Fines', '8,599,393'])


# ── column detection ─────────────────────────────────────────────────────────
def test_money_columns_absorb_within_column_drift():
    # Column 0 mid-points on the real page drift 241..251 as digit counts change.
    rows = [
        [word('a', 60, 10), word('62,352,012', 243, 10), word('1,211,587', 308, 10)],
        [word('b', 60, 20), word('637,284', 249, 20), word('99,010', 313, 20)],
        [word('c', 60, 30), word('136,521,087', 241, 30), word('5,118,440', 303, 30)],
    ]
    cols = M.money_columns(rows)
    check('two columns, not six', len(cols), 2)
    check('first column centre', round(cols[0]), 244)


def test_adopted_column_refuses_when_it_is_not_rightmost():
    """⚠ The adopted column is found from the HEADER and then asserted to be
    the rightmost. A book that adds a column to the right must FAIL LOUDLY,
    never silently publish a different year's figure."""
    rows = [[word('Adopted', 430, 87)]]          # header over column 3 of 5
    try:
        M.adopted_column(rows, COLS)
    except SystemExit as e:
        check('refuses', 'rightmost money column' in str(e), True)
        return
    FAILS.append('test_adopted_column_refuses_when_it_is_not_rightmost\n'
                 '     got  no refusal\n     want SystemExit')


def test_adopted_column_accepts_the_real_layout():
    rows = [[word('Adopted', 484, 87), word('Budget', 483, 99)]]
    check('adopted is column 4', M.adopted_column(rows, COLS), 4)


def main():
    for name, fn in sorted(globals().items()):
        if name.startswith('test_') and callable(fn):
            fn()
    print(f'{RAN} checks, {len(FAILS)} failed')
    for f in FAILS:
        print('  FAIL ' + f)
    sys.exit(1 if FAILS else 0)


if __name__ == '__main__':
    main()
