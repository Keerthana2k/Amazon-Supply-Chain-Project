"""Chronos-2, Amazon's open forecasting model, run on our own computer.

It reads the history of all lanes together and returns a full range for each month ahead,
not one number. We use the published weights as they are. Nothing is trained on this data.
"""
import json
import pathlib

import numpy as np
import requests

SOURCE = "https://autogluon.s3.amazonaws.com/chronos-2/"
QUANTILES = [round(q, 2) for q in np.arange(0.05, 0.96, 0.05)]


def load(folder="work/chronos-2"):
    import torch
    from chronos import BaseChronosPipeline
    folder = pathlib.Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    for name in ("config.json", "model.safetensors"):
        path = folder / name
        if path.exists():
            continue
        part = folder / (name + ".part")
        with requests.get(SOURCE + name, stream=True, timeout=60) as reply:
            reply.raise_for_status()
            with open(part, "wb") as out:
                for block in reply.iter_content(1 << 20):
                    out.write(block)
        part.rename(path)
    json.loads((folder / "config.json").read_text())
    return BaseChronosPipeline.from_pretrained(folder, device_map="cpu", dtype=torch.float32)


def quantile_cubes(Y, horizon, first, pipeline):
    """{h: array (N+h, lanes, quantiles)}, aligned with model.forecast_cube.

    The row for target t uses only months up to t-h, so nothing from the future leaks in.
    """
    import torch
    n, k = Y.shape
    origins = range(first, n)
    contexts = [torch.tensor(Y[:o + 1].T, dtype=torch.float32) for o in origins]
    out, _ = pipeline.predict_quantiles(contexts, prediction_length=horizon, quantile_levels=QUANTILES, batch_size=256)
    cubes = {h: np.full((n + h, k, len(QUANTILES)), np.nan) for h in range(1, horizon + 1)}
    for o, q in zip(origins, out):
        q = np.maximum(np.sort(np.asarray(q, float), axis=2), 0)
        for h in cubes:
            cubes[h][o + h] = q[:, h - 1]
    return cubes
