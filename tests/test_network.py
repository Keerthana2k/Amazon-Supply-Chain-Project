import pathlib
import sys

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "pipeline"))
import ai
import model as m
import network as net

LEVELS = np.array(ai.QUANTILES)


def test_plans_inside_their_limits_are_left_alone():
    q = np.repeat((1000 + 400 * (LEVELS - 0.5))[None], 3, axis=0)
    _, _, _, low, high = net.review(np.zeros(3), q, 1.0)
    assert (low < high).all()
    held = np.array([low[0] - 50, (low[0] + high[0]) / 2, high[0] + 50])
    new, pay, gain, *_ = net.review(held, q, 1.0)
    assert np.allclose(new, [low[0], held[1], high[0]])
    assert np.isclose(gain[1], 0) and gain[0] > 0 and gain[2] > 0
    assert np.isclose(pay[2], -50 * (1 - net.FEE))      # Released space is paid back, less the fee.


def test_expected_saving_matches_simulated_demand():
    q = (1000 + 400 * (LEVELS - 0.5))[None]             # Demand spread evenly from 800 to 1,200.
    new, pay, gain, *_ = net.review(np.array([850.0]), q, 1.0)
    d = np.random.default_rng(2).uniform(800, 1200, 200000)
    cost = lambda b: net.LATE * np.maximum(d - b, 0).mean()
    assert abs(gain[0] - (cost(850) - cost(new[0]) - pay[0])) < 1.5


def cubes(Y):
    """Every range is centred on the last month seen, so a jump on one route makes its plans wrong."""
    h = m.LAG + net.FIRST
    return {o: (Y[o][:, None, None] * (0.8 + 0.4 * LEVELS)[None, None]).repeat(h, 1).astype(np.float32) for o in range(len(Y))}


def test_replay_never_uses_unpublished_months():
    Y = np.random.default_rng(4).uniform(90, 110, (60, 12))
    late = Y.copy()
    late[-1] *= 5                                         # The last month is published after the replay's last real decision.
    a, b = net.replay(Y, cubes(Y), test=12), net.replay(late, cubes(late), test=12)
    for key in a[0]:
        assert np.allclose(a[0][key][:-1], b[0][key][:-1])


def test_checking_by_saving_finds_the_route_that_changed():
    Y = np.random.default_rng(5).uniform(99, 101, (60, 40)) * np.r_[20, np.ones(39)]
    Y[45:, 7] *= 6                                       # One small route jumps. The biggest route does not.
    cost, *_ = net.replay(Y, cubes(Y), test=12, shares=(0.0, 0.05, 1.0))
    saved = lambda rule: (cost[rule, 0.0] - cost[rule, 0.05]).sum() / (cost[rule, 0.0] - cost[rule, 1.0]).sum()
    assert saved("value") > 0.8 > saved("random")
