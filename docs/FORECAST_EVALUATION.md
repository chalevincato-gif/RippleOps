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

## Expanded milestone results

The expanded verification reused the full workbook in the isolated SQLite database. Run 3 evaluated 100 products with 20.00% of earliest-cutoff gross revenue. Run 2 evaluated 500 products with 50.78% coverage. The 3,606-product fully eligible cohort was deferred because the expanded 500-product run already took 19.7 minutes on this machine. The 100-product run took 5.1 minutes. These wall times include final fits and serialization before tracking and were measured with the two jobs overlapping. The run IDs are local to the verification database.

| Model | 100 daily WAPE | 100 weekly WAPE | 500 daily WAPE | 500 weekly WAPE |
| --- | ---: | ---: | ---: | ---: |
| AutoETS | 97.39% | 60.73% | 103.21% | 65.06% |
| TSB | 103.05% | 58.02% | 106.41% | 61.28% |
| ADIDA | 103.70% | 59.19% | 106.76% | 62.16% |
| IMAPA | 104.20% | 59.93% | 107.09% | 62.61% |
| CrostonSBA | 104.62% | 61.22% | 121.30% | 78.16% |
| WeeklyNaive | 105.18% | 66.66% | 108.08% | 69.54% |
| CrostonOptimized | 106.88% | 62.63% | 126.86% | 82.73% |
| Naive | 110.62% | 82.77% | 115.12% | 87.14% |
| SeasonalNaive | 112.48% | 66.66% | 115.36% | 69.54% |
| LightGBMRecent | 124.30% | 84.69% | 122.22% | 83.52% |
| LightGBM | 130.11% | 90.80% | 132.96% | 93.93% |

AutoETS reproduced the previous daily result. The added LightGBM lags reduced WAPE within the LightGBM family on each cohort. TSB's weekly WAPE was 2.71 and 3.78 percentage points below AutoETS on the same weekly observations. Weekly totals allow within-week errors to offset. The daily and weekly percentages measure different targets.

| Segment winner | 100 daily WAPE | 500 daily WAPE |
| --- | ---: | ---: |
| Erratic, AutoETS | 77.99% | 79.84% |
| Lumpy, AutoETS | 106.07% | 108.52% |

No Smooth or Intermittent products appeared in the final profile of either cohort. The 100-product cohort had 26 Erratic and 74 Lumpy products, with respective mean zero-day shares of 21.86% and 45.34%. The 500-product cohort had 44 Erratic and 456 Lumpy products, with respective shares of 20.74% and 51.52%. The prior-fold segment policy tied the matched global policy on both cohorts at 97.48% and 102.82% WAPE.

AutoETS WAPE by chronological window was 97.19%, 106.46%, and 88.81% for 100 products, and 104.08%, 110.24%, and 96.14% for 500. On the expanded cohort it underforecast frequent products by 1.57 units per product-day and overforecast sparse products by 7.79. WAPE was 80.04% for frequent products, 102.70% for moderate products, and 242.97% for sparse products. The higher-volume half reached 100.35% WAPE compared with 110.66% for the lower-volume half. Products 23084, 22197 and 20971 had the largest AutoETS MAEs in the expanded cohort. Diagnostics also retain each forecast lead and product's MAE, RMSE, WAPE, MASE and bias.

The 90% AutoETS bands covered 88.07% and 88.88% of eligible held-out daily observations, with mean widths of 133.19 and 69.43 units. All eleven candidates completed on both cohorts. At these error levels, replenishment is a simulation for inspecting trade-offs. The data do not establish a realized fill rate.

MLflow recorded run `9cefb7445f494fb09fd4ebb5eb3d81cd` for 100 products and `0b73c0a245fa4e6383db2d3decb06d83` for 500.
