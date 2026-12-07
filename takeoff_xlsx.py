"""Write the setting-out schedules and material take-off as an Excel workbook.

    python takeoff_xlsx.py <takeoff.json> <out.xlsx>

Formulas carry their computed values, so totals show in viewers that do not recalculate.
"""
import json
import sys

import xlsxwriter

# Reference prices, NZD incl GST, from public retail listings. Everything else is left for
# the tradesperson to fill in.
REFERENCE_PRICES = [
    ("GIB Standard 10 mm 2400x1200", 36.72, "Bunnings NZ, Dec 2026"),
    ("Framing 90x45 SG8 H1.2", 7.78, "Bunnings NZ, Dec 2026"),
    ("Double power point", 29.99, "Bunnings NZ, Dec 2026 (PDL Iconic)"),
]


def reference_price(item):
    for prefix, price, source in REFERENCE_PRICES:
        if item == prefix or item.startswith(prefix + " -"):
            return price, source
    return None, ""


def main(src, out):
    data = json.load(open(src, encoding="utf-8"))
    wb = xlsxwriter.Workbook(out)
    wb.set_properties({"title": data["project"] + " - setting-out and materials", "comments": "Preliminary, generated from the drawing"})

    base = {"font_name": "Arial", "font_size": 10, "valign": "vcenter"}
    F = lambda **k: wb.add_format({**base, **k})
    title = F(bold=True, font_size=14)
    subtitle = F(font_color="#555555")
    h2 = F(bold=True, font_size=11)
    head = F(bold=True, bg_color="#E8ECEF", bottom=1, text_wrap=True)
    head_r = F(bold=True, bg_color="#E8ECEF", bottom=1, text_wrap=True, align="right")
    cell = F()
    wrap = F(text_wrap=True)
    muted = F(font_color="#6B7280", text_wrap=True)
    num = F(num_format="#,##0")
    num_txt = F(align="right", font_color="#374151")
    ident = F(bold=True)
    # Zero shows blank, so an unpriced line reads empty even where the file is not recalculated.
    money = F(num_format='$#,##0.00;-$#,##0.00;""')
    money_in = F(num_format="$#,##0.00", bg_color="#FFF4CC", border=1, border_color="#E2C766")
    by_others = F(font_color="#6B7280", italic=True, align="right")
    total_lbl = F(bold=True, top=1)
    total_money = F(bold=True, top=1, num_format="$#,##0.00")
    total_blank = F(top=1)
    tick = F(border=1, border_color="#9CA3AF")
    group_row = F(bold=True, bg_color="#F6F7F8")
    warn = F(font_color="#9A3412", text_wrap=True, valign="top")

    def print_setup(ws, cols, header_row=None, landscape=True):
        ws.set_paper(9)  # A4
        if landscape:
            ws.set_landscape()
        ws.fit_to_pages(1, 0)
        if header_row is not None:
            ws.repeat_rows(header_row)
        ws.set_margins(left=0.5, right=0.5, top=0.6, bottom=0.6)
        ws.set_footer("&L&8" + data["project"] + "&C&8&A&R&8Page &P of &N")
        ws.hide_gridlines(0)

    # ------------------------------------------------------------------ setting-out sheets
    def setout_sheet(name, rows, with_circuit, drawing):
        ws = wb.add_worksheet(name)
        ws.write(0, 0, name, title)
        cols = ["No.", "Room", "Item"] + (["Circuit"] if with_circuit else []) + ["Surface", "Measure from", "Along (mm)", "Out (mm)", "Height (mm)", "Done"]
        widths = [6, 16, 40] + ([8] if with_circuit else []) + [18, 30, 11, 10, 12, 7]
        hr = 3
        for c, (label, w) in enumerate(zip(cols, widths)):
            ws.set_column(c, c, w)
            ws.write(hr, c, label, head_r if "(mm)" in label else head)
        r = hr
        for row in rows:
            r += 1
            vals = [(row["id"], ident), (row["room"], cell), (row["item"], wrap)]
            if with_circuit:
                vals.append((row.get("circuit") or "-", cell))
            vals += [(row["surface"], cell), (row["from"], wrap)]
            for key in ("along", "across"):
                v = row.get(key)
                vals.append((v, num) if isinstance(v, (int, float)) else ("", cell))
            h = row.get("height")
            vals.append((h, num) if isinstance(h, (int, float)) else ((str(h).capitalize() if h else "-"), num_txt))
            vals.append(("", tick))
            for c, (v, f) in enumerate(vals):
                ws.write(r, c, v, f)
        ws.merge_range(1, 0, 1, len(cols) - 1, "Numbers match drawing " + drawing + ". Along: from the corner in 'Measure from'. Out: second distance for ceiling, floor and site points. Height: to the centre of the fitting above finished floor.", muted)
        ws.set_row(1, 28)
        ws.freeze_panes(hr + 1, 1)
        ws.autofilter(hr, 0, r, len(cols) - 1)
        # A light rule under each room's last row.
        ws.conditional_format(hr + 1, 0, r, len(cols) - 1, {"type": "formula", "criteria": "=$B%d<>$B%d" % (hr + 2, hr + 3), "format": wb.add_format({"bottom": 1, "bottom_color": "#C7CDD3"})})
        print_setup(ws, cols, hr)
        return ws

    # ------------------------------------------------------------------ material sheets
    totals = {}

    def materials_sheet(name, lines, trade):
        ws = wb.add_worksheet(name)
        ws.write(0, 0, name, title)
        ws.merge_range(1, 0, 1, 7, "Quantities include the allowance in the note. Fill in or change the yellow unit prices; totals update. Prices are NZD incl GST.", muted)
        cols = ["Item", "Qty", "Unit", "Unit price", "Line total", "Price source", "Note"]
        widths = [52, 8, 7, 12, 13, 32, 60]
        hr = 3
        for c, (label, w) in enumerate(zip(cols, widths)):
            ws.set_column(c, c, w)
            ws.write(hr, c, label, head_r if label in ("Qty", "Unit price", "Line total") else head)
        r = hr
        first = None
        group = None
        line_total = 0.0
        priced = 0
        count = 0
        for ln in lines:
            if ln["group"] != group:
                group = ln["group"]
                r += 1
                ws.merge_range(r, 0, r, 6, group, group_row)
            r += 1
            first = first or r
            count += 1
            ws.write(r, 0, ln["item"], wrap)
            ws.write_number(r, 1, ln["qty"], num)
            ws.write(r, 2, ln["unit"], cell)
            if ln.get("by") == "others":
                ws.write(r, 3, "By others", by_others)
                ws.write(r, 4, "", cell)
                ws.write(r, 5, "", cell)
            else:
                price, source = reference_price(ln["item"])
                if price is None:
                    ws.write_blank(r, 3, None, money_in)
                    # The formula gives "" until a price is entered; a blank text result keeps
                    # viewers that do not recalculate from showing $0.00.
                    val = " "
                else:
                    ws.write_number(r, 3, price, money_in)
                    val = round(price * ln["qty"], 2)
                    line_total += val
                    priced += 1
                ws.write_formula(r, 4, '=IF(ISNUMBER(D{0}),B{0}*D{0},"")'.format(r + 1), money, val)
                ws.write(r, 5, source, F(font_color="#6B7280"))
            ws.write(r, 6, ln.get("note") or "", muted)
        r += 1
        ws.write(r, 0, "Total of priced lines", total_lbl)
        for c in (1, 2, 3, 5, 6):
            ws.write_blank(r, c, None, total_blank)
        ws.write_formula(r, 4, "=SUM(E{0}:E{1})".format(first + 1, r), total_money, round(line_total, 2))
        totals[trade] = {"sheet": name, "cell": "E%d" % (r + 1), "lines": count, "priced": priced, "value": round(line_total, 2), "price_range": "D%d:D%d" % (first + 1, r)}
        ws.freeze_panes(hr + 1, 1)
        print_setup(ws, cols, hr)
        return ws, r

    # ------------------------------------------------------------------ summary first
    summary = wb.add_worksheet("Summary")

    setout_sheet("Electrical setting-out", data["setout"]["electrical"], True, "E-02")
    setout_sheet("Plumbing setting-out", data["setout"]["plumbing"], False, "P-02")
    ws, last = materials_sheet("Electrical materials", data["materials"]["electrical"], "Electrical")
    # How the cable lengths were reached, circuit by circuit.
    r = last + 3
    ws.write(r, 0, "Cable by circuit", h2)
    r += 1
    for c, label in enumerate(["Circuit", "Points", "mm²", "Length (m)"]):
        ws.write(r, c, label, head if c == 0 else head_r)
    for circ in data["circuits"]:
        r += 1
        ws.write(r, 0, circ["circuit"] + "  " + circ["name"], cell)
        ws.write_number(r, 1, circ["points"], num)
        ws.write_number(r, 2, circ["size"], F(num_format="0.0"))
        ws.write_number(r, 3, circ["metres"], num)
    materials_sheet("Plumbing materials", data["materials"]["plumbing"], "Plumbing")
    materials_sheet("Carpentry materials", data["materials"]["carpentry"], "Carpentry")

    s = summary
    s.set_column(0, 0, 34)
    s.set_column(1, 1, 16)
    s.set_column(2, 2, 16)
    s.set_column(3, 3, 20)
    s.set_column(4, 4, 40)
    s.write(0, 0, data["project"], title)
    s.write(1, 0, "Setting-out schedules and material take-off (preliminary)", subtitle)
    info = [
        ("Rule set", data["pack"]["name"] + ": " + data["pack"]["sources"]),
        ("Generated", data["generated"]),
        ("Floor area inside walls", "%.1f m²" % data["floorArea"]),
        ("Drawings", "E-02 Electrical setting-out, P-02 Plumbing setting-out (A3, 1:50)"),
    ]
    r = 3
    for k, v in info:
        s.write(r, 0, k, F(font_color="#555555"))
        s.merge_range(r, 1, r, 4, v, wrap)
        r += 1

    r += 1
    s.write(r, 0, "Materials", h2)
    r += 1
    for c, label in enumerate(["Trade", "Lines", "Lines priced", "Total NZD incl GST"]):
        s.write(r, c, label, head if c == 0 else head_r)
    top = r + 1
    grand = 0.0
    for trade in ("Electrical", "Plumbing", "Carpentry"):
        t = totals[trade]
        r += 1
        s.write_url(r, 0, "internal:'%s'!A1" % t["sheet"], F(font_color="#1D4ED8", underline=1), trade)
        s.write_number(r, 1, t["lines"], num)
        s.write_formula(r, 2, "=COUNT('%s'!%s)" % (t["sheet"], t["price_range"]), num, t["priced"])
        s.write_formula(r, 3, "='%s'!%s" % (t["sheet"], t["cell"]), money, t["value"])
        grand += t["value"]
    r += 1
    s.write(r, 0, "Total of priced lines", total_lbl)
    s.write_blank(r, 1, None, total_blank)
    s.write_blank(r, 2, None, total_blank)
    s.write_formula(r, 3, "=SUM(D%d:D%d)" % (top + 1, r), total_money, round(grand, 2))
    r += 1
    s.merge_range(r, 0, r, 4, "Only lines with a unit price are counted. Labour is not included.", muted)

    r += 2
    s.write(r, 0, "Check before ordering", h2)
    for chk in data["checks"]:
        r += 1
        s.write(r, 0, chk["trade"], F(bold=True, valign="top"))
        s.merge_range(r, 1, r, 4, chk["text"], warn)
        s.set_row(r, 30)

    r += 2
    s.write(r, 0, "Settings used", h2)
    st = data["settings"]
    rows = [
        ("Ceiling height", "%d mm" % st["ceiling"]),
        ("Studs / dwangs", "%d mm / %d mm centres" % (st["studSpacing"], st["dwangSpacing"])),
        ("Allowances", ", ".join("%s %d%%" % (k, round(v * 100)) for k, v in st["allowance"].items())),
    ]
    nice = {"switch": "Light switch", "outlet": "Power point", "bench": "Bench power point", "bathOutlet": "Bathroom power point", "outdoorOutlet": "Outdoor power point", "data": "TV / data", "oven": "Oven isolator", "fridge": "Fridge point", "dishwasher": "Dishwasher point", "towelRail": "Towel rail isolator", "washer": "Washing machine point", "heatPump": "Heat pump isolator", "rangehood": "Rangehood point", "waterHeater": "Water heater isolator", "board": "Switchboard (centre)", "meter": "Meter box (centre)", "heatpumpIndoor": "Heat pump indoor unit", "extlight": "Exterior wall light"}
    for k, v in st["heights"].items():
        if k in nice:
            rows.append((nice[k], "%d mm" % v))
    for k, v in rows:
        r += 1
        s.write(r, 0, k, F(font_color="#555555"))
        s.merge_range(r, 1, r, 4, v, cell)

    r += 2
    s.merge_range(r, 0, r + 1, 4, "Preliminary. Positions and quantities are measured from the drawing for pricing and ordering. Confirm on site before cutting or drilling. Electrical and plumbing work must be done and certified by licensed tradespeople.", warn)
    s.set_row(r, 18)
    s.set_row(r + 1, 18)
    print_setup(s, 5, landscape=False)
    s.activate()
    wb.close()


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
