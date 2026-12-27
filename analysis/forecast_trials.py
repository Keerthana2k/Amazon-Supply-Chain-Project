"""How the forecast was chosen: every version is scored on the practice months, October 2020 to September 2023.

The test months are cut off before anything else happens, so nothing here can see them.
Run after pipeline/run_model.py: python analysis/forecast_trials.py
Add --tune to also fine-tune Chronos-2 on the cargo data. That takes about half an hour without a graphics card.
Add --newer to try Chronos-3 in place of Chronos-2. Its training data lists the source of our cargo data up to January 2025, so its
results here may be flattered.

Cost is avoidable cost as a share of cargo, averaged over four late prices and one to six months ahead.
"""
import pathlib
import sys

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "pipeline"))
import ai
import hybrid
import model as m
import run_model

PRICES = (1.2, 1.3, 1.5, 2.0)


def tune(pipeline, Y, steps=100, rate=1e-5):
    """Chronos-2 trained further on the cargo of 78 countries, in random mixes of 32 or 48, before the practice months."""
    import torch
    draw = np.random.default_rng(1)
    mixes = [np.arange(48) if i % 4 == 0 else draw.choice(Y.shape[1], 32 if i % 2 == 0 else 48, replace=False) for i in range(64)]
    tuned = pipeline.fit([torch.tensor(Y[:, s].T, dtype=torch.float32) for s in mixes], prediction_length=hybrid.AHEAD, finetune_mode="full",
                         learning_rate=rate, num_steps=steps, batch_size=96, context_length=256, min_past=48, output_dir="work/tuned", seed=1)
    tuned.model.eval()                                      # fit() leaves the model in training mode, which spoils its forecasts.
    return tuned


def main():
    db, pipeline = run_model.load(), ai.load()
    full = hybrid.panel(db)
    codes = list(full["tonnes"].iloc[-12:].mean().sort_values(ascending=False).index[:run_model.LANES])
    wide = {k: v.iloc[:-m.TEST] for k, v in full.items()}
    Y, months = wide["tonnes"][codes].values, wide["tonnes"].index
    n = len(Y)
    practice, start = np.arange(n - 36, n), n - 36 - hybrid.AHEAD
    print("practice months", months[practice[0]].date(), "to", months[practice[-1]].date())

    def show(name, cubes, base=None):
        cost = np.array([[m.regret(m.booking(cubes[lead + m.LAG][practice], ai.QUANTILES, p), Y[practice], p).sum()
                          for lead in m.LEADS] for p in PRICES]) / Y[practice].sum()
        inside = np.mean([((Y[practice] >= q[..., 1]) & (Y[practice] <= q[..., 17])).mean() for q in (cubes[lead + m.LAG][practice] for lead in m.LEADS)])
        print(f"{name:44s} cost {cost.mean():.2%}  against the first version {(cost / (cost if base is None else base)).mean() - 1:+6.1%}  80% range held {inside:.0%}", flush=True)
        return cost

    skip = months.get_loc(run_model.OLD_START)
    old = ai.quantile_cubes(Y[skip:], hybrid.AHEAD, start - skip, pipeline)
    first = show("First version: AI, 18 lanes from 2016", {h: np.concatenate([np.full((skip, *q.shape[1:]), np.nan), q]) for h, q in old.items()})
    ours = hybrid.quantile_cubes(wide, codes, start, pipeline)[0]
    show("AI, 48 countries from 2004", ours["ai"], first)
    show("Factor model alone", ours["factors"], first)
    show("Half and half (chosen)", ours["hybrid"], first)
    for group, names in hybrid.GROUPS.items():
        if group != "Its own pattern":
            show(f"  chosen, without {group.lower()}", hybrid.quantile_cubes(wide, codes, start, pipeline, without=names)[0]["hybrid"], first)
    Z = wide["tonnes"][hybrid.order(wide, codes)].values

    def other(model, folder):
        said = hybrid.backcasts(Z[:, :hybrid.READ], start, model, folder=folder)
        return {h: np.concatenate([np.full((h, *said[:, :, 0].shape[1:]), np.nan), said[:, :, h - 1]])[:, :len(codes)] for h in range(1, hybrid.AHEAD + 1)}

    if "--tune" in sys.argv:
        show("AI, 48 countries, fine-tuned", other(tune(pipeline, Z[:n - 36]), "work/tuned/said"), first)
    if "--newer" in sys.argv:
        from chronos import Chronos3Pipeline
        for size in ("mini", "small"):
            newer = other(Chronos3Pipeline.from_pretrained(f"amazon/chronos-3-{size}", device_map="cpu"), f"work/newer/{size}")
            show(f"Chronos-3 {size}, 48 countries", newer, first)
            show("  averaged with the factor model", {h: (q + ours["factors"][h]) / 2 for h, q in newer.items()}, first)


if __name__ == "__main__":
    main()
