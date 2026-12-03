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

The workbook ends in 2011, has unknown stock availability, and does not identify promotions or stockouts. Observed sales are a proxy for demand. The highest-volume cohort can include bulk orders and administrative stock codes. A few exceptional orders may dominate pooled errors. Forecasts are point estimates.

## Library references

- [MLForecast pipeline](https://nixtlaverse.nixtla.io/mlforecast/forecast.html)
- [StatsForecast core methods](https://nixtlaverse.nixtla.io/statsforecast/src/core/core.html)
- [LightGBM regressor](https://lightgbm.readthedocs.io/en/latest/pythonapi/lightgbm.LGBMRegressor.html)
- [MLflow Tracking](https://mlflow.org/docs/latest/ml/tracking/)
