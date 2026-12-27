"""Does picking plans by expected saving also work on earlier months? Tests October 2020 to September 2023.

This also forecasts every route from 36 more past months, which takes several minutes the first time.
Run after pipeline/run_model.py: python analysis/network_earlier.py
"""
import pathlib
import sys

import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "pipeline"))
import ai
import hybrid
import model as m
import network
import run_model

db = run_model.load()
Y, wide = network.routes(db)
country = wide.columns.get_level_values(0).values
Y = Y[:len(Y) - m.TEST]
n, pipeline = len(Y), ai.load()
start = m.TEST + m.LAG + network.FIRST + 1
cubes = network.forecasts(Y, country, range(n - start, n), pipeline=pipeline)
panel = {k: v.iloc[:len(v) - m.TEST] for k, v in hybrid.panel(db).items()}
codes = list(hybrid.panel(db)["tonnes"].iloc[-12:].mean().sort_values(ascending=False).index[:run_model.LANES])
long = len(panel["tonnes"])
lanes = hybrid.quantile_cubes(panel, codes, long - start, pipeline)[0]["hybrid"]
cubes = network.add_up(cubes, country, {c: {h: q[:, j] for h, q in lanes.items()} for j, c in enumerate(codes)}, long - n)
cost, volume, seen, promised, _ = network.replay(Y, cubes)
none, full = cost["value", 0.0], cost["value", 1.0]
print(wide.index[n - m.TEST].date(), "to", wide.index[n - 1].date(), "saving from changing every plan worth it", network.span(none - full, none))
print("promised", round(promised), "saved", round((none - cost["value", 0.01]).sum()))
for rule in network.RULES:
    print(rule, {s: network.span(none - cost[rule, s], none - full) for s in network.SHARES})
