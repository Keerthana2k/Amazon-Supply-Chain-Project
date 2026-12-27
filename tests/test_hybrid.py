import csv
import pathlib
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "pipeline"))
import aftermath
import ai
import drivers
import hybrid
import model as m
import network
from test_model import LastValue


def world(n=90, k=60):
    """Made-up countries with every measure the factor model reads."""
    rng = np.random.default_rng(5)
    index, names = pd.date_range("2010-01-01", periods=n, freq="MS"), [f"C{j:02d}" for j in range(k)]
    size, wave = np.linspace(9000, 300, k), 1 + 0.1 * np.sin(2 * np.pi * np.arange(n) / 12)[:, None]
    make = lambda scale: pd.DataFrame(size * wave * scale * rng.normal(1, 0.08, (n, k)), index, names)
    return dict(tonnes=make(1), space=make(2), freighter_space=make(1.2), imports=make(1.5), airlines=make(0) + 9, biggest_airline=make(0) + 0.4)


def test_hybrid_no_peeking(tmp_path):
    """Changing everything after a month must not change any forecast made in that month, by either model."""
    a = world()
    now, codes = 84, ["C00", "C03"]
    b = {k: v.copy() for k, v in a.items()}
    for v in b.values():
        v.iloc[now + 1:] *= 3
    outside = {m_: [0.01 * i] * len(drivers.NAMES) for i, m_ in enumerate(drivers.shift("2010-01", i) for i in range(110))}
    x, y = (hybrid.quantile_cubes(w, codes, 78, LastValue(), outside, tmp_path)[0] for w in (a, b))
    for name in ("hybrid", "ai", "factors"):
        for h in (4, 9):
            assert np.allclose(x[name][h][78 + h:now + h + 1], y[name][h][78 + h:now + h + 1], rtol=1e-5)
            assert not np.allclose(x[name][h][now + h + 1:], y[name][h][now + h + 1:], rtol=1e-3)
    assert np.allclose(x["hybrid"][6][78 + 6:], (x["ai"][6][78 + 6:] + x["factors"][6][78 + 6:]) / 2)
    assert (np.diff(x["hybrid"][6][78 + 6:], axis=-1) >= -1e-6).all()


def test_every_factor_is_in_one_group():
    assert len(hybrid.FACTORS) == len(set(hybrid.FACTORS))
    assert set(drivers.NAMES) <= set(hybrid.FACTORS)


def test_drivers_are_written_once(tmp_path):
    """A saved month stays as it was, even if the source later changes its figures."""
    path = tmp_path / "drivers.csv"
    path.write_text("month," + ",".join(drivers.NAMES) + "\n")
    source = lambda level: lambda series: {drivers.shift("2023-01", i): level + i for i in range(48)}
    assert drivers.add("2026-05", path, source(100))
    before = path.read_text()
    assert not drivers.add("2026-05", path, source(900))
    assert path.read_text() == before
    fuel = drivers.read(path)["2026-05"][0]
    assert np.isclose(fuel, np.log(139 / 136), atol=1e-4)          # April against January: this month's own figure is not known yet.


def test_drivers_file_has_no_gaps():
    with open(drivers.FILE) as f:
        months = [r["month"] for r in csv.DictReader(f)]
    assert months == [drivers.shift(months[0], i) for i in range(len(months))]


def test_airports_add_up_to_the_country():
    rng, lead, Q = np.random.default_rng(2), 5, len(ai.QUANTILES)
    country = np.array(["DE", "DE", "JP"])
    cubes = {10: np.sort(rng.uniform(50, 150, (3, 9, Q)), axis=2)}
    whole = {h: np.full((30, Q), 260.0) for h in range(1, 10)}
    out = network.add_up({10: cubes[10].copy()}, country, {"DE": whole})
    middle = int(np.argmin(np.abs(np.array(ai.QUANTILES) - 0.5)))
    assert np.isclose(out[10][:2, lead - 1, middle].sum(), 260)
    assert np.allclose(out[10][2], cubes[10][2])                   # A country without its own forecast is left alone.


def test_a_perfect_forecast_leaves_nothing_to_win_back():
    Y = world(80, 3)["tonnes"].values
    sure = {h: np.concatenate([Y, np.zeros((h, 3))])[..., None] * np.ones(len(ai.QUANTILES)) for h in range(1, 10)}
    rows = aftermath.recovery(Y, sure)
    assert np.allclose(rows[..., 1:], 0, atol=1e-6)
    assert np.allclose(aftermath.misses(Y, sure), 0)
