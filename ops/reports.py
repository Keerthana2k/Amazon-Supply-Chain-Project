"""Write the reports: a daily brief, the monthly review, a one-page memo and files for other tools.

Reads only the saved results in site/data, so it takes a second and can run with every live refresh.
    python ops/reports.py
"""
import csv
import datetime as dt
import html
import json
import pathlib

SITE = pathlib.Path(__file__).parents[1] / "site"
OUT = SITE / "reports"
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
LAG, FEE, FIRST = 3, 0.10, 6
INK, SOFT, BLUE, BAND, LINE, CALL = "#10151c", "#545c66", "#0b57b8", "#bcd3ee", "#d5d8da", "#c4007a"
STYLE = f"""@font-face{{font-family:B612;src:url(../vendor/b612-400.woff2)}}@font-face{{font-family:B612;src:url(../vendor/b612-700.woff2);font-weight:700}}
*{{box-sizing:border-box}}body{{margin:0;background:#fff;color:{INK};font:15px/1.5 B612,system-ui,sans-serif}}main{{max-width:940px;margin:auto;padding:36px 20px 60px}}
h1{{font-size:28px;line-height:1.15;margin:0 0 6px}}h2{{font-size:18px;margin:28px 0 6px}}h3{{font-size:15.5px;margin:0 0 2px}}p{{margin:0 0 10px;max-width:75ch}}.soft{{color:{SOFT}}}.small{{font-size:13px}}a{{color:{BLUE}}}
table{{border-collapse:collapse;width:100%;font-size:14px;font-variant-numeric:tabular-nums}}th,td{{text-align:right;padding:6px 10px 6px 0;border-top:1px solid {LINE}}}th{{font-weight:400;color:{SOFT}}}th:first-child,td:first-child,.t{{text-align:left}}
.charts{{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:26px 36px;margin:18px 0}}.charts section{{break-inside:avoid;border-top:1px solid {INK};padding-top:8px}}svg{{display:block;width:100%;height:auto}}svg text{{font:11px B612,sans-serif;fill:{SOFT}}}
.odd{{color:{CALL};font-weight:700}}li{{margin-bottom:8px}}nav{{display:flex;gap:18px;margin-bottom:26px;font-size:14px}}@media(max-width:640px){{.charts{{grid-template-columns:1fr}}main{{overflow-x:auto}}}}@media print{{nav{{display:none}}main{{padding:0;max-width:none}}body{{font-size:10.5pt}}}}"""

esc = html.escape
num = lambda v: f"{v:,.0f}"
pct = lambda v, d=0: f"{v * 100:.{d}f}%"
mon = lambda m: f"{MONTHS[int(m[5:]) - 1]} {m[:4]}"
the = lambda n: "the " + n if n.startswith(("United", "Netherlands")) else n
count = lambda n, word: f"{num(n)} {word}{'' if n == 1 else 's'}"


def add(m, k):
    y, i = divmod(int(m[:4]) * 12 + int(m[5:]) - 1 + k, 12)
    return f"{y}-{i + 1:02d}"


def words(items):
    items = list(items)
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1] if items else ""


def load():
    read = lambda f: json.loads((SITE / "data" / f"{f}.json").read_text())
    return {k: read(k) for k in ("model", "network", "plans", "desk", "causes", "live")}


def regret(booked, actual, late):
    return booked + late * max(0, actual - booked) - actual


def limits(v):
    """The highest value that is still normal month-to-month noise: the average plus 2.66 times the average move."""
    mid = sum(v) / len(v)
    return mid, mid + 2.66 * sum(abs(a - b) for a, b in zip(v[1:], v)) / (len(v) - 1)


def measures(D, lead="3"):
    """Network-wide figures for each of the 36 test months."""
    A, late = D["desk"]["accuracy"], D["desk"]["late"]
    L, Y = A["leads"][lead], A["actual"]
    each = lambda f: [f(t, y) for t, y in enumerate(Y)]
    lanes = range(len(Y[0]))
    return dict(months=A["months"], tonnes=[sum(y) for y in Y], error=each(lambda t, y: sum(abs(L["middle"][t][j] - y[j]) for j in lanes) / sum(y)),
                simple=each(lambda t, y: sum(abs(L["average"][t][j] - y[j]) for j in lanes) / sum(y)),
                lean=each(lambda t, y: sum(L["middle"][t][j] - y[j] for j in lanes) / sum(y)),
                inside=each(lambda t, y: sum(L["low"][t][j] <= y[j] <= L["high"][t][j] for j in lanes) / len(y)),
                cost=each(lambda t, y: sum(regret(L["book"][t][j], y[j], late) for j in lanes) / sum(y)),
                cost_simple=each(lambda t, y: sum(regret(L["average"][t][j], y[j], late) for j in lanes) / sum(y)))


def worst_lanes(D, t, lead="3"):
    """Lanes outside their range in month t, the costliest first, with the cause found for each."""
    A, late = D["desk"]["accuracy"], D["desk"]["late"]
    L, y, out = A["leads"][lead], A["actual"][t], []
    for j, l in enumerate(D["desk"]["lanes"]):
        if not L["low"][t][j] <= y[j] <= L["high"][t][j]:
            out.append((regret(L["book"][t][j], y[j], late), l["name"], y[j] - L["middle"][t][j], D["causes"][l["code"]][t]["why"]))
    return sorted(out, reverse=True)


def chart(months, values, show, last_year=None, top=None, floor=0.0):
    """The last 12 months, with the year before as a thin line and the normal limit as a band."""
    n, W, H = 12, 440, 150
    v, old, ms = values[-n:], (values[-2 * n:-n] if last_year is None else last_year), months[-n:]
    hi = max([*v, *old, top or 0]) * 1.12
    x, y = lambda i: 14 + i / (n - 1) * (W - 60), lambda a: H - 22 - (a - floor) / (hi - floor) * (H - 40)
    path = lambda s: "M" + "L".join(f"{x(i):.1f} {y(a):.1f}" for i, a in enumerate(s))
    out = [f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="Last twelve months, newest {show(v[-1])}">']
    if top:
        out.append(f'<rect x="8" y="{y(top):.1f}" width="{W - 50}" height="{H - 22 - y(top):.1f}" fill="{BAND}" opacity=".35"/>')
    out.append(f'<line x1="8" x2="{W - 42}" y1="{H - 22}" y2="{H - 22}" stroke="{LINE}"/><path d="{path(old)}" fill="none" stroke="#9aa2ab" stroke-width="1.5" stroke-dasharray="4 3"/><path d="{path(v)}" fill="none" stroke="{BLUE}" stroke-width="2.5"/>')
    odd = top and v[-1] > top
    out.append(f'<circle cx="{x(n - 1)}" cy="{y(v[-1]):.1f}" r="4.5" fill="{CALL if odd else BLUE}"/><text x="{x(n - 1) + 9}" y="{y(v[-1]) + 4:.1f}" style="font-weight:700;fill:{INK}">{show(v[-1])}</text>')
    out += [f'<text x="{x(i):.1f}" y="{H - 6}" text-anchor="middle">{MONTHS[int(m[5:]) - 1]}</text>' for i, m in enumerate(ms) if i % 2 == (n - 1) % 2]
    return "".join(out) + "</svg>"


def page(title, body):
    return f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>{esc(title)}</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>{STYLE}</style></head><body><main>
<nav><a href="../desk.html#reports">Operations desk</a><a href="javascript:print()">Print or save as PDF</a></nav>{body}
<p class="small soft" style="margin-top:28px">US DOT cargo data for all airlines, not any one company's volumes. Written automatically by Commit Clock, an independent project not affiliated with Amazon.</p></main></body></html>"""


def picks(D, n=5):
    N = D["network"]
    out = []
    for x in N["inbox"][:n]:
        city = N["places"].get(x["airport"], [0, 0, x["airport"]])[2]
        out.append((f"{city} to {the(D['names'].get(x['country'], x['country']))}, {mon(x['month'])}", "Book" if x["new"] > x["held"] else "Release", abs(x["new"] - x["held"]), x["saves"], x["quiet"]))
    return out


def flagged(D):
    """Checks that did not pass for the newest month, in words."""
    say = dict(missing_airlines="Airlines that usually carry {} a month did not file", legs_as_trips="{} were probably counted as exports by mistake", network_swing="The total moved {} against last year",
               country_jumps="{} moved by more than 40%", repeated_rows="{} were counted twice", overfull_flights="Flights carried {} more than they can lift", unknown_airports="{} left from unknown airports")
    out = []
    for c in D["desk"]["checks"]["checks"]:
        state, v, who = c["rows"][-1]
        if state != "ok":
            v = f"{v:+.1%}" if c["unit"] == "share" else count(v, "country").replace("countrys", "countries") if c["unit"] == "count" else f"{num(v)} tonnes"
            who = [D["names"].get(w, w) if c["id"] == "country_jumps" else w for w in who]
            out.append((say[c["id"]].format(v) + (f" ({words(who[:4])})" if who else ""), c["effect"]))
    return out


def live_trouble(D, now):
    V = D["live"]
    if (now - dt.datetime.fromisoformat(V["checked"])).total_seconds() > 12 * 3600:
        return None
    lanes = sorted(((v["active"], c) for c, v in V["lanes"].items() if v["active"] > 0), reverse=True)
    return dict(tonnes=sum(a for a, _ in lanes), lanes=[D["names"].get(c, c) for _, c in lanes[:3]], airports=[f"{a} ({v['now']})" for a, v in V["airports"].items() if v["now"]],
                ahead=sum(v["ahead"] for v in V["lanes"].values()))


def daily(D, now):
    N, T, M = D["network"], live_trouble(D, now), measures(D)
    top = N["inbox"][:round(0.01 * N["reviewed"])]
    _, limit = limits(M["error"])
    lines = []
    if T is None:
        lines.append(("Airports", "The live airport and weather feed is more than 12 hours old, so check delays by hand."))
    elif T["tonnes"]:
        lines.append(("Airports", f"About {num(T['tonnes'])} tonnes a day load at airports with delays now, mostly for {words(the(n) for n in T['lanes'])}. Delayed: {words(T['airports'][:4])}."))
    else:
        lines.append(("Airports", f"No delays at the airports that matter. About {num(T['ahead'])} tonnes a day load where bad weather is forecast in the next 24 hours." if T["ahead"] else "No delays, and no bad weather forecast in the next 24 hours."))
    lines.append(("Plans", f"{len(top)} of {num(N['reviewed'])} open plans need a person. Changing them should save about {num(sum(x['saves'] for x in top))} tonnes of space."))
    e = M["error"][-1]
    lines.append(("Accuracy", f"{mon(M['months'][-1])} missed by {pct(e, 1)}. " + ("That is above the normal limit, so it needs an explanation." if e > limit else "That is normal, so there is nothing to explain.")))
    bad = flagged(D)
    lines.append(("Data", " ".join(f"{a}. {b}" for a, b in bad) if bad else "Every check passed for the newest month."))
    first = picks(D)
    day = f"{now:%A}, {now:%B} {now.day}, {now.year}"
    body = f"<h1>Daily brief, {day}</h1><p class='soft'>Cargo data through {mon(N['data_through'])}. Written {now:%H:%M} UTC.</p>"
    body += "".join(f"<h2>{k}</h2><p>{esc(v)}</p>" for k, v in lines[:2])
    body += "<table><tr><th>Start with</th><th>Do this</th><th>Saves about</th></tr>" + "".join(f"<tr><td>{esc(a)}{' <span class=odd>Check first: ' + esc(words(q)) + ' stopped reporting</span>' if q else ''}</td><td>{b} {num(c)} t</td><td>{num(s)} t</td></tr>" for a, b, c, s, q in first) + "</table>"
    body += "".join(f"<h2>{k}</h2><p>{esc(v)}</p>" for k, v in lines[2:])
    note = [f"Commit Clock daily brief, {day}", ""] + [f"{k}: {v}" for k, v in lines] + ["", "Start with:"] + [f"- {a}: {b.lower()} {num(c)} t, saves about {num(s)} t" for a, b, c, s, _ in first]
    return page(f"Daily brief, {day}", body), "\n".join(note) + "\n"


def review(D):
    """Numbered charts in a fixed order. Each one says that it is normal, or says what is unusual and why."""
    K, M = D["desk"], measures(D)
    ms, t = M["months"], len(M["months"]) - 1
    total, tm = K["total"], K["total_months"]
    now, before = total[-1], total[-13]
    worst = worst_lanes(D, t)
    spaces = [[sum(s[k][i] for s in K["space"].values()) for i in range(36)] for k in ("used", "freighter")]
    fill = [a / b for a, b in zip(*spaces)]
    checks = {c["id"]: c for c in K["checks"]["checks"]}
    missing = [abs(r[1]) for r in checks["missing_airlines"]["rows"]]
    charts = []

    def put(title, text, months, values, show, odd=False, **kw):
        charts.append(f"<section><h3>{len(charts) + 1}. {title}</h3><p class='small{' odd' if odd else ' soft'}'>{esc(text)}</p>{chart(months, values, show, **kw)}</section>")

    def judged(values, show, good, bad):
        _, top = limits(values)
        over = values[-1] > top
        return (bad if over else good) + f" The normal limit is {show(top)}.", over, top

    flaw = [o for o in K["overstated"] if o["month"] in tm[-24:]]
    put("Air cargo exported, tonnes", f"{pct(abs(now / before - 1), 1)} {'above' if now > before else 'below'} {mon(tm[-13])}." + (f" {words(sorted({mon(o['month']) for o in flaw}, key=lambda m: (m[4:], MONTHS.index(m[:3]))))} look about {num(sum(o['tonnes'] for o in flaw) / len({o['month'] for o in flaw}))} tonnes too high, from {flaw[0]['airline']}'s reports." if flaw else ""), tm, total, lambda v: f"{v / 1000:.0f}k")
    p1 = lambda v: pct(v, 1)
    text, odd, top = judged(M["error"], p1, "Normal.", "Unusual. " + (f"The largest miss was {worst[0][1]}. {worst[0][3]}" if worst else "No single lane explains it."))
    put("Average forecast error, 3 months ahead", text, ms, M["error"], p1, odd, top=top)
    text, odd, top = judged(M["cost"], p1, "Normal.", "Unusual. See the lanes below.")
    put("Avoidable cost, share of cargo", text + f" Booking the simple average would have cost {p1(M['cost_simple'][-1])}.", ms, M["cost"], p1, odd, top=top)
    year = sum(M["inside"][-12:]) / 12
    put("Lanes that landed inside their range", f"{pct(year)} over the last 12 months. The target is 80%.", ms, M["inside"], pct, year < 0.7)
    put("How full freighters flew", f"{pct(fill[-1])}, against {pct(fill[-13])} a year earlier. By weight.", K["space_months"], fill, pct)
    put("Cargo missing from the reports, tonnes", f"{num(missing[-1])} tonnes a month usually come from airlines that did not file" + (f": {words(checks['missing_airlines']['rows'][-1][2][:4])}." if missing[-1] else "."), K["checks"]["months"], missing, lambda v: f"{v / 1000:.0f}k", checks["missing_airlines"]["rows"][-1][0] == "problem")
    body = f"<h1>Business review, {mon(ms[-1])}</h1><p class='soft'>Six charts in the same order every month. The blue line is the last 12 months and the dashed line is the year before. A shaded band shows normal noise. Skip what is normal.</p><div class='charts'>{''.join(charts)}</div>"
    body += f"<h2>Lanes outside their range in {mon(ms[-1])}</h2>" + ("<table><tr><th>Lane</th><th>Against forecast</th><th class='t'>What the data shows</th></tr>" + "".join(f"<tr><td>{esc(n)}</td><td>{'+' if g > 0 else '−'}{num(abs(g))} t</td><td class='t'>{esc(w)}</td></tr>" for _, n, g, w in worst) + "</table>" if worst else "<p>None.</p>")
    signs = [(s, [D["names"].get(c, c) for c in s["lanes"]]) for s in K["risks"]["signs"] if s["works"] and s["lanes"]]
    body += "<h2>Risks</h2>" + ("<ul>" + "".join(f"<li><b>{esc(words(n))}.</b> {esc(s['name'])}. Lanes with this sign missed {pct(s['test'][0])} of the time in the test, against a usual {pct(K['risks']['usual']['test'])}.</li>" for s, n in signs) + "</ul>" if signs else "<p>No lane shows a proven warning sign.</p>")
    body += "<h2>Data to fix</h2><ul>" + "".join(f"<li>{esc(a)}. {esc(b)}</li>" for a, b in flagged(D)) + "</ul>"
    return page(f"Business review, {mon(ms[-1])}", body)


def memo(D):
    """One page of prose for senior leaders: the decision, why, what could go wrong and what is not known."""
    K, N, M = D["desk"], D["network"], measures(D)
    rows, buy, free = D["plans"]["rows"], 0.0, 0.0
    for _, _, held, _, _, low, high, _ in rows:
        buy, free = buy + max(0, low - held), free + max(0, held - high)
    top = N["inbox"][:round(0.01 * N["reviewed"])]
    share = sum(x["saves"] for x in top) / N["all_saves"]
    months = [add(N["data_through"], LAG + k) for k in (1, 5)]
    year = lambda k: sum(a * b for a, b in zip(M[k][-12:], M["tonnes"][-12:])) / sum(M["tonnes"][-12:])
    err, simple, cost = year("error"), year("simple"), 1 - year("cost") / year("cost_simple")
    first, bad, keep = picks(D, 3), flagged(D), N["replay"]["kept"]["value"][1]
    signs = [s for s in K["risks"]["signs"] if s["works"] and s["lanes"]]
    flaw = K["overstated"]
    body = f"""<h1>Export space plan, {mon(months[0])} to {mon(months[1])}</h1><p class="soft">For senior leaders. Cargo data through {mon(N['data_through'])}.</p>
<h2>Decision</h2><p>Change {len(top)} of the {num(N['reviewed'])} open space plans this month, and leave the rest alone. These {len(top)} should save about {num(sum(x['saves'] for x in top))} tonnes of space, which is {pct(share)} of what changing every plan would save. The largest are {esc(words(f'{a} ({b.lower()} {num(c)} tonnes)' for a, b, c, _, _ in first))}.</p>
<h2>Why now</h2><p>New data moved the forecast. Across the whole network, plans are {num(buy)} tonnes short of their safe zones on some routes and {num(free)} tonnes above them on others. Most of those gaps are too small to be worth a person's time. In a test on 36 past months, checking only 1% of plans, picked this way, kept {pct(keep[0])} of the saving ({pct(keep[1])} to {pct(keep[2])}). In the three years before that it kept 54%.</p>
<h2>How far to trust the forecast</h2><p>Over the last 12 months, forecasts made three months ahead missed by {pct(err, 1)} per lane, {f'against {pct(simple, 1)} for a simple average' if err < simple else f'no better than a simple average ({pct(simple, 1)})'}. The larger gain is in cost: bookings made from the forecast's range cost {pct(abs(cost))} {'less' if cost > 0 else 'more'} than booking the simple average, with late space 30% dearer.</p>
<h2>What could go wrong</h2><p>{(esc(words(D['names'].get(c, c) for c in signs[0]['lanes'])) + ' each rely on one US airport for at least half of their cargo. Lanes like these missed their range ' + pct(signs[0]['test'][0]) + ' of the time in the test, against a usual ' + pct(K['risks']['usual']['test']) + '. Each needs an agreed backup airport.') if signs and signs[0]['id'] == 'one_airport' else 'No lane shows a warning sign that has worked before.'}{(' In the newest data, ' + esc(' '.join(a + '. ' + b for a, b in bad[:1]))) if bad else ''}</p>
<h2>What we do not know</h2><p>The figures cover all airlines, not our own cargo, and they record what flew, not what found no space. Prices are assumptions: late space 30% dearer, and 10% lost on released space.{f" {esc(flaw[0]['airline'])}'s reports for {words(dict.fromkeys(mon(o['month']) for o in flaw))} also look about {num(sum(o['tonnes'] for o in flaw) / len(flaw))} tonnes a month too high. Nobody has confirmed this yet, so treat last year's peak with care." if flaw else ''}</p>"""
    return page(f"Export space plan, {mon(months[0])}", body)


def tables(D):
    """Plain files for a spreadsheet or a dashboard tool, one row per fact."""
    K, N, P = D["desk"], D["network"], D["plans"]
    A, codes = K["accuracy"], K["lanes"]
    with open(OUT / "accuracy.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["country_code", "country", "month", "months_ahead", "forecast", "low", "high", "booked", "simple_average", "actual", "inside_range"])
        for lead, L in A["leads"].items():
            for t, m in enumerate(A["months"]):
                for j, l in enumerate(codes):
                    y = A["actual"][t][j]
                    w.writerow([l["code"], l["name"], m, lead, L["middle"][t][j], L["low"][t][j], L["high"][t][j], L["book"][t][j], L["average"][t][j], y, int(L["low"][t][j] <= y <= L["high"][t][j])])
    routes = [*N["routes"], *P["extra"]]
    with open(OUT / "plans.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["airport", "country_code", "country", "month", "months_ahead", "planned", "safe_from", "safe_to", "change", "expected_saving"])
        for r, lead, held, _, _, low, high, gain in P["rows"]:
            a, c = routes[r][:2]
            w.writerow([a, c, D["names"].get(c, c), add(N["data_through"], LAG + lead), lead, held, low, high, round(min(max(held, low), high) - held, 1), gain])


def main():
    D = load()
    D["names"] = D["desk"]["names"]
    OUT.mkdir(exist_ok=True)
    now = dt.datetime.now(dt.timezone.utc)
    through = D["desk"]["accuracy"]["months"][-1]
    brief, note = daily(D, now)
    (OUT / "daily-brief.html").write_text(brief, encoding="utf-8")
    (OUT / "daily-brief.txt").write_text(note, encoding="utf-8")
    (OUT / f"review-{through}.html").write_text(review(D), encoding="utf-8")
    (OUT / f"memo-{through}.html").write_text(memo(D), encoding="utf-8")
    tables(D)
    old = sorted((p for p in OUT.glob("*-20??-??.html") if through not in p.name), reverse=True)
    label = dict(review="Business review", memo="Space plan memo")
    (OUT / "index.json").write_text(json.dumps(dict(
        built=now.isoformat(timespec="seconds"),
        reports=[dict(name="Daily brief", file="reports/daily-brief.html", about="What needs attention this morning, and which plans to change first", reader="Planners", when="With every live refresh"),
                 dict(name="Business review", file=f"reports/review-{through}.html", about="Six charts in a fixed order. Normal months are skipped, unusual ones come with a cause", reader="The review meeting", when="When new cargo data arrives"),
                 dict(name="Space plan memo", file=f"reports/memo-{through}.html", about="One page: the decision, why now, what could go wrong, and what is not known", reader="Senior leaders", when="When new cargo data arrives"),
                 dict(name="Excel workbook", file="commit-clock.xlsx", about="Every open plan with live formulas, lookups and a pivot table", reader="Analysts", when="When new cargo data arrives"),
                 dict(name="Accuracy table", file="reports/accuracy.csv", about="Every forecast and actual in the test, ready for a dashboard tool", reader="Data teams", when="When new cargo data arrives"),
                 dict(name="Plans table", file="reports/plans.csv", about="Every open plan with its safe zone and suggested change", reader="Data teams", when="When new cargo data arrives")],
        archive=[dict(name=f"{label[p.stem[:-8]]}, {mon(p.stem[-7:])}", file=f"reports/{p.name}") for p in old if p.stem[:-8] in label]), indent=1))
    print("reports", through)


if __name__ == "__main__":
    main()
