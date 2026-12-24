"""Does picking plans by expected saving also work on earlier months? Tests October 2020 to September 2023.

This also forecasts every route from 36 more past months, which takes several minutes the first time.
Run after pipeline/run_model.py: python analysis/network_earlier.py
"""
import pathlib
import sys

import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "pipeline"))
import model as m
import network
import run_model

Y, wide = network.routes(run_model.load())
Y = Y[:len(Y) - m.TEST]
n = len(Y)
cubes = network.forecasts(Y, wide.columns.get_level_values(0).values, range(n - m.TEST - m.LAG - network.FIRST - 1, n))
cost, volume, seen, promised, _ = network.replay(Y, cubes)
none, full = cost["value", 0.0], cost["value", 1.0]
print(wide.index[n - m.TEST].date(), "to", wide.index[n - 1].date(), "saving from changing every plan worth it", network.span(none - full, none))
print("promised", round(promised), "saved", round((none - cost["value", 0.01]).sum()))
for rule in network.RULES:
    print(rule, {s: network.span(none - cost[rule, s], none - full) for s in network.SHARES})
