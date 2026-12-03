# RippleOps portfolio case study

## Problem

Retail sales history can help an analyst see what sold, compare near-term forecasts, and understand how purchasing assumptions change an order recommendation. RippleOps brings those steps into one application using the public UCI Online Retail II workbook. The inventory planner is a scenario tool built around editable, synthetic inputs.

## System and data

The ingestion CLI streams two workbook sheets in batches, validates and deduplicates source rows, and builds product-day aggregates. A transactional import and source hash prevent repeat imports from duplicating sales. The verified workbook yielded **1,067,371 transaction rows** and **541,259 product-day aggregates** through December 9, 2011. Forecasting targets daily gross units, with returns and cancellations excluded from positive demand. A day with zero sales may reflect demand or unavailable inventory. [Data methodology](DATA_METHODOLOGY.md)

PostgreSQL stores normalized sales, aggregates, forecast runs, evaluation metrics, and prediction snapshots. FastAPI serves the data to a React and TypeScript dashboard. The forecasting worker or CLI reads the same aggregates, logs experiments to local MLflow, and writes serialized models to disk. This lets the dashboard read existing forecast results without loading models or starting a training job. [Architecture](ARCHITECTURE.md)

## Model development and evaluation

The expanded benchmark compares 11 candidates across naive baselines, exponential smoothing, intermittent-demand methods, and pooled LightGBM. Each cohort is chosen by sales volume at the first training cutoff, after applying minimum history and positive-sale-day requirements. Three expanding training windows each predict a separate 28-day holdout. LightGBM uses historical lags and rolling features, and prediction bands for held-out observations use only errors from prior folds.

| Cohort | Training-period revenue coverage | Best daily WAPE | Best seven-day WAPE |
| --- | ---: | ---: | ---: |
| 100 products | 20.00% | AutoETS, 97.39% | TSB, 58.02% |
| 500 products | 50.78% | AutoETS, 103.21% | TSB, 61.28% |

On the 500-product run, AutoETS beat the original LightGBM daily score of 132.96% WAPE. Adding longer lag and rolling features improved LightGBM to 122.22%, while AutoETS retained the lowest daily error. TSB beat AutoETS by 3.78 percentage points on the same seven-day totals. The benchmark supports choosing a model by forecast target. Daily and weekly WAPE use different units of aggregation, and errors within a week can cancel when summed. [Model methodology](MODEL_METHODOLOGY.md) · [Evaluation detail](FORECAST_EVALUATION.md)

## Inventory decision

The simulator sums expected sales over the selected lead time and estimates a safety buffer from lead-time residual errors, falling back to prediction intervals when applicable. It calculates a reorder point and a suggested quantity subject to the supplier minimum and available budget. The dashboard shows the effect of changing a scenario input on estimated shortages and ending stock. Opening stock, lead time, service level, minimum order, budget, and unit cost are assumptions. The historical workbook supplies sales, and the forecast supplies an estimate of future sales. [Inventory methodology](INVENTORY_DECISION_METHODOLOGY.md)

## Engineering trade-offs

The 500-product forecast evaluation initially sent every product's diagnostics in one response. The dashboard now loads a summary and fetches detail for the selected product. In five warm in-process requests against the full SQLite import, the median response time changed from 115.61 ms to 67.25 ms and uncompressed JSON fell from 1,970,397 to 22,428 bytes. A change to monthly SQL aggregation reduced median time from 1,834.14 ms to 1,041.94 ms in the same environment. These timings exclude browser and network overhead, and PostgreSQL latency remains unmeasured on that benchmark. [Performance methodology](ARCHITECTURE.md#platform-performance-verification)

Compose defines persistent database, dataset, and forecast volumes. A one-time seed creates the demo data, and later starts reuse it. GitHub Actions defines backend, frontend, and PostgreSQL migration checks. The demo serves read-only analytics and prepared forecasts while keeping the inventory inputs interactive. [Deployment](DEPLOYMENT.md) · [CI/CD](CI_CD.md)

## Limits and next steps

Daily forecast errors remain high relative to volume. The benchmark selects models using a historical workbook, with no independent post-selection test. Missing records on stockouts, promotions, supplier behavior, and lead times limit what can be inferred about underlying demand and operations. Inventory outputs are simulated quantities and cannot establish savings or a realized service level.

A follow-up evaluation would reserve a later untouched period, test inventory policies with actual stock and supplier data, and profile database queries on a live PostgreSQL deployment. For intermittent items, an investigation would compare calibration and replenishment decisions by sales frequency before expanding the benchmark beyond the tested cohorts.
