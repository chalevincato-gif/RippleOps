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
from statsforecast.models import ADIDA, AutoETS, CrostonOptimized, CrostonSBA, IMAPA, Naive, SeasonalNaive, TSB

from rippleops.forecast_data import HORIZON

LAGS = [1, 7, 14, 28]
ROLLING = [7, 28]
CALENDAR = ["dayofweek", "month"]
LIGHTGBM = dict(n_estimators=100, learning_rate=0.05, num_leaves=31, random_state=42,
                n_jobs=1, verbosity=-1, deterministic=True, force_col_wise=True)
MODELS = ("Naive", "SeasonalNaive", "AutoETS", "CrostonOptimized", "LightGBM")
EXTRA_MODELS = ("CrostonSBA", "TSB", "ADIDA", "IMAPA", "LightGBMRecent", "WeeklyNaive")
INTERVAL_LEVEL = 0.90
CONFIG = {
    "series_feature": "product category", "lags": LAGS, "rolling_windows": ROLLING, "calendar": CALENDAR,
    "LightGBM": LIGHTGBM, "season_length": 7,
    "AutoETS": {"model": "ZZZ", "season_length": 7},
    "fallback": "Naive for a failed statistical fit",
    "TSB": {"alpha_d": 0.1, "alpha_p": 0.1},
    "LightGBMRecent": {"lags": [*LAGS, 56], "rolling_windows": [7, 28, 56]},
    "WeeklyNaive": "origin-aligned seven-day totals, uniformly allocated to days",
    "interval_level": INTERVAL_LEVEL,
}


def make_model(name):
    if name in ("LightGBM", "LightGBMRecent"):
        recent = name == "LightGBMRecent"
        return MLForecast(
            models={name: LGBMRegressor(**LIGHTGBM)}, freq="D", lags=[*LAGS, 56] if recent else LAGS,
            lag_transforms={1: [transform(window) for window in ([*ROLLING, 56] if recent else ROLLING)
                                for transform in (RollingMean, RollingStd)]},
            date_features=CALENDAR, num_threads=1,
        )
    if name == "WeeklyNaive":
        return StatsForecast(models=[Naive(alias=name)], freq="7D", n_jobs=1)
    statistic = {
        "Naive": Naive, "SeasonalNaive": lambda: SeasonalNaive(7),
        "AutoETS": lambda: AutoETS(season_length=7), "CrostonOptimized": CrostonOptimized,
        "CrostonSBA": CrostonSBA, "ADIDA": ADIDA, "IMAPA": IMAPA,
        "TSB": lambda: TSB(**CONFIG["TSB"]),
    }[name]()
    return StatsForecast(models=[statistic], freq="D", n_jobs=1, fallback_model=Naive())


def fit(name, train):
    model = make_model(name)
    if name in ("LightGBM", "LightGBMRecent"):
        features = train.assign(product=train["unique_id"].astype("category"))
        return model.fit(features, static_features=["product"])
    if name == "WeeklyNaive":
        last = train.ds.max()
        ends = last - pd.to_timedelta(((last - train.ds).dt.days // 7) * 7, unit="D")
        blocks = train.assign(ds=ends).groupby(["unique_id", "ds"], as_index=False).y.agg(["sum", "size"])
        train = blocks.loc[blocks["size"] == 7, ["unique_id", "ds", "sum"]].rename(columns={"sum": "y"})
    return model.fit(train)


def predict(model, name):
    weekly = name == "WeeklyNaive"
    result = model.predict(h=HORIZON // 7 if weekly else HORIZON).rename(columns={name: "predicted"})
    if weekly:
        result = result.loc[result.index.repeat(7)].reset_index(drop=True)
        result["ds"] -= pd.to_timedelta(np.tile(np.arange(6, -1, -1), len(result) // 7), unit="D")
        result["predicted"] /= 7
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


def demand_profiles(train):
    grouped = train.groupby("unique_id").y
    totals = grouped.agg(["size", "sum"])
    positive = train.loc[train.y > 0].groupby("unique_id").y.agg(["size", "mean", "var"])
    adi = totals["size"] / positive["size"].reindex(totals.index).fillna(0)
    cv2 = positive["var"].fillna(0) / positive["mean"].pow(2)
    profile = pd.DataFrame({
        "adi": adi, "cv2": cv2.reindex(totals.index).fillna(0),
        "zero_rate": 1 - (1 / adi), "units": totals["sum"],
    })
    sparse = adi >= 1.32
    variable = profile.cv2 >= 0.49
    profile["segment"] = np.select(
        [sparse & variable, sparse, variable],
        ["Lumpy", "Intermittent", "Erratic"], default="Smooth",
    )
    profile["frequency"] = pd.cut(profile.zero_rate, [-1, .25, .75, 1], labels=["Frequent", "Moderate", "Sparse"])
    profile["volume"] = np.where(profile.units >= profile.units.median(), "Higher", "Lower")
    return profile


def _intervals(future, prior):
    alpha = (1 - INTERVAL_LEVEL) / 2
    result = future.copy()
    residual = prior.y - prior.predicted
    if len(residual) < 20:
        result["lower"] = np.nan
        result["upper"] = np.nan
        return result
    quantiles = prior.assign(residual=residual).groupby("segment").residual.quantile([alpha, 1-alpha]).unstack()
    low = result.segment.map(quantiles[alpha]).fillna(residual.quantile(alpha))
    high = result.segment.map(quantiles[1-alpha]).fillna(residual.quantile(1-alpha))
    result["lower"] = (result.predicted + low.clip(upper=0)).clip(lower=0)
    result["upper"] = result.predicted + high.clip(lower=0)
    return result


def future_intervals(future, points, model, profiles=None):
    if profiles is None:
        profiles = points.drop_duplicates("unique_id", keep="last").set_index("unique_id").segment
    elif isinstance(profiles, dict):
        profiles = {code: row["segment"] for code, row in profiles.items()}
    return _intervals(future.assign(segment=future.unique_id.map(profiles)), points.loc[points.model == model])


def _rank(rows):
    return sorted(rows, key=lambda row: (
        row["wape"] if row["wape"] is not None else float("inf"), row["mae"], row["model"],
    ))


def _segment_policy(points):
    metrics = [{"segment": segment, "model": model, **scores(group)}
               for (segment, model), group in points.groupby(["segment", "model"])]
    winners = {}
    for row in _rank(metrics):
        if row["products"] >= 5 and row["wape"] is not None:
            winners.setdefault(row["segment"], row["model"])
    return winners


def weekly_totals(points):
    blocks = points.assign(week=(points.horizon - 1) // 7 + 1)
    return blocks.groupby(["unique_id", "cutoff", "week"], as_index=False).agg(
        y=("y", "sum"), predicted=("predicted", "sum"), scale=("weekly_scale", "first"),
    )


def benchmark(frame, cutoffs, *, expanded=True):
    evaluated = []
    timings = {}
    failures = {}
    candidates = (*MODELS, *EXTRA_MODELS) if expanded and len(MODELS) > 1 else MODELS
    prior_models = {name: [] for name in candidates}
    for cutoff in cutoffs:
        logging.getLogger(__name__).info("Evaluating forecast cutoff %s", cutoff)
        cutoff = pd.Timestamp(cutoff)
        train = frame[frame.ds <= cutoff]
        actual = frame[(frame.ds > cutoff) & (frame.ds <= cutoff + pd.Timedelta(days=HORIZON))]
        differences = train.groupby("unique_id")["y"].diff(7).abs()
        scale = differences.groupby(train["unique_id"]).mean().replace(0, np.nan)
        profiles = demand_profiles(train)
        week = ((cutoff - train.ds).dt.days // 7).rename("week")
        blocks = train.groupby(["unique_id", week]).y.agg(["sum", "size"])
        complete = blocks.loc[blocks["size"] == 7, "sum"]
        weekly_scale = complete.groupby(level=0).diff().abs().groupby(level=0).mean().replace(0, np.nan)
        for name in candidates:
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
            points = points.join(profiles[["segment", "frequency", "volume"]], on="unique_id")
            points = points.assign(
                model=name, cutoff=cutoff.date().isoformat(), horizon=(points.ds - cutoff).dt.days,
                scale=points["unique_id"].map(scale), weekly_scale=points["unique_id"].map(weekly_scale),
                training_seconds=duration,
            )
            prior = pd.concat(prior_models[name]) if prior_models[name] else points.iloc[:0]
            points = _intervals(points, prior)
            prior_models[name].append(points)
            evaluated.append(points)
    successful = [points for points in evaluated if points.model.iloc[0] not in failures]
    if not successful:
        raise ValueError("All forecast candidates failed validation.")
    all_points = pd.concat(successful, ignore_index=True)
    scopes = {
        "windows": "cutoff", "products": "unique_id", "segments": "segment",
        "horizons": "horizon", "frequency": "frequency", "volume": "volume",
    }
    metrics = {key: [] for key in ("overall", "weekly", "intervals", *scopes)}
    metrics["failures"] = failures
    profile = demand_profiles(frame).replace([np.inf, -np.inf], np.nan).astype(object)
    metrics["profiles"] = profile.where(profile.notna(), None).to_dict(orient="index")
    for name, model_points in all_points.groupby("model"):
        metrics["overall"].append({"model": name, **scores(model_points), "training_seconds": timings[name]})
        metrics["weekly"].append({"model": name, **scores(weekly_totals(model_points)), "training_seconds": timings[name]})
        observed = model_points.dropna(subset=["lower", "upper"])
        if len(observed):
            covered = observed.y.between(observed.lower, observed.upper)
            metrics["intervals"].append({
                "model": name, "coverage": float(covered.mean()),
                "mean_width": float((observed.upper - observed.lower).mean()), "predictions": len(observed),
                "level": INTERVAL_LEVEL,
            })
        for scope, key in scopes.items():
            for value, points in model_points.groupby(key, observed=True):
                row = {"model": name, key: int(value) if key == "horizon" else value, **scores(points)}
                if scope == "windows":
                    row["training_seconds"] = float(points.training_seconds.iloc[0])
                metrics[scope].append(row)
    ranking = _rank(metrics["overall"])
    metrics["segment_models"] = _segment_policy(all_points)
    policy_points = []
    baseline_points = []
    for cutoff, fold in all_points.groupby("cutoff", sort=True):
        prior = all_points.loc[all_points.cutoff < cutoff]
        if prior.empty:
            continue
        global_rows = [{"model": model, **scores(group)} for model, group in prior.groupby("model")]
        baseline = _rank(global_rows)[0]["model"]
        winners = _segment_policy(prior)
        eligible = fold.segment.map(winners).fillna(baseline)
        policy_points.append(fold.loc[fold.model == eligible])
        baseline_points.append(fold.loc[fold.model == baseline])
    metrics["policy"] = scores(pd.concat(policy_points)) if policy_points else None
    metrics["policy_global"] = scores(pd.concat(baseline_points)) if baseline_points else None
    return [row["model"] for row in ranking], metrics, all_points
