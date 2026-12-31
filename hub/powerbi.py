"""The Power BI project, written as text files. Open CommitClock.pbip in Power BI Desktop and press Refresh.

Every table reads a public CSV that hub/run.py writes, so a refresh always brings the newest figures.
    python hub/powerbi.py
"""
import json
import pathlib
import shutil
import uuid
import zipfile

ROOT = pathlib.Path(__file__).parents[1]
OUT, ZIP = ROOT / "powerbi", ROOT / "site/commit-clock-powerbi.zip"
BASE = "https://raw.githubusercontent.com/Keerthana2k/Amazon-Supply-Chain-Project/live-data/"
SCHEMA = "https://developer.microsoft.com/json-schemas/fabric/"
T, N, I, D, S = "string", "double", "int64", "dateTime", "utc"
TABLES = {
    "kpis": dict(kpi=T, name=T, value=N, unit=T, target=N, status=T, changes=T, note=T, measured_at=S),
    "kpi_history": dict(run_at=S, kpi=T, name=T, value=N, unit=T),
    "countries": dict(country=T, name=T, region=T, airports=I, reporting=I, tonnes_day=N, tonnes_exposed=N),
    "regions": dict(region=T, airports=I, reporting=I, tonnes_day=N, tonnes_exposed=N, complete_to=S, reports=I, late_share=N, average_minutes=N, corrected=I),
    "airports": dict(code=T, city=T, country=T, country_name=T, region=T, lat=N, lon=N, tonnes_day=N, status=T, risk=T, delay=T, event_at=S, arrived_at=S, age_minutes=N),
    "timeline": dict(country=T, name=T, month=T, month_start=D, carried=N, forecast=N, low=N, high=N),
    "both_ends": dict(country=T, name=T, month=T, month_start=D, us=N, abroad=N, expected=N, missing=N),
    "accuracy": dict(country=T, name=T, month=T, month_start=D, months_ahead=I, forecast=N, low=N, high=N, actual=N, miss=N, inside_range=I)}
MEASURES = {                        # Table: {name: (DAX, format)}
    "kpis": {
        "Forecast error": ('CALCULATE(MAX(kpis[value]), kpis[kpi] = "forecast_error")', "0.0%"),
        "Inside range": ('CALCULATE(MAX(kpis[value]), kpis[kpi] = "inside_range")', "0.0%"),
        "Newest month tonnes": ('CALCULATE(MAX(kpis[value]), kpis[kpi] = "cargo")', "#,##0"),
        "Change on last year": ('VAR a = [Newest month tonnes] VAR b = CALCULATE(MAX(kpis[target]), kpis[kpi] = "cargo") RETURN DIVIDE(a - b, b)', "+0.0%;-0.0%"),
        "Plans outside": ('CALCULATE(MAX(kpis[value]), kpis[kpi] = "plans_outside")', "#,##0"),
        "Airports reporting": ('CALCULATE(MAX(kpis[value]), kpis[kpi] = "airports_reporting")', "0.0%"),
        "Late reports": ('CALCULATE(MAX(kpis[value]), kpis[kpi] = "late_reports")', "0.0%"),
        "Updated": ('FORMAT(MAX(kpis[measured_at]), "d mmm yyyy, hh:nn") & " UTC"', None)},
    "accuracy": {
        "Error in selection": ("DIVIDE(SUM(accuracy[miss]), SUM(accuracy[actual]))", "0.0%"),
        "Range hit rate": ("AVERAGE(accuracy[inside_range])", "0.0%")}}
HIDDEN = {"country"}
LINKS = [("timeline", "country"), ("accuracy", "country"), ("airports", "country"), ("both_ends", "country")]
same = lambda *text: str(uuid.uuid5(uuid.NAMESPACE_URL, "commit-clock/" + "/".join(text)))      # The same id every time, so that rebuilding changes nothing.
short = lambda *text: same(*text).replace("-", "")[:20]


def table(name, columns):
    kinds = {T: "type text", N: "type number", I: "Int64.Type", D: "type date", S: "type datetimezone"}
    lines = [f"table {name}", f"\tlineageTag: {same(name)}", ""]
    for m, (dax, form) in MEASURES.get(name, {}).items():
        lines += [f"\tmeasure '{m}' = {dax}"] + ([f"\t\tformatString: {form}"] if form else []) + [f"\t\tlineageTag: {same(name, m)}", ""]
    for c, kind in columns.items():
        lines += [f"\tcolumn {c}", f"\t\tdataType: {'dateTime' if kind == S else kind}"]
        lines += ["\t\tisHidden"] if c in HIDDEN and name != "countries" else []
        lines += {D: ["\t\tformatString: mmm yyyy"], S: ["\t\tformatString: General Date"]}.get(kind, [])
        lines += [f"\t\tlineageTag: {same(name, 'column', c)}", "\t\tsummarizeBy: " + ("sum" if c in ("tonnes_day", "tonnes_exposed", "carried", "forecast", "low", "high", "us", "abroad", "missing") else "none"), f"\t\tsourceColumn: {c}", ""]
    types = ", ".join('{"%s", %s}' % (c, kinds[k]) for c, k in columns.items())
    lines += [f"\tpartition {name} = m", "\t\tmode: import", "\t\tsource =", "\t\t\t\tlet",
              f'\t\t\t\t    Source = Csv.Document(Web.Contents(BaseUrl, [RelativePath = "{name}.csv"]), [Delimiter = ",", Encoding = 65001, QuoteStyle = QuoteStyle.Csv]),',
              "\t\t\t\t    Headed = Table.PromoteHeaders(Source, [PromoteAllScalars = true]),",
              '\t\t\t\t    Blank = Table.ReplaceValue(Headed, "", null, Replacer.ReplaceValue, Table.ColumnNames(Headed)),',
              "\t\t\t\t    Typed = Table.TransformColumnTypes(Blank, {" + types + '}, "en-US")']
    clock = [c for c, k in columns.items() if k == S]
    if clock:                       # Times stay in UTC.
        lines[-1] += ","
        lines += ["\t\t\t\t    Clock = Table.TransformColumns(Typed, {" + ", ".join('{"%s", each if _ = null then null else DateTimeZone.RemoveZone(DateTimeZone.ToUtc(_)), type nullable datetime}' % c for c in clock) + "})"]
    lines += ["\t\t\t\tin", f"\t\t\t\t    {'Clock' if clock else 'Typed'}", ""]
    return "\n".join(lines)


def field(text, kind=None):
    """'table.column', 'table.[Measure]' or, with a kind, a sum or an average of a column."""
    entity, prop = text.split(".", 1)
    source = {"Expression": {"SourceRef": {"Entity": entity}}}
    if prop.startswith("["):
        return {"field": {"Measure": source | {"Property": prop[1:-1]}}, "queryRef": f"{entity}.{prop[1:-1]}", "nativeQueryRef": prop[1:-1]}
    column = {"Column": source | {"Property": prop}}
    if kind is None:
        return {"field": column, "queryRef": text, "nativeQueryRef": prop, **({"active": True})}
    return {"field": {"Aggregation": {"Expression": column, "Function": {"sum": 0, "avg": 1}[kind]}}, "queryRef": f"{kind.title()}({text})", "nativeQueryRef": f"{kind.title()} of {prop}"}


literal = lambda v: {"expr": {"Literal": {"Value": v}}}
color = lambda v: {"solid": {"color": literal(f"'{v}'")}}


def visual(page, name, kind, box, state, title=None, order=None, **objects):
    x, y, w, h = box
    v = {"visualType": kind, "drillFilterOtherVisuals": True}
    if state:
        v["query"] = {"queryState": {role: {"projections": fields} for role, fields in state.items()}}
        if order:
            by, way = order
            v["query"]["sortDefinition"] = {"sort": [{"field": by["field"], "direction": way}], "isDefaultSort": False}
    if objects:
        v["objects"] = objects
    if title:
        v["visualContainerObjects"] = {"title": [{"properties": {"show": literal("true"), "text": literal(f"'{title}'"), "fontColor": color("#10151C"), "bold": literal("true")}}]}
    return short(page, name), {"$schema": SCHEMA + "item/report/definition/visualContainer/2.0.0/schema.json", "name": short(page, name),
                               "position": {"x": x, "y": y, "z": 0, "height": h, "width": w, "tabOrder": 0}, "visual": v}


def heading(page, text, sub):
    run = lambda t, size, bold: {"textRuns": [{"value": t, "textStyle": {"fontSize": size, "color": "#10151C", **({"fontWeight": "bold"} if bold else {})}}]}
    return visual(page, "heading", "textbox", (24, 12, 1232, 76), None, general=[{"properties": {"paragraphs": [run(text, "20pt", True), run(sub, "11pt", False)]}}])


def pages():
    card = lambda p, i, m: visual(p, m, "card", (24 + i * 206, 96, 196, 104), {"Values": [field(f"kpis.[{m}]")]}, labels=[{"properties": {"fontSize": literal("24D"), "color": color("#10151C")}}])
    blue = [{"properties": {"fill": color("#0B57B8")}}]
    one = "Control tower"
    yield one, [heading(one, "Commit Clock: control tower", "Figures refresh from the public central database. Prices and plans are examples, not a company's bookings."),
                *[card(one, i, m) for i, m in enumerate(["Forecast error", "Inside range", "Newest month tonnes", "Change on last year", "Airports reporting", "Late reports"])],
                visual(one, "table", "tableEx", (24, 212, 720, 492), {"Values": [field("kpis." + c) for c in ("name", "value", "target", "status", "note")]}, "Key figures"),
                visual(one, "exposed", "clusteredBarChart", (760, 212, 496, 492), {"Category": [field("countries.name")], "Y": [field("countries.tonnes_day", "sum")]}, "Usual tonnes a day by destination",
                       (field("countries.tonnes_day", "sum"), "Descending"), dataPoint=blue)]
    two = "Country forecast"
    yield two, [heading(two, "Cargo and forecast by country", "Choose a country. The forecast shows a middle and a range meant to hold the real figure 80% of the time."),
                visual(two, "pick", "slicer", (24, 96, 260, 608), {"Values": [field("countries.name")]}, "Country"),
                visual(two, "line", "lineChart", (300, 96, 956, 400), {"Category": [field("timeline.month_start")], "Y": [field("timeline." + c, "sum") for c in ("carried", "forecast", "low", "high")]}, "Tonnes a month",
                       (field("timeline.month_start"), "Ascending")),
                visual(two, "error", "clusteredColumnChart", (300, 508, 640, 196), {"Category": [field("accuracy.months_ahead")], "Y": [field("accuracy.[Error in selection]")]}, "Average error by months ahead", dataPoint=blue),
                visual(two, "hit", "card", (956, 508, 300, 196), {"Values": [field("accuracy.[Range hit rate]")]}, "Months inside the range")]
    four = "Both ends"
    yield four, [heading(four, "Do both ends of the route count the same cargo?", "US figures against what European countries say arrived from the US. A sudden gap points to an airline missing from the US data."),
                 visual(four, "pick", "slicer", (24, 96, 260, 608), {"Values": [field("both_ends.name")]}, "Country"),
                 visual(four, "line", "lineChart", (300, 96, 956, 340), {"Category": [field("both_ends.month_start")], "Y": [field("both_ends.us", "sum"), field("both_ends.abroad", "sum")]}, "Tonnes a month, counted in the US and abroad",
                        (field("both_ends.month_start"), "Ascending")),
                 visual(four, "gap", "clusteredColumnChart", (300, 448, 956, 256), {"Category": [field("both_ends.month")], "Y": [field("both_ends.missing", "sum")]}, "Tonnes missing from the US data", dataPoint=blue)]
    three = "Data arrival"
    yield three, [heading(three, "Is every part of the world reporting?", "Complete to: the time by which 95% of the region's cargo has reported. Late: more than 15 minutes after the event."),
                  visual(three, "regions", "tableEx", (24, 96, 760, 290), {"Values": [field("regions." + c) for c in ("region", "airports", "reporting", "complete_to", "late_share", "average_minutes", "corrected")]}, "World regions"),
                  visual(three, "late", "clusteredBarChart", (800, 96, 456, 290), {"Category": [field("regions.region")], "Y": [field("regions.late_share", "sum")]}, "Share of reports that came late",
                         (field("regions.late_share", "sum"), "Descending"), dataPoint=blue),
                  visual(three, "airports", "tableEx", (24, 398, 1232, 306), {"Values": [field("airports." + c) for c in ("code", "city", "country_name", "region", "status", "risk", "delay", "tonnes_day", "event_at", "arrived_at")]}, "Airports")]


def main():
    shutil.rmtree(OUT, ignore_errors=True)
    model, report = OUT / "CommitClock.SemanticModel", OUT / "CommitClock.Report"

    def save(path, data):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data if isinstance(data, str) else json.dumps(data, indent=2) + "\n", encoding="utf-8", newline="\n")

    platform = lambda kind: {"$schema": SCHEMA + "gitIntegration/platformProperties/2.0.0/schema.json", "metadata": {"type": kind, "displayName": "CommitClock"}, "config": {"version": "2.0", "logicalId": same(kind)}}
    save(OUT / "CommitClock.pbip", {"$schema": SCHEMA + "pbip/pbipProperties/1.0.0/schema.json", "version": "1.0", "artifacts": [{"report": {"path": "CommitClock.Report"}}], "settings": {"enableAutoRecovery": True}})
    save(model / ".platform", platform("SemanticModel"))
    save(model / "definition.pbism", {"$schema": SCHEMA + "item/semanticModel/definitionProperties/1.0.0/schema.json", "version": "4.2", "settings": {}})
    save(model / "definition/database.tmdl", "database\n\tcompatibilityLevel: 1600\n")
    save(model / "definition/model.tmdl", "model Model\n\tculture: en-US\n\tdefaultPowerBIDataSourceVersion: powerBI_V3\n\tsourceQueryCulture: en-US\n\tdataAccessOptions\n\t\tlegacyRedirects\n\t\treturnErrorValuesAsNull\n\n"
         "annotation __PBI_TimeIntelligenceEnabled = 0\n\n" + "".join(f"ref table {t}\n" for t in TABLES))
    save(model / "definition/expressions.tmdl", f'expression BaseUrl = "{BASE}" meta [IsParameterQuery=true, Type="Text", IsParameterQueryRequired=true]\n\tlineageTag: {same("BaseUrl")}\n')
    save(model / "definition/relationships.tmdl", "\n".join(f"relationship {same('link', a, c)}\n\tfromColumn: {a}.{c}\n\ttoColumn: countries.{c}\n" for a, c in LINKS))
    for name, columns in TABLES.items():
        save(model / f"definition/tables/{name}.tmdl", table(name, columns))
    save(report / ".platform", platform("Report"))
    save(report / "definition.pbir", {"$schema": SCHEMA + "item/report/definitionProperties/2.0.0/schema.json", "version": "4.0", "datasetReference": {"byPath": {"path": "../CommitClock.SemanticModel"}}})
    save(report / "definition/version.json", {"$schema": SCHEMA + "item/report/definition/versionMetadata/1.0.0/schema.json", "version": "2.0.0"})
    save(report / "definition/report.json", {"$schema": SCHEMA + "item/report/definition/report/2.0.0/schema.json",
                                             "themeCollection": {"baseTheme": {"name": "CY24SU10", "reportVersionAtImport": "5.61", "type": "SharedResources"}}})
    ids = []
    for title, visuals in pages():
        ids.append(short(title))
        home = report / "definition/pages" / ids[-1]
        save(home / "page.json", {"$schema": SCHEMA + "item/report/definition/page/2.0.0/schema.json", "name": ids[-1], "displayName": title, "displayOption": "FitToPage", "height": 720, "width": 1280})
        for order, (key, data) in enumerate(visuals):
            data["position"] |= {"z": order * 1000, "tabOrder": order * 1000}
            save(home / f"visuals/{key}/visual.json", data)
    save(report / "definition/pages/pages.json", {"$schema": SCHEMA + "item/report/definition/pagesMetadata/1.0.0/schema.json", "pageOrder": ids, "activePageName": ids[0]})
    with zipfile.ZipFile(ZIP, "w", zipfile.ZIP_DEFLATED) as z:
        for path in sorted(p for p in OUT.rglob("*") if p.is_file()):
            z.writestr(zipfile.ZipInfo(str(path.relative_to(OUT)), (2026, 1, 1, 0, 0, 0)), path.read_bytes(), zipfile.ZIP_DEFLATED)
    print(len(ids), "pages,", len(TABLES), "tables")


if __name__ == "__main__":
    main()
