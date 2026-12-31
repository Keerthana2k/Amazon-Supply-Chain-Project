"""The live workbook, written again on every update. A second copy also fetches new figures by itself in Excel for Windows."""
import pathlib
import zipfile

import xlsxwriter

ADDRESS = "https://keerthana2k.github.io/Amazon-Supply-Chain-Project/data/hub/tables.html"
LINKED = ("kpis", "regions", "countries")      # Sheets that the second copy refreshes from the web.
INK, BLUE, PINK, BAND = "#10151c", "#0b57b8", "#c4007a", "#bcd3ee"
MAIN, REL = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


def column(i):
    return xlsxwriter.utility.xl_col_to_name(i)


def build(tables, now, out):
    path = pathlib.Path(out) / "commit-clock-live.xlsx"
    book = xlsxwriter.Workbook(path, {"default_date_format": "yyyy-mm-dd"})
    base = {"font_name": "Aptos", "font_size": 11, "font_color": INK}
    f = lambda **k: book.add_format(base | k)
    plain, title, soft, head = f(), f(bold=True, font_size=20), f(font_color="#545c66", text_wrap=True, valign="top"), f(bold=True, bottom=1, text_wrap=True, valign="bottom")
    forms = {"percent": f(num_format="0.0%", bold=True, font_size=14, align="right"), "tonnes": f(num_format="#,##0", bold=True, font_size=14, align="right"),
             "count": f(num_format="#,##0", bold=True, font_size=14, align="right"), "tonnes a day": f(num_format="#,##0", bold=True, font_size=14, align="right")}
    number, share, name = f(num_format="#,##0"), f(num_format="0.0%"), f(bold=True, valign="vcenter")
    board = book.add_worksheet("Dashboard")
    sheets = {t: book.add_worksheet(t) for t in tables if t not in ("loads", "timeline", "reporters")} | {"loads": book.add_worksheet("loads")}
    for t, s in sheets.items():
        cols, body = tables[t]
        s.write_row(0, 0, cols, head)
        for i, r in enumerate(body, 1):
            for j, v in enumerate(r):
                if isinstance(v, str):
                    s.write_string(i, j, v, plain)
                else:
                    s.write(i, j, v, plain if cols[j] in ("lat", "lon", "value", "target") else share if cols[j] == "late_share" else number)
        s.freeze_panes(1, 0)
        s.autofilter(0, 0, max(1, len(body)), len(cols) - 1)
        s.autofit(260)

    board.hide_gridlines(2)
    board.set_column("A:A", 34, plain); board.set_column("B:C", 15, plain); board.set_column("D:D", 13, plain); board.set_column("E:E", 60, plain); board.set_column("F:F", 3); board.set_column("G:L", 12, plain)
    board.write("A1", "Commit Clock: live key figures", title)
    clock = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    board.write_formula("A2", '="Central database updated "&SUBSTITUTE(SUBSTITUTE(kpis!I2,"T"," at "),"Z"," UTC")', soft, "Central database updated " + clock.replace("T", " at ").replace("Z", " UTC"))
    right = f(bold=True, bottom=1, text_wrap=True, valign="bottom", align="right")
    for j, text in enumerate(["Key figure", "Now", "Target or last year", "Status", "What it means"]):
        board.write(3, j, text, right if j in (1, 2) else f(bold=True, bottom=1, align="center", valign="bottom") if j == 3 else head)
    for i, r in enumerate(tables["kpis"][1]):
        row, unit = i + 4, r[3]
        board.set_row(row, 32)
        board.write_formula(row, 0, f"=kpis!B{i + 2}", name, r[1])
        board.write_formula(row, 1, f"=kpis!C{i + 2}", forms[unit], r[2] if r[2] is not None else 0)
        board.write_formula(row, 2, f'=IF(kpis!E{i + 2}="","",kpis!E{i + 2})', f(num_format="0%" if unit == "percent" else "#,##0", align="right", valign="vcenter"), r[4] if r[4] is not None else "")
        board.write_formula(row, 3, f'=IF(kpis!F{i + 2}="info","",kpis!F{i + 2})', f(align="center", valign="vcenter"), "" if r[5] == "info" else r[5])
        board.write_formula(row, 4, f"=kpis!H{i + 2}", f(font_color="#545c66", text_wrap=True, valign="vcenter"), r[7])
    last = 4 + len(tables["kpis"][1])
    board.conditional_format(4, 3, last, 3, {"type": "cell", "criteria": "==", "value": '"off target"', "format": f(font_color="#ffffff", bg_color=PINK, bold=True)})
    board.conditional_format(4, 3, last, 3, {"type": "cell", "criteria": "==", "value": '"on target"', "format": f(bg_color="#cfe2f6", bold=True)})

    # One country at a time: choose it, and the table and the chart follow through formulas.
    cargo, ahead = tables["cargo"], tables["forecasts"]
    names = sorted({r[1] for r in ahead[1]})
    pick, top = names[0] if "Germany" not in names else "Germany", last + 2
    board.write(top - 1, 0, "One country, month by month", f(bold=True, font_size=14))
    board.write(top, 0, pick, f(bold=True, bg_color="#fff3bf", border=1))
    board.write(top, 1, "Choose a country in the yellow cell", f(font_color="#545c66"))
    lists = book.add_worksheet("lists"); lists.write_column(0, 0, names); lists.hide()
    board.data_validation(top, 0, top, 0, {"validate": "list", "source": f"=lists!$A$1:$A${len(names)}"})
    for j, text in enumerate(["Month", "Carried", "Forecast", "Low", "High"]):
        board.write(top + 1, j, text, right if 0 < j < 4 else f(bold=True, bottom=1, indent=2) if j else head)
    past = sorted({r[2] for r in cargo[1]})[-24:]
    months, start = past + sorted({r[2] for r in ahead[1]}), top + 2
    have, want = {r[2]: r[4] for r in cargo[1] if r[1] == pick}, {r[2]: r for r in ahead[1] if r[1] == pick}
    for i, m in enumerate(months):
        row = start + i
        board.write_string(row, 0, m, f(align="left"))
        if m in past:
            board.write_formula(row, 1, f"=SUMIFS(cargo!E:E,cargo!B:B,$A${top + 1},cargo!C:C,A{row + 1})", number, have.get(m, 0))
        else:
            for j, col in ((2, "F"), (3, "G"), (4, "H")):
                board.write_formula(row, j, f"=SUMIFS(forecasts!{col}:{col},forecasts!B:B,$A${top + 1},forecasts!C:C,A{row + 1})", f(num_format="#,##0", **({"align": "left", "indent": 2} if j == 4 else {"align": "right"})), want[m][j + 3] if m in want else 0)
    end = start + len(months) - 1
    chart = book.add_chart({"type": "line"})
    for j, color, label in ((1, INK, "Carried"), (2, BLUE, "Forecast"), (3, "#7aa7dd", "Low"), (4, "#7aa7dd", "High")):
        chart.add_series({"name": label, "categories": ["Dashboard", start, 0, end, 0], "values": ["Dashboard", start, j, end, j], "line": {"color": color, "width": 2.25 if j < 3 else 1.25, "dash_type": "solid" if j < 3 else "dash"}})
    chart.set_title({"name": "Tonnes a month to the chosen country", "name_font": {"size": 12}}); chart.set_legend({"position": "bottom"}); chart.set_size({"width": 620, "height": 330})
    chart.set_y_axis({"num_format": "#,##0", "major_gridlines": {"visible": True, "line": {"color": "#e3e4e2"}}, "line": {"none": True}}); chart.set_x_axis({"interval_unit": 3})
    board.insert_chart(top - 1, 6, chart)
    bars = book.add_chart({"type": "bar"})
    n = min(12, len(tables["countries"][1]))
    bars.add_series({"name": "Usual tonnes a day", "categories": ["countries", 1, 1, n, 1], "values": ["countries", 1, 5, n, 5], "fill": {"color": BLUE}, "gap": 40})
    bars.set_title({"name": "Usual tonnes a day by destination", "name_font": {"size": 12}}); bars.set_legend({"none": True}); bars.set_y_axis({"reverse": True}); bars.set_size({"width": 620, "height": 330})
    bars.set_x_axis({"num_format": "#,##0", "major_gridlines": {"visible": True, "line": {"color": "#e3e4e2"}}})
    board.insert_chart("G3", bars)
    board.freeze_panes(3, 0); board.set_landscape(); board.fit_to_pages(1, 0)
    book.close()
    link(path, path.with_name("commit-clock-live-refresh.xlsx"), tables)
    return path


def link(source, target, tables):
    """Copy the workbook and tie three sheets to the public tables, so that Excel fetches them again when the file opens."""
    with zipfile.ZipFile(source) as z:
        files = {i.filename: z.read(i).decode() if i.filename.endswith((".xml", ".rels")) else z.read(i) for i in z.infolist()}
    order = [s.split('"')[0] for s in files["xl/workbook.xml"].split('<sheet name="')[1:]]
    names, types, connections = "", "", ""
    for i, t in enumerate(LINKED, 1):
        at, (cols, body) = order.index(t), tables[t]
        sheet, rels = f"xl/worksheets/sheet{at + 1}.xml", f"xl/worksheets/_rels/sheet{at + 1}.xml.rels"
        assert rels not in files
        files[rels] = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{REL}/queryTable" Target="../queryTables/queryTable{i}.xml"/></Relationships>'
        files[f"xl/queryTables/queryTable{i}.xml"] = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<queryTable xmlns="{MAIN}" name="web_{t}" adjustColumnWidth="0" connectionId="{i}" autoFormatId="16" applyNumberFormats="0" '
                                                      'applyBorderFormats="0" applyFontFormats="0" applyPatternFormats="0" applyAlignmentFormats="0" applyWidthHeightFormats="0"/>')
        types += f'<Override PartName="/xl/queryTables/queryTable{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.queryTable+xml"/>'
        names += f'<definedName name="web_{t}" localSheetId="{at}">{t}!$A$1:${column(len(cols) - 1)}${len(body) + 1}</definedName>'
        connections += (f'<connection id="{i}" name="Commit Clock {t}" type="4" refreshedVersion="8" background="1" refreshOnLoad="1" saveData="1"><webPr parsePre="1" consecutive="1" xl2000="1" url="{ADDRESS}" htmlTables="1">'
                        f'<tables count="1"><s v="{t}"/></tables></webPr></connection>')
        # A filter on the sheet can block the refresh, so linked sheets go without one.
        xml = files[sheet]
        if "<autoFilter" in xml:
            a, b = xml.index("<autoFilter"), xml.index("/>", xml.index("<autoFilter")) + 2
            files[sheet] = xml[:a] + xml[b:]
        old = f'<definedName name="_xlnm._FilterDatabase" localSheetId="{at}"'
        if old in files["xl/workbook.xml"]:
            a = files["xl/workbook.xml"].index(old)
            files["xl/workbook.xml"] = files["xl/workbook.xml"][:a] + files["xl/workbook.xml"][files["xl/workbook.xml"].index("</definedName>", a) + 14:]
    files["xl/connections.xml"] = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<connections xmlns="{MAIN}">{connections}</connections>'
    types += '<Override PartName="/xl/connections.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.connections+xml"/>'
    files["[Content_Types].xml"] = files["[Content_Types].xml"].replace("</Types>", types + "</Types>")
    files["xl/_rels/workbook.xml.rels"] = files["xl/_rels/workbook.xml.rels"].replace("</Relationships>", f'<Relationship Id="rId900" Type="{REL}/connections" Target="connections.xml"/></Relationships>')
    book = files["xl/workbook.xml"]
    files["xl/workbook.xml"] = book.replace("</definedNames>", names + "</definedNames>") if "</definedNames>" in book else book.replace("</sheets>", f"</sheets><definedNames>{names}</definedNames>")
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in files.items():
            z.writestr(name, data)
