"""Build site/commit-clock.xlsx: the booking board and the plans to check, with live formulas.

Run after pipeline/run_model.py. Needs openpyxl and LibreOffice, which makes the pivot table and works out the formulas.
    python analysis/excel.py
"""
import json
import pathlib
import subprocess
import sys
import tempfile
import time

import numpy as np
import openpyxl
from openpyxl.chart import LineChart, Reference
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter as L
from openpyxl.worksheet.datavalidation import DataValidation

HERE = pathlib.Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "pipeline"))
import ai
import airportsdata
import hybrid
import model as m
import network as net
import run_model

OUT = HERE.parent / "site" / "commit-clock.xlsx"
LEVELS = net.LEVELS
TOP = 170                                                # Rows on the checking list: up to 5% of plans.
INK, SOFT, HEAD, FILL = "1B2440", "5B6785", "22305F", "EEF1FA"
thin = Side(style="thin", color="D5DBEC")


def open_plans():
    """Every plan open for review today, with its range."""
    db = run_model.load()
    Y, wide = net.routes(db)
    n, country = len(Y), wide.columns.get_level_values(0).values
    pipeline = ai.load()
    cubes = net.forecasts(Y, country, range(n - m.TEST - m.LAG - net.FIRST - 1, n), pipeline=pipeline)
    # As on the page, each country's airports are scaled to add up to that country's own forecast.
    codes = [l["code"] for l in json.loads((OUT.parent / "data/model.json").read_text())["lanes"]]
    panel = hybrid.panel(db)
    rows = len(panel["tonnes"])
    ranges = hybrid.quantile_cubes(panel, codes, rows - m.TEST - m.LAG - net.FIRST - 1, pipeline)[0]["hybrid"]
    cubes = net.add_up(cubes, country, {c: {h: q[:, j] for h, q in ranges.items()} for j, c in enumerate(codes)}, rows - n)
    plan = net.replay(Y, cubes, shares=(0.0, 0.01), rules=("value",))[-1]
    known, rows = airportsdata.load("IATA"), []
    for k, i in enumerate(plan["ids"]):
        country, airport = wide.columns[i]
        q = plan["q"][k]
        month = add(wide.index[-1].strftime("%Y-%m"), m.LAG + int(plan["lead"][k]))
        city = net.CITY.get(airport, known[airport]["city"] if airport in known else airport)
        # The tails: the average of the lowest and highest 5% of outcomes, as used by the page.
        tails = net.outcomes(q[None], 100)[0]
        rows.append(dict(airport=airport, city=city, country=NAMES.get(country, country), month=month, lead=int(plan["lead"][k]), held=round(float(plan["held"][k]), 3),
                         q=[round(float(v), 3) for v in (tails[:5].mean(), *q, tails[-5:].mean())], gain=float(plan["gain"][k])))
    return sorted(rows, key=lambda r: (r["country"], r["city"], r["month"]))


# Country names, from the page's own list and the rest of the network.
NAMES = run_model.COUNTRY | dict(
    AG="Antigua and Barbuda", AT="Austria", AW="Aruba", BB="Barbados", BH="Bahrain", BM="Bermuda", BO="Bolivia", BS="Bahamas", BZ="Belize", CU="Cuba", CW="Curaçao",
    CZ="Czechia", DJ="Djibouti", DK="Denmark", EG="Egypt", ET="Ethiopia", FI="Finland", FJ="Fiji", FM="Micronesia", GD="Grenada", GF="French Guiana", GH="Ghana",
    GR="Greece", GT="Guatemala", GY="Guyana", HN="Honduras", HT="Haiti", HU="Hungary", ID="Indonesia", IL="Israel", IS="Iceland", JM="Jamaica", JO="Jordan", KE="Kenya",
    KI="Kiribati", KN="St Kitts and Nevis", KW="Kuwait", KY="Cayman Islands", LC="St Lucia", MA="Morocco", MH="Marshall Islands", MY="Malaysia", NG="Nigeria",
    NI="Nicaragua", NO="Norway", PF="French Polynesia", PH="Philippines", PL="Poland", PT="Portugal", PW="Palau", PY="Paraguay", RS="Serbia", SA="Saudi Arabia",
    SE="Sweden", SN="Senegal", SR="Suriname", SV="El Salvador", SX="Sint Maarten", TC="Turks and Caicos Islands", TG="Togo", TM="Turkmenistan",
    TT="Trinidad and Tobago", UY="Uruguay", UZ="Uzbekistan", VC="St Vincent and the Grenadines", VE="Venezuela", VG="British Virgin Islands", VN="Vietnam", ZA="South Africa")

PIVOT = '''
import subprocess, sys, time, uno
from com.sun.star.beans import PropertyValue
from com.sun.star.table import CellAddress
from com.sun.star.sheet.DataPilotFieldOrientation import ROW, COLUMN, DATA
from com.sun.star.sheet.GeneralFunction import SUM
src, dst, profile = sys.argv[1:]
office = subprocess.Popen(["soffice", "--headless", "--norestore", "-env:UserInstallation=" + profile, "--accept=pipe,name=clock;urp;"])
local = uno.getComponentContext()
find = local.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver", local)
for _ in range(60):
    try:
        ctx = find.resolve("uno:pipe,name=clock;urp;StarOffice.ComponentContext"); break
    except Exception: time.sleep(0.5)
desk = ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
doc = desk.loadComponentFromURL(uno.systemPathToFileUrl(src), "_blank", 0, (PropertyValue("Hidden", 0, True, 0),))
sheets = doc.Sheets; data = sheets.getByName("Plans"); out = sheets.getByName("Pivot")
cursor = data.createCursor(); cursor.gotoEndOfUsedArea(False)
tables = out.getDataPilotTables(); d = tables.createDataPilotDescriptor(); d.ShowFilterButton = False
d.setSourceRange(data.getCellRangeByPosition(0, 0, cursor.RangeAddress.EndColumn, cursor.RangeAddress.EndRow).RangeAddress)
f = d.DataPilotFields
f.getByName("Country").Orientation = ROW
f.getByName("Month").Orientation = COLUMN
v = f.getByName("Middle forecast"); v.Orientation = DATA; v.Function = SUM
spot = CellAddress(); spot.Sheet = out.RangeAddress.Sheet; spot.Column = 0; spot.Row = 3
tables.insertNewByName("Forecast", spot, d)
doc.storeToURL(uno.systemPathToFileUrl(dst), (PropertyValue("FilterName", 0, "Calc MS Excel 2007 XML", 0),))
doc.close(True)
try: desk.terminate()
except Exception: pass
office.wait(30)
'''


def with_pivot(book, folder):
    a, b, script = folder / "a.xlsx", folder / "b.xlsx", folder / "pivot_step.py"
    book.save(a)
    script.write_text(PIVOT)
    subprocess.run(["/usr/bin/python3", str(script), str(a), str(b), (folder / "profile").as_uri()], check=True, timeout=120)
    return openpyxl.load_workbook(b)


def title(ws, text, note):
    ws["A1"], ws["A2"] = text, note
    ws["A1"].font = Font(name="Arial", size=16, bold=True, color=INK)
    ws["A2"].font = Font(name="Arial", size=10, color=SOFT)
    ws.sheet_view.showGridLines = False


def head(ws, row, names, start=1, tall=True):
    for i, t in enumerate(names):
        c = ws.cell(row, start + i, t)
        c.font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor=HEAD)
        c.alignment = Alignment(wrap_text=True, vertical="center", horizontal="left" if i == 0 or not tall and i == 2 else "center", indent=int(not tall and i == 2))
    ws.row_dimensions[row].height = 44 if tall else 22


def cells(ws, area, fmt=None, kind="calc", align=None):
    for row in ws[area]:
        for c in row:
            c.font = Font(name="Arial", size=10, bold=c.font.bold if kind == "keep" else False, color={"input": "0000FF", "link": "008000"}.get(kind, "000000"))
            c.border = Border(bottom=thin)
            if kind == "input":
                c.fill = PatternFill("solid", fgColor="FFFF00")
            if fmt:
                c.number_format = fmt
            if align:
                c.alignment = Alignment(horizontal=align)


def explain(c):
    c.font, c.alignment = Font(name="Arial", size=10, color=SOFT), Alignment(indent=1)


def widths(ws, sizes):
    for i, w in enumerate(sizes):
        ws.column_dimensions[L(i + 1)].width = w


def at(row, first, pos):
    """Read a row of points at a position worked out on the Start sheet: straight line between two neighbours."""
    a = L(first)
    b = L(first + len(LEVELS) - 1)
    span = f"${a}{row}:${b}{row}"
    return f"(INDEX({span},INT({pos})+1)+(INDEX({span},INT({pos})+2)-INDEX({span},INT({pos})+1))*({pos}-INT({pos})))"


def whole(v):
    return f"{int(v * 100 + 0.5)}%"


def build():
    M, N, P = json.loads((OUT.parent / "data/model.json").read_text()), json.loads((OUT.parent / "data/network.json").read_text()), open_plans()
    book = openpyxl.Workbook()
    plans = book.active
    plans.title = "Plans"
    base = ["Key", "City", "Airport", "Country", "Month", "Months ahead", "Tonnes planned", "Middle forecast"]
    plans.append(base)
    for r in P:
        plans.append([f"{r['airport']}|{r['country']}|{r['month']}", r["city"], r["airport"], r["country"], r["month"], r["lead"], r["held"], r["q"][10]])
    book.create_sheet("Pivot")
    with tempfile.TemporaryDirectory() as folder:
        book = with_pivot(book, pathlib.Path(folder))
    plans, pivot = book["Plans"], book["Pivot"]

    # Start: every assumption, and the headline numbers.
    start = book.create_sheet("Start", 0)
    title(start, "Commit Clock: how much air cargo space to book", f"Official US cargo data through {M['data_through']}. An independent project. Figures cover all airlines and are not any company's bookings.")
    head(start, 4, ["Change the yellow cells", "Value", "What it means", "", "", ""], tall=False)
    inputs = [("Late space costs this much more", 0.3, "0%", "Your assumption. Pick from the list."), ("Early price rises each month", 0.003, "0.0%", "Your assumption."),
              ("Lost on space you release", 0.1, "0%", "Your assumption: the share of the price you do not get back."), ("Share of plans to check", 0.01, "0.0%", f"Up to {TOP / len(P):.0%}. The Check list shows this many."),
              ("Departure month on the Board", M["forecast_months"][m.LAG + 5], "@", "Pick from the list.")]
    for i, (a, v, f, t) in enumerate(inputs, 5):
        start.cell(i, 1, a), start.cell(i, 2, v), start.cell(i, 3, t)
        cells(start, f"A{i}:F{i}"), explain(start.cell(i, 3)), cells(start, f"B{i}:B{i}", f, "input", "right")
    months = M["forecast_months"][m.LAG:]
    for ref, items in (("B5", [f"{round((p - 1) * 100)}%" for p in M["premiums"]]), ("B9", months)):
        dv = DataValidation(type="list", formula1='"' + ",".join(items) + '"', allow_blank=False, showErrorMessage=True, errorTitle="Pick from the list", error="Please pick a value from the list.")
        start.add_data_validation(dv), dv.add(ref)
    limit = DataValidation(type="decimal", operator="between", formula1="0", formula2="1", showErrorMessage=True, errorTitle="Out of range", error="Enter a share between 0% and 100%.")
    start.add_data_validation(limit), limit.add("B6"), limit.add("B7"), limit.add("B8")
    end, rng = len(P) + 1, lambda c: f"Plans!${c}$2:${c}${len(P) + 1}"
    head(start, 11, ["This month", "Value", "How it is worked out", "", "", ""], tall=False)
    facts = [("Plans open for review", f"=COUNTA({rng('A')})", "#,##0", "Every route and month planned earlier. The newest month is left out, because nothing has changed for it yet."),
             ("Outside their safe zone", f"=SUMPRODUCT(--(ABS({rng('K')}-{rng('G')})>0.001))", "#,##0", "Changing these plans is expected to save something."),
             ("Worth a person's time", f"=MIN({TOP},ROUND(B8*B12,0))", "#,##0", "The share you chose, times the open plans."),
             ("Expected saving from checking them", f"=SUM('Check list'!$K$5:$K${TOP + 4})", "#,##0", "In tonnes of space at the early price."),
             ("Expected saving from changing every plan", f"=SUM({rng('L')})", "#,##0", "The same measure for all plans."),
             ("Changes you accepted", f"=COUNTIF('Check list'!$L$5:$L${TOP + 4},\"Change\")", "#,##0", "Counted from your choices on the Check list."),
             ("Saving from the changes you accepted", f"=SUMIFS('Check list'!$K$5:$K${TOP + 4},'Check list'!$L$5:$L${TOP + 4},\"Change\")", "#,##0", "Tonnes of space at the early price.")]
    for i, (a, v, f, t) in enumerate(facts, 12):
        start.cell(i, 1, a), start.cell(i, 2, v), start.cell(i, 3, t)
        cells(start, f"A{i}:F{i}"), explain(start.cell(i, 3)), cells(start, f"B{i}:B{i}", f, "link" if "Check" in v or "Plans!" in v else "calc", "right")
        start.cell(i, 2).font = Font(name="Arial", size=11, bold=True, color=start.cell(i, 2).font.color.rgb[-6:])
    head(start, 20, ["Months ahead", "Early price now", "Safe zone starts at", "Safe zone ends at", "Start position", "End position"])
    for k in range(1, net.FIRST):
        r = 20 + k
        start.cell(r, 1, k)
        start.cell(r, 2, f"=(1+$B$6)^({net.FIRST}-A{r})")
        start.cell(r, 3, f"=MAX(0,(1+$B$5-B{r})/(1+$B$5))")
        start.cell(r, 4, f"=MAX(C{r},(1+$B$5-(1-$B$7))/(1+$B$5))")
        for c, s in ((5, "C"), (6, "D")):
            start.cell(r, c, f"=MIN(17.999,MAX(0,({s}{r}-0.05)/0.05))")
        cells(start, f"A{r}:F{r}", "0.000", align="right"), cells(start, f"A{r}:A{r}", "0", align="left"), cells(start, f"C{r}:D{r}", "0.0%", align="right")
    start["A27"] = "The safe zone runs between two points of the forecast range. Below it, buying more pays. Above it, releasing pays. The positions find those points among the 19 on each row."
    start["A29"] = "Sheets"
    start["A29"].font = Font(name="Arial", size=12, bold=True, color=INK)
    guide = [("Check list", "The few plans most worth a person's time. Mark each one Change or Keep."), ("Board", "18 main countries: how much to book, and now or later."), ("Find a plan", "Look up any route and month."),
             ("Pivot", "Forecast tonnes by country and month. Click it to rearrange."), ("Test", "Does checking a few plans work? Results on 36 real months."), ("Plans", "Every open plan, with its range and formulas."), ("Lanes", "The ranges and past costs behind the Board.")]
    for i, (a, t) in enumerate(guide, 30):
        start.cell(i, 1, a).hyperlink = f"#'{a}'!A1"
        start.cell(i, 2, t)
        start.cell(i, 1).font, start.cell(i, 2).font = Font(name="Arial", size=10, color="1F4FBF", underline="single"), Font(name="Arial", size=10)
    start["A27"].font = Font(name="Arial", size=10, color=SOFT)
    start["A38"] = "Colors: yellow cells with blue text are yours to change, black is worked out on the sheet, green comes from another sheet."
    start["A38"].font = Font(name="Arial", size=10, color=SOFT)
    widths(start, [42, 17, 20, 18, 15, 15])

    # Plans: one row a plan. The range is data; everything from the safe zone on is a formula.
    first = 13
    names = base + ["Safe zone from", "Safe zone to", "Best booking", "Expected saving", "Lowest 5%", *[f"{round(q * 100)}%" for q in LEVELS], "Highest 5%"]
    low, high = L(first), L(first + 20)
    weights = [0.05, 0.025, *[0.05] * 17, 0.025, 0.05]
    head(plans, 1, names)
    wr = len(P) + 3
    plans.cell(wr, 1, "Weight of each point, used for the expected saving")
    for j, w in enumerate(weights):
        plans.cell(wr, first + j, w).number_format = "0.0%"
    for i, r in enumerate(P, 2):
        lead = f"$F{i}"
        lo, hi, price = (f"INDEX(Start!${c}$21:${c}$25,{lead})" for c in "EFB")
        for j, v in enumerate(r["q"]):
            plans.cell(i, first + j, v).number_format = "#,##0.0"
        plans.cell(i, 9, "=" + at(i, first + 1, lo))
        plans.cell(i, 10, "=" + at(i, first + 1, hi))
        plans.cell(i, 11, f"=MIN(MAX(G{i},I{i}),J{i})")
        q, w = f"${low}{i}:${high}{i}", f"${low}${wr}:${high}${wr}"
        short = lambda b: f"SUMPRODUCT({w},({q}>{b})*({q}-{b}))"
        plans.cell(i, 12, f"=IF(K{i}=G{i},0,MAX(0,(1+Start!$B$5)*({short(f'G{i}')}-{short(f'K{i}')})-(K{i}-G{i})*IF(K{i}>G{i},{price},1-Start!$B$7)))")
        for c in range(7, 13):
            plans.cell(i, c).number_format = "#,##0.0"
        for c in range(1, first + 21):
            plans.cell(i, c).font = PLAIN
    widths(plans, [34, 20, 9, 24, 10, 9, 12, 12, 12, 12, 12, 12] + [9] * 21)
    plans.freeze_panes = "B2"
    plans.auto_filter.ref = f"A1:{high}{end}"

    # Check list: the largest expected savings, found by formula.
    check = book.create_sheet("Check list", 1)
    title(check, "Plans to check, biggest expected saving first", "Change an assumption on Start and this list reorders itself. Choose Change or Keep in the last column. Clear your choices after changing an assumption, because the rows move.")
    head(check, 4, ["Rank", "From", "Airport", "To", "Month", "Tonnes planned", "Middle forecast", "Safe zone from", "Safe zone to", "Change to make, tonnes", "Expected saving, tonnes of space", "Decision"])
    for i in range(TOP):
        r = i + 5
        check.cell(r, 1, f'=IF({i + 1}<=Start!$B$14,{i + 1},"")')
        row = f"$N{r}"
        check.cell(r, 14, f'=IF(A{r}="","",MATCH(LARGE({rng("AH")},A{r}),{rng("AH")},0))')
        for c, col in ((2, "B"), (3, "C"), (4, "D"), (5, "E"), (6, "G"), (7, "H"), (8, "I"), (9, "J"), (11, "L")):
            check.cell(r, c, f'=IF($A{r}="","",INDEX({rng(col)},{row}))')
        check.cell(r, 10, f'=IF($A{r}="","",INDEX({rng("K")},{row})-F{r})')
    cells(check, f"A5:K{TOP + 4}", "#,##0", "link"), cells(check, f"A5:A{TOP + 4}", "0", align="left"), cells(check, f"L5:L{TOP + 4}", None, "input", "center")
    cells(check, f"J5:J{TOP + 4}", '"+"#,##0;"-"#,##0;0')
    for r in range(5, TOP + 5):
        check.cell(r, 12).fill = PatternFill()
    pickdv = DataValidation(type="list", formula1='"Change,Keep"', allow_blank=True, showErrorMessage=True, errorTitle="Decision", error="Choose Change or Keep.")
    check.add_data_validation(pickdv), pickdv.add(f"L5:L{TOP + 4}")
    check.conditional_formatting.add(f"L5:L{TOP + 4}", FormulaRule(formula=['$A5<>""'], fill=PatternFill("solid", bgColor="FFFF00")))
    check.conditional_formatting.add(f"J5:J{TOP + 4}", FormulaRule(formula=['AND($A5<>"",$J5<0)'], font=Font(color="B4431B")))
    check.column_dimensions["N"].hidden = True
    widths(check, [7, 22, 9, 26, 10, 11, 11, 11, 11, 13, 15, 13, 3])
    check.freeze_panes = "C5"
    plans.cell(1, 34, "Sort value")                       # Breaks ties, so that no plan is listed twice.
    for i in range(2, end + 1):
        plans.cell(i, 34, f"=L{i}+ROW()/10^9").font = PLAIN
    head(plans, 1, [plans.cell(1, 34).value], 34)
    plans.column_dimensions["AH"].hidden = True

    # Lanes: the range of each country and month, and the past cost of booking at each distance.
    lanes = book.create_sheet("Lanes")
    lp = [f"{round((p - 1) * 100)}%" for p in M["premiums"]]
    lhead = ["Key", "Country", "Month", "Months ahead", *[f"{round(q * 100)}%" for q in LEVELS], *[f"Past cost, late +{p}" for p in lp]]
    head(lanes, 1, lhead)
    r = 2
    for l in M["lanes"]:
        for b, lead in enumerate(M["leads"]):
            row = [f"{l['name']}|{months[b]}", l["name"], months[b], lead, *l["range"][m.LAG + b], *l["regret"][b]]
            for c, v in enumerate(row, 1):
                x = lanes.cell(r, c, v)
                x.font = PLAIN
                x.number_format = "0.00%" if c > 23 else "#,##0"
            r += 1
    last = r - 1
    widths(lanes, [24, 22, 10, 9] + [9] * 19 + [11] * 9)
    lanes.freeze_panes = "E2"

    board = book.create_sheet("Board", 2)
    title(board, "Board: how much to book, and now or later", "")
    board["A2"] = '="For "&Start!B9&", with late space "&TEXT(Start!B5,"0%")&" dearer and the early price rising "&TEXT(Start!B6,"0.0%")&" a month."'
    head(board, 4, ["Country", "Space to book, tonnes", "Middle forecast", "Likely low (10%)", "Likely high (90%)", "Decision", "Cheapest month to book", "Extra cost of booking now", *[f"Cost if booked {k} ahead" for k in range(6, 0, -1)]])
    board["P4"], board["P5"], board["Q4"], board["Q5"] = "Months ahead", "=MATCH(Start!B9,Lanes!$C$2:$C$7,0)", "Position in range", "=MIN(17.999,MAX(0,(Start!B5/(1+Start!B5)-0.05)/0.05))"
    board["R4"], board["R5"] = "Late price column", f"=MATCH(ROUND(Start!B5,2),{{{','.join(f'{p - 1:.1f}' for p in M['premiums'])}}},0)"
    col = lambda k: f"Lanes!${L(k)}$2:${L(k)}${last}"
    pos = "$Q$5"
    for i, l in enumerate(M["lanes"], 5):
        board.cell(i, 1, l["name"])
        board.cell(i, 15, f'=MATCH(A{i}&"|"&Start!$B$9,Lanes!$A$2:$A${last},0)')
        span = f"INDEX(Lanes!$E$2:$W${last},$O{i},0)"
        board.cell(i, 2, f"=INDEX({span},1,INT({pos})+1)+(INDEX({span},1,INT({pos})+2)-INDEX({span},1,INT({pos})+1))*({pos}-INT({pos}))")
        for c, q in ((3, 0.5), (4, 0.1), (5, 0.9)):
            x = 5 + int(np.argmin(np.abs(LEVELS - q)))
            board.cell(i, c, f'=VLOOKUP($A{i}&"|"&Start!$B$9,Lanes!$A$2:$W${last},{x},FALSE)')
        for j, k in enumerate(range(6, 0, -1)):
            board.cell(i, 9 + j, f'=IF({k}>$P$5,"",(1+Start!$B$6)^($P$5-{k})*(1+INDEX(Lanes!$X$2:$AF${last},$O{i}-$P$5+{k},$R$5)))')
        now = f"INDEX($I{i}:$N{i},7-$P$5)"
        board.cell(i, 6, f'=IF({now}<=MIN(I{i}:N{i})+0.000000001,"Book now","Wait")')
        board.cell(i, 7, f"=INDEX(Start!$H$5:$H$10,MATCH(MIN(I{i}:N{i}),I{i}:N{i},0)-6+$P$5)")
        board.cell(i, 8, f"={now}/MIN(I{i}:N{i})-1")
    n = len(M["lanes"]) + 4
    cells(board, f"A5:A{n}"), cells(board, f"B5:E{n}", "#,##0", "link"), cells(board, f"F5:G{n}", None, "calc", "center"), cells(board, f"H5:H{n}", "0.00%"), cells(board, f"I5:N{n}", "0.000", "link")
    board.conditional_formatting.add(f"F5:F{n}", FormulaRule(formula=['$F5="Book now"'], fill=PatternFill("solid", bgColor="C9D5FF")))
    board.cell(n + 1, 1, "Total"), board.cell(n + 1, 2, f"=SUM(B5:B{n})"), board.cell(n + 1, 3, f"=SUM(C5:C{n})"), board.cell(n + 1, 6, f'=COUNTIF(F5:F{n},"Book now")&" of {len(M["lanes"])} now"')
    cells(board, f"A{n + 1}:N{n + 1}", "#,##0")
    for c in board[n + 1]:
        c.font = Font(name="Arial", size=10, bold=True)
    board.cell(n + 1, 6).alignment = Alignment(horizontal="center")
    board.cell(n + 3, 1, "Cost columns show the expected cost for each tonne needed, against 1.000 for perfect knowledge. They come from 36 replayed months. Booking later uses a better forecast but pays a higher early price.").font = Font(name="Arial", size=10, color=SOFT)
    for c in "OPQR":
        board.column_dimensions[c].hidden = True
    widths(board, [22, 14, 12, 12, 12, 13, 14, 13] + [11] * 6)
    board.freeze_panes = "B5"
    made = [add(M["data_through"], m.LAG + k) for k in range(0, 6)]        # Months in which a booking can be made.
    start["H4"] = "Booking month"
    for i, t in enumerate(made, 5):
        start.cell(i, 8, t).font = PLAIN
    start.column_dimensions["H"].hidden = True

    # Find a plan: one lookup key, VLOOKUP for the rest.
    find = book.create_sheet("Find a plan", 3)
    title(find, "Find any plan", "Type an airport code and pick a country and month. The sheet looks up the plan and says what to do.")
    top = max(P, key=lambda r: r["gain"])
    places = sorted({r["country"] for r in P})
    for i, (a, v) in enumerate((("Airport code", top["airport"]), ("Country", top["country"]), ("Month", top["month"])), 4):
        find.cell(i, 1, a), find.cell(i, 2, v)
        cells(find, f"A{i}:B{i}"), cells(find, f"B{i}:B{i}", "@", "input", "right")
    for i, c in enumerate(places, 5):
        start.cell(i, 10, c).font = PLAIN
    start["J4"] = "Countries"
    start.column_dimensions["J"].hidden = True
    dv = DataValidation(type="list", formula1=f"Start!$J$5:$J${len(places) + 4}", showErrorMessage=True, errorTitle="Country", error="Pick a country from the list.")
    find.add_data_validation(dv), dv.add("B5")
    dv = DataValidation(type="list", formula1='"' + ",".join(sorted({r["month"] for r in P})) + '"', showErrorMessage=True, errorTitle="Month", error="Pick a month from the list.")
    find.add_data_validation(dv), dv.add("B6")
    head(find, 8, ["Result", "Tonnes"], tall=False)
    look = lambda k: f'VLOOKUP(UPPER($B$4)&"|"&$B$5&"|"&$B$6,Plans!$A$2:$L${end},{k},FALSE)'
    for i, (a, k) in enumerate((("Tonnes planned", 7), ("Middle forecast", 8), ("Safe zone from", 9), ("Safe zone to", 10), ("Best booking", 11), ("Expected saving", 12)), 9):
        find.cell(i, 1, a), find.cell(i, 2, f'=IFERROR({look(k)},"No such plan")')
        cells(find, f"A{i}:A{i}"), cells(find, f"B{i}:B{i}", "#,##0.0", "link", "right")
    find["A16"] = '=IF(ISNUMBER(B9),IF(B13>B9,"Book "&TEXT(B13-B9,"#,##0.0")&" tonnes more.",IF(B13<B9,"Release "&TEXT(B9-B13,"#,##0.0")&" tonnes.","Leave this plan alone. It is inside its safe zone.")),"There is no open plan for this route and month.")'
    find["A16"].font = Font(name="Arial", size=14, bold=True, color=INK)
    widths(find, [30, 24])

    # Pivot: made by LibreOffice, restyled here.
    title(pivot, "Forecast tonnes by country and month", "A pivot table of the middle forecasts on the Plans sheet. It adds up each route's middle forecast, so treat country totals as rough.")
    for row in pivot.iter_rows(min_row=4):
        for c in row:
            c.font, c.number_format = Font(name="Arial", size=10, bold=c.row in (4, 5) or c.column == 1 and str(c.value).startswith("Total")), "#,##0"
    widths(pivot, [30] + [13] * 7)

    # Test: results from the replay.
    test, R = book.create_sheet("Test", 5), N["replay"]
    title(test, "Does checking a few plans work?", f"Replayed on {R['months']} real months, with about {R['each']:,} open plans a month. Share of the full saving that was kept.")
    names = dict(value="Biggest expected saving", change="Biggest forecast change", size="Biggest routes", random="Picked at random")
    head(test, 4, ["Share of plans checked", *names.values(), "Saving method: 90% range from", "to"])
    for i, s in enumerate(R["shares"], 5):
        for c, v in enumerate([s, *[R["kept"][k][i - 5][0] for k in names], *R["kept"]["value"][i - 5][1:]], 1):
            test.cell(i, c, v)
        cells(test, f"A{i}:G{i}", "0%"), cells(test, f"A{i}:A{i}", "0.0%" if s < .01 else "0%", align="left")
    e = 4 + len(R["shares"])
    test.cell(e + 2, 1, f"Changing every plan worth changing cut avoidable cost by {whole(R['cut'][0])} (90% range {whole(R['cut'][1])} to {whole(R['cut'][2])}).")
    test.cell(e + 3, 1, "On the three years before that, which include the pandemic, checking 1% kept 54% (46% to 62%) and checking 5% kept 91%.")
    test.cell(e + 4, 1, "Fixed results from the project's replay (pipeline/network.py): late space 30% dearer, price rise 0.3% a month, 10% lost on released space. They do not change with the yellow cells.")
    for k in (2, 3, 4):
        test.cell(e + k, 1).font = Font(name="Arial", size=10, color=INK if k < 4 else SOFT)
    chart = LineChart()
    chart.title, chart.height, chart.width, chart.roundedCorners = "Share of the saving kept, by share of plans checked", 9.5, 22, False
    chart.add_data(Reference(test, min_col=2, max_col=5, min_row=4, max_row=e), titles_from_data=True)
    chart.set_categories(Reference(test, min_col=1, min_row=5, max_row=e))
    for s, c in zip(chart.series, ("4A6BE0", "D95926", "199E70", "8F9AB8")):
        s.graphicalProperties.line.solidFill, s.graphicalProperties.line.width, s.smooth = c, 28000, False
    chart.y_axis.number_format, chart.y_axis.scaling.min, chart.y_axis.scaling.max, chart.y_axis.majorUnit = "0%", 0, 1.2, 0.2
    chart.x_axis.number_format = "0.0%"
    chart.x_axis.delete = chart.y_axis.delete = chart.title.overlay = chart.legend.overlay = False
    chart.legend.position = "b"
    test.add_chart(chart, f"A{e + 6}")
    widths(test, [24, 17, 17, 15, 15, 19, 12])

    for name in ("Plans", "Lanes"):
        book.move_sheet(name, len(book.sheetnames))
    for ws in book:
        ws.sheet_properties.tabColor = {"Start": "FFC000", "Check list": "4A6BE0", "Board": "4A6BE0", "Find a plan": "4A6BE0"}.get(ws.title, "A9B4D0")
        ws.page_setup.orientation, ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = "landscape", 1, 0
        ws.sheet_properties.pageSetUpPr = openpyxl.worksheet.properties.PageSetupProperties(fitToPage=True)
    book.active = 0
    for ws in book:
        ws.sheet_view.tabSelected = ws.title == "Start"
    book.properties.creator, book.properties.title = "Commit Clock", "Commit Clock booking board"
    book.save(OUT)
    print("wrote", OUT, len(P), "plans")


PLAIN = Font(name="Arial", size=10)


def add(month, k):
    y, mo = divmod(int(month[:4]) * 12 + int(month[5:]) - 1 + k, 12)
    return f"{y}-{mo + 1:02d}"


if __name__ == "__main__":
    build()
