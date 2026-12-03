# Demand forecasting

## Training data

The daily target is `gross_units` from `daily_product_sales`. Returns and cancellations contribute zero demand. Each eligible product gets a daily calendar from its first positive sale to the final observed date, with a zero on days without a sale. A zero represents observed units sold and can reflect unknown stock availability.

Select up to 100 products by descending gross units, using product code for ties. A product needs at least 84 calendar days of history and 14 positive-sale days by the earliest training cutoff. Use the same cohort throughout evaluation and final fitting. The reported coverage divides the selected cohort's gross revenue by all gross revenue through that cutoff. `--limit` and `--windows` configure the cohort size and number of folds.

## Benchmark

- StatsForecast fits Naive as a last-observation reference and weekly SeasonalNaive as a weekday reference. Weekly AutoETS can adapt level, trend and seasonality. CrostonOptimized estimates demand size and the interval between nonzero observations. Failed statistical fits use Naive for that series.
- MLForecast builds lags 1, 7, 14 and 28, 7-day and 28-day rolling mean and standard deviation of prior values, and day-of-week and month features. LightGBM pools the series and uses the product code as a static categorical feature and to maintain separate lag histories. Multi-step predictions recursively use earlier predictions.
- The benchmark uses three expanding training windows by default, each followed by 28 future days. The validation windows do not overlap. Pooled WAPE is the selection criterion with MAE and model name as tie-breakers. The winner is then refit through the last observed date. Negative forecasts are clipped at zero.
- MAE is the mean absolute error. RMSE is the square root of mean squared error and gives large misses more weight. WAPE is total absolute error divided by total actual units. Bias is mean prediction minus actual. MASE divides each absolute error by that product's mean weekly naive error computed within the fold's training data. Zero denominators yield unavailable ratios, and aggregate MASE averages defined scaled errors. Fit durations exclude inference and tracking.

MLflow Tracking uses a local SQLite store under `data/forecast/`. It records the candidate configuration, input hash and import ID, dates, dependency versions, metrics, fit times, backtest predictions and the refitted winner. PostgreSQL holds historical run metadata, metric reports and per-product forecast series. Joblib artifacts are read only from the application's local model directory. Keep this directory trusted. The API uses a single in-process training worker. Use the CLI for durable terminal-supervised jobs. If the API process is stopped during training, start a fresh run after restart.

## API

| Endpoint | Result |
| --- | --- |
| POST /api/forecast/train | Accepts `limit` and `windows`. Returns 202 and a run while model fitting continues in the worker. |
| GET /api/forecast/models | Recent training attempts, including status, cutoffs, model and source metadata. Accepts `limit` and `offset`. |
| GET /api/forecast/metrics | Overall, per-window and per-product evaluation. |
| POST /api/forecast/run | Loads the saved winner and regenerates the stored 28-day future. |
| GET /api/forecast/results | Selected model and available products. |
| GET /api/forecast/products/{product_id} | Recent history, held-out actual/predicted values and separate future predictions. |

Metrics, results and product endpoints accept an optional `run_id`. The prediction POST accepts it in JSON. Forecast dates are relative to the end of the imported historical dataset.

## Limits

The workbook ends in 2011, has unknown stock availability, and does not identify promotions or stockouts. Observed sales are a proxy for demand. The highest-volume cohort can include bulk orders and administrative stock codes. A few exceptional orders may dominate pooled errors. Prediction bands describe statistical uncertainty around point forecasts.

## Library references

- [MLForecast pipeline](https://nixtlaverse.nixtla.io/mlforecast/forecast.html)
- [StatsForecast core methods](https://nixtlaverse.nixtla.io/statsforecast/src/core/core.html)
- [LightGBM regressor](https://lightgbm.readthedocs.io/en/latest/pythonapi/lightgbm.LGBMRegressor.html)
- [MLflow Tracking](https://mlflow.org/docs/latest/ml/tracking/)

## Expanded benchmark and diagnostics

Use `--limit 100` or `--limit 500` with `python -m rippleops.train_forecast`. Both cohorts use the same earliest-cutoff eligibility, product ranking and expanding folds. The 500-product run is bounded to keep AutoETS fitting, CSV logging and persisted diagnostics practical on a laptop.

ADI is observed calendar days divided by positive-sale days. CV² divides the sample variance of positive daily sale sizes by their squared mean. Use ADI 1.32 and CV² 0.49 as inclusive thresholds for sparse demand and high variability. Smooth is below both thresholds, Erratic is high variability alone, Intermittent is sparse alone, and Lumpy meets both thresholds. Classify each fold from its training slice and reclassify for deployment after refitting. Frequency tiers use zero-day shares of up to 25%, up to 75%, and above 75%. Volume tiers split cumulative training units at the cohort median.

The expanded pool adds CrostonSBA, TSB, ADIDA and IMAPA for zero-heavy demand. CrostonSBA adjusts the Croston estimate, TSB separately updates the probability of demand, and ADIDA and IMAPA aggregate demand to reduce intermittency. LightGBMRecent augments the same global LightGBM baseline with a lag at 56 days and a 56-day rolling mean and standard deviation. Product-level full-period summaries are used for diagnostics only. WeeklyNaive fits a last-week baseline on complete seven-day totals anchored to the cutoff. Its daily display divides each predicted total evenly across seven days. Weeks share the same 28-day information boundary as daily models. Weekly WAPE measures error after summing actuals and predictions within each seven-day block. Weekly MASE uses the in-sample one-week lag of complete weekly totals as scale.

The daily global ranking uses pooled WAPE with MAE and then model name as tie breakers. Segment winners require five evaluated products and defined WAPE. The reported segment policy and its matched global comparator choose models using earlier folds only and score the same later folds. Production segment routing uses all completed validation folds and falls back to the global winner for unsupported segments or failed final fits. Candidate-wide failures exclude the model from the matched ranking. The StatsForecast fit fallback may substitute Naive for an individual failed series.

Empirical 90% daily bounds add the 5th and 95th percentiles of signed errors to the point forecast. Calibration uses only earlier validation folds for each model, with pooled residuals as a fallback for an unseen segment. Bounds contain the point estimate and cannot go below zero. The first fold has no calibration history. Report realized coverage and mean width on subsequent held-out observations. Deployment bounds use errors from the full completed backtest. These are marginal daily bands and may miss the intended coverage under demand shifts.

HierarchicalForecast reconciles related aggregate and disaggregate series. This workbook lacks a reliable merchandising hierarchy and the current product decision uses individual series. The milestone compares time aggregation directly and defers reconciliation until validated category or inventory dimensions are available. [HierarchicalForecast reference](https://nixtlaverse.nixtla.io/hierarchicalforecast/core.html)

The comparison routes are `GET /api/forecast/segments`, `GET /api/forecast/comparison` and `GET /api/forecast/products/{product_id}/diagnostics`. They accept a completed `run_id`. The product forecast endpoint accepts an optional `model` and lists which refitted candidates have stored predictions.
