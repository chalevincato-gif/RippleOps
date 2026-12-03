# Forecast evaluation

The reproducible benchmark uses the imported UCI Online Retail II workbook and defaults to up to 100 product series, three expanding training windows and 28 daily forecast steps per origin. Use the commands in the README to repeat the benchmark. Evaluated candidates, fold dates, metrics, failures and the selected model are stored alongside the run ID. The model evaluation page reads the latest completed run and shows pooled, fold and product results.

The score reflects forecasting later observations of a cohort selected at the earliest cutoff. It does not estimate accuracy on new products or provide an independent test after model selection. Final predictions start immediately after the last date in the historical workbook.

## Verified Online Retail II run

PostgreSQL forecast run 1 evaluated 100 products across three windows from September 17 through December 9, 2011. The cohort covered 20.00% of gross revenue through the first training cutoff, September 16, 2011. Each model produced 8,400 validation predictions.

| Model | MAE | RMSE | WAPE | Bias | MASE | Fit seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| AutoETS | 42.49 | 119.62 | 97.39% | 1.28 | 0.771 | 118.36 |
| CrostonOptimized | 46.63 | 123.17 | 106.88% | 2.18 | 0.844 | 0.15 |
| LightGBM | 56.76 | 129.66 | 130.11% | 22.27 | 0.988 | 3.82 |
| Naive | 48.26 | 131.75 | 110.62% | -4.10 | 0.923 | 0.07 |
| SeasonalNaive | 49.07 | 147.43 | 112.48% | -1.29 | 0.890 | 0.05 |

AutoETS earned the lowest WAPE, though its aggregate absolute error was still 97.39% of observed validation demand. Reloading the saved AutoETS artifact reproduced 2,800 non-negative forecasts for December 10, 2011 through January 6, 2012. MLflow run `b959e5c4ac2149e281a30b83dc301251` records the fit and backtest artifacts.

## Verified workbook and cohort

The verification import used the repository's workbook importer and an isolated SQLite database because PostgreSQL credentials were unavailable in the session. It produced 1,067,371 transaction rows and 541,259 product-day aggregates spanning 2009-12-01 through 2011-12-09. The 100 selected products account for 20.00% of gross revenue through the earliest cutoff, 2011-09-16.

| Training cutoff | Validation start | Validation end |
| --- | --- | --- |
| 2011-09-16 | 2011-09-17 | 2011-10-14 |
| 2011-10-14 | 2011-10-15 | 2011-11-11 |
| 2011-11-11 | 2011-11-12 | 2011-12-09 |

The 28-day final forecast spans 2011-12-10 through 2012-01-06.

## Measured results

Each candidate produced 8,400 out-of-sample predictions across 100 products and three windows. Fit time sums the three candidate fits. Bias is in units per product-day, with positive values indicating overforecasting.

| Model | MAE | RMSE | WAPE | Bias | MASE | Fit time (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| AutoETS | 42.49 | 119.62 | 97.39% | +1.28 | 0.771 | 119.22 |
| CrostonOptimized | 46.63 | 123.17 | 106.88% | +2.18 | 0.844 | 0.15 |
| Naive | 48.26 | 131.75 | 110.62% | -4.10 | 0.923 | 0.07 |
| SeasonalNaive | 49.07 | 147.43 | 112.48% | -1.29 | 0.890 | 0.05 |
| LightGBM | 56.76 | 129.66 | 130.11% | +22.27 | 0.988 | 3.48 |

AutoETS was selected for the lowest pooled WAPE. The benchmark, final refit, future inference and model serialization took 159.74 seconds before MLflow logging. The local MLflow run ID is `401faec0f6f247bcb064746657febdb9`. The persisted model reproduced the stored future predictions through the forecast API. Absolute errors remain high relative to volume, so the result supports model comparison on this dataset rather than operational accuracy claims.
