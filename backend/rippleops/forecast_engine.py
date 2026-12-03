import logging
from pathlib import Path
from time import perf_counter

import joblib
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from mlforecast import MLForecast
from mlforecast.lag_transforms import RollingMean, RollingStd
from statsforecast import StatsForecast
from statsforecast.models import AutoETS, CrostonOptimized, Naive, SeasonalNaive

from rippleops.forecast_data import HORIZON

LAGS = [1, 7, 14, 28]
ROLLING = [7, 28]
CALENDAR = ["dayofweek", "month"]
LIGHTGBM = dict(n_estimators=100, learning_rate=0.05, num_leaves=31, random_state=42,
                n_jobs=1, verbosity=-1, deterministic=True, force_col_wise=True)
MODELS = ("Naive", "SeasonalNaive", "AutoETS", "CrostonOptimized", "LightGBM")
CONFIG = {
    "series_feature": "product category", "lags": LAGS, "rolling_windows": ROLLING, "calendar": CALENDAR,
    "LightGBM": LIGHTGBM, "season_length": 7,
    "AutoETS": {"model": "ZZZ", "season_length": 7},
    "fallback": "Naive for a failed statistical fit",
}


def make_model(name):
    if name == "LightGBM":
        return MLForecast(
            models={name: LGBMRegressor(**LIGHTGBM)}, freq="D", lags=LAGS,
            lag_transforms={1: [transform(window) for window in ROLLING
                                for transform in (RollingMean, RollingStd)]},
            date_features=CALENDAR, num_threads=1,
        )
    statistic = {
        "Naive": Naive, "SeasonalNaive": lambda: SeasonalNaive(7),
        "AutoETS": lambda: AutoETS(season_length=7), "CrostonOptimized": CrostonOptimized,
    }[name]()
    return StatsForecast(models=[statistic], freq="D", n_jobs=1, fallback_model=Naive())


def fit(name, train):
    model = make_model(name)
    if name == "LightGBM":
        features = train.assign(product=train["unique_id"].astype("category"))
        return model.fit(features, static_features=["product"])
    return model.fit(train)


def predict(model, name):
    result = model.predict(h=HORIZON).rename(columns={name: "predicted"})
    if not np.isfinite(result["predicted"]).all():
        raise ValueError("Nonfinite forecast.")
    result["predicted"] = result["predicted"].clip(lower=0)
    return result


def load_model(path: Path):
    return joblib.load(path)


def scores(points):
    error = points["predicted"] - points["y"]
    absolute = error.abs()
    volume = points["y"].sum()
    mase = (absolute / points["scale"]).dropna()
    return {
        "mae": float(absolute.mean()), "rmse": float(np.sqrt((error**2).mean())),
        "wape": float(absolute.sum() / volume) if volume else None,
        "bias": float(error.mean()), "mase": float(mase.mean()) if len(mase) else None,
        "products": int(points["unique_id"].nunique()), "predictions": len(points),
    }


def benchmark(frame, cutoffs):
    evaluated = []
    timings = {}
    failures = {}
    for cutoff in cutoffs:
        logging.getLogger(__name__).info("Evaluating forecast cutoff %s", cutoff)
        cutoff = pd.Timestamp(cutoff)
        train = frame[frame.ds <= cutoff]
        actual = frame[(frame.ds > cutoff) & (frame.ds <= cutoff + pd.Timedelta(days=HORIZON))]
        differences = train.groupby("unique_id")["y"].diff(7).abs()
        scale = differences.groupby(train["unique_id"]).mean().replace(0, np.nan)
        for name in MODELS:
            if name in failures:
                continue
            try:
                start = perf_counter()
                model = fit(name, train)
                duration = perf_counter() - start
                forecast = predict(model, name)
                points = actual.merge(forecast, on=["unique_id", "ds"], validate="one_to_one")
                if len(points) != len(actual) or len(forecast) != len(actual):
                    raise ValueError("Forecast does not cover the full validation window.")
            except Exception as error:
                failures[name] = type(error).__name__
                logging.getLogger(__name__).exception("Backtest failed for %s at %s", name, cutoff)
                continue
            timings[name] = timings.get(name, 0) + duration
            evaluated.append(points.assign(model=name, cutoff=cutoff.date().isoformat(),
                                           scale=points["unique_id"].map(scale),
                                           training_seconds=duration))
    successful = [points for points in evaluated if points.model.iloc[0] not in failures]
    if not successful:
        raise ValueError("All forecast candidates failed validation.")
    all_points = pd.concat(successful, ignore_index=True)
    metrics = {"overall": [], "windows": [], "products": [], "failures": failures}
    for name, model_points in all_points.groupby("model"):
        metrics["overall"].append({"model": name, **scores(model_points), "training_seconds": timings[name]})
        for scope, key in (("windows", "cutoff"), ("products", "unique_id")):
            for value, points in model_points.groupby(key):
                row = {"model": name, key: value, **scores(points)}
                if scope == "windows":
                    row["training_seconds"] = float(points.training_seconds.iloc[0])
                metrics[scope].append(row)
    ranking = sorted(metrics["overall"], key=lambda m: (
        m["wape"] if m["wape"] is not None else float("inf"), m["mae"], m["model"],
    ))
    return [row["model"] for row in ranking], metrics, all_points
