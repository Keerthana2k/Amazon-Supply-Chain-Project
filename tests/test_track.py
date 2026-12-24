import pathlib
import shutil
import subprocess
import sys

import numpy as np
import pytest

sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "pipeline"))
import model as m


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
def test_container_simulation():
    run = subprocess.run(["node", str(pathlib.Path(__file__).with_name("track.mjs"))], capture_output=True, text=True)
    assert run.returncode == 0, run.stderr


def test_fresh_data_is_scored_on_the_same_months():
    """If newer data gives a perfect range and older data does not, the whole cost is saved."""
    n, levels = 60, [0.1, 0.5, 0.9]
    Y = np.random.default_rng(1).uniform(80, 120, (n, 2))
    cubes = {h: np.full((n + h, 2, 3), 100.0) for h in range(1, 10)}
    cubes[2][:n] = Y[..., None]                       # One month ahead with last month known.
    rows = {(r["lead"], r["premium"]): r for r in m.value_of_fresh_data(Y, cubes, levels, test=12)}
    assert np.isclose(rows[1, 1.3]["fresh"], 0) and np.isclose(rows[1, 1.3]["saving"][0], 1)
    assert np.isclose(rows[2, 1.3]["fresh"], rows[2, 1.3]["late"])
