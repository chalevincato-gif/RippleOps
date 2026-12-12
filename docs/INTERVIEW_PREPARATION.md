# RippleOps interview preparation

## Forecasting

### Why did AutoETS outperform LightGBM?

Across the same 500 products and three 28-day windows, AutoETS scored 103.21% daily WAPE, LightGBM 132.96%, and LightGBMRecent 122.22%. AutoETS estimates level, trend, and seasonality within a series. The pooled LightGBM uses product identifiers, calendar inputs, lags, and rolling features, and recursively feeds prior predictions into later steps. A per-series seasonal fit may be advantageous when lags are sparse and large orders are uneven, but the experiment did not isolate a causal mechanism. An ablation by horizon, demand segment, and feature group would test that explanation. [Model methodology](MODEL_METHODOLOGY.md) · [Expanded benchmark](FORECAST_EVALUATION.md#expanded-milestone-results)

### Why did TSB perform better on weekly aggregation?

TSB gave 61.28% weekly WAPE versus 65.06% for AutoETS on 500 products. The implementation groups each 28-day holdout into four seven-day blocks and sums actuals and predictions before computing the weekly error. TSB separately tracks the occurrence and size of demand, so a model can estimate a useful weekly total even when daily demand is irregular. Offsetting daily errors also changes which model ranks best. These are plausible explanations. The benchmark establishes the observed weekly rank, with AutoETS still leading on daily observations. [Expanded benchmark](FORECAST_EVALUATION.md#expanded-milestone-results)

### How does rolling-origin validation prevent leakage?

Use an expanding training window and predict the next 28 days from each of three origins. Select eligible products and rank them by volume using data available at the first cutoff. Build lag and rolling features from prior values, recompute demand segments from the training slice, and calibrate held-out intervals using residuals from earlier validation folds. Later horizons within a LightGBM forecast use earlier model predictions. A segment routing policy is compared with a matched global policy selected using the same prior folds. [Model methodology](MODEL_METHODOLOGY.md)

### When would you use WAPE, MAE, RMSE, or MASE?

| Metric | Definition | Interpretation |
| --- | --- | --- |
| WAPE | Sum of absolute errors divided by sum of actual units | Pooled error relative to volume. Undefined when the denominator is zero. |
| MAE | Mean absolute error | Average miss in demand units. |
| RMSE | Square root of mean squared error | Increases more sharply than MAE when large errors dominate. |
| MASE | Mean absolute error scaled by the training naive error | Uses each product's weekly seasonal naive error as the daily reference. Weekly scoring uses a one-week lag of complete weekly totals. Zero scale yields unavailable MASE. |

AutoETS was selected using pooled WAPE, then MAE and model name as tie breakers. Use error by segment or product to inspect underperformance that pooled metrics can hide. [Model methodology](MODEL_METHODOLOGY.md)

### How are demand segments defined?

Average demand interval is calendar days divided by days with positive sales. Squared coefficient of variation measures variance of positive sale sizes divided by squared mean. The thresholds are 1.32 for the demand interval and 0.49 for squared variation. Smooth falls below both, erratic meets only the variation threshold, intermittent meets only the interval threshold, and lumpy meets both. Segment routing tied the matched global policy in both tested cohorts. [Model methodology](MODEL_METHODOLOGY.md) · [Evaluation detail](FORECAST_EVALUATION.md)

## Application and release

### What do MLflow and model persistence each provide?

Local MLflow records the candidate configuration, input hash, run identity, metrics, versions, and backtest artifacts. PostgreSQL stores forecast metadata, metrics, and per-product snapshots so the dashboard can reopen results. The Joblib artifact contains the fitted model candidates for regeneration. Missing artifacts can prevent regeneration while persisted forecast reads remain available. Treat model files as trusted inputs because loading a serialized Python object can execute code. [Architecture](ARCHITECTURE.md) · [Security](SECURITY.md)

### Why use FastAPI for this architecture?

FastAPI handles validation and HTTP routing. SQLAlchemy handles database access, and Alembic tracks the database schema. The dashboard accesses analytics and forecasts through the API, and training can run via the CLI or a background worker in the API process. Inventory simulation runs on a request's assumptions and a stored forecast without persisting a new inventory state. [Architecture](ARCHITECTURE.md)

### How did you find and measure the performance bottlenecks?

Measure endpoint latency and uncompressed response size separately. The evaluation page moved product diagnostics to an on-demand call and reduced the 500-product summary from about 1.97 MB to 22.4 KB. Monthly totals moved to a single grouping bucket. The recorded medians came from five warm in-process requests against a full SQLite import. Mention the test environment alongside the numbers and use PostgreSQL EXPLAIN and an HTTP load test for production estimates. [Platform performance verification](ARCHITECTURE.md#platform-performance-verification)

### What does Docker provide?

Compose defines a backend image, a multi-stage dashboard build served by Nginx, and PostgreSQL 18. PostgreSQL must be healthy and the migration job must succeed before the API starts. The image context excludes local datasets and artifacts, while persistent volumes preserve the prepared database and model files between runs. A one-time seed keeps downloads and training outside ordinary startup. [Deployment](DEPLOYMENT.md)

### What does CI cover?

The workflow installs dependencies on Python 3.12 and Node.js 24, runs backend tests and Vitest, checks TypeScript and production build output, and defines PostgreSQL migration and API smoke checks. Compose configuration validation and advisory dependency audits are part of the workflow. A workflow definition is evidence of automation, and an actual run is needed to establish its result. [CI/CD](CI_CD.md)

### How does RippleOps handle failure and protect the demo?

Liveness verifies the process responds. Readiness checks database connectivity and the Alembic revision. Structured logs record operational signals without exposing credentials, and database requests have bounded timeouts. Demo mode blocks HTTP data import, training, and forecast regeneration. Development requires bearer authentication or the explicit local override. The demo can still serve historical observations and saved forecasts and run simulations from synthetic inputs. [Deployment](DEPLOYMENT.md) · [Security](SECURITY.md)

## Additional interview questions

### 12. How do Croston and TSB differ?
Croston separately smooths nonzero demand size and the interval between occurrences; their ratio estimates demand per period. The optimized implementation fits smoothing settings. TSB smooths the probability of demand every period and updates size when demand occurs, so its estimate can decay during long runs of zeros. Neither method observes true demand lost during stockouts.

### 13. How do React and TypeScript integrate with the API?
React pages request aggregate and forecast JSON through the shared API hook. TypeScript describes expected response shapes; it does not validate a server response at runtime. Vite proxies `/api` locally, and Nginx provides the same route in Compose. Loading, empty, and failed requests need distinct UI states. Browser tests with mocked responses verify the interface; live smoke tests verify the actual integration.

### 14. Why PostgreSQL and SQLAlchemy rather than a workbook at request time?
The importer pays parsing and validation costs once and materializes daily aggregates. SQLAlchemy builds parameterized queries and manages request sessions; PostgreSQL supplies transactions, indexes, and concurrent readers. Alembic versions schema changes. SQLite supports local demonstrations and tests, but its successful tests do not establish PostgreSQL deployment behavior.

### 15. What does forecast bias add to WAPE?
Bias is the mean signed prediction error in units per product-day; positive values indicate overforecasting. WAPE sums absolute errors, so it cannot reveal direction. A small overall bias can conceal large positive and negative product errors that offset. Inspect both alongside product-level errors before using forecasts in a replenishment simulation.

## Five-minute technical explanation

- **0:00–0:45 — Problem and boundaries.** RippleOps supports an analyst moving from historical sales to demand comparisons and replenishment scenarios. The public workbook ends on 9 December 2011. Inventory and supplier inputs are synthetic, and this portfolio benchmark provides no evidence of commercial savings.
- **0:45–1:40 — Data and API.** Stream two workbook sheets, validate source rows, identify the source with SHA-256, import transactionally, and materialize product-day aggregates. Explain repeat-import idempotency and Alembic migration order. PostgreSQL persists results; FastAPI validates requests and SQLAlchemy executes queries. React consumes the API through a shared `/api` route.
- **1:40–3:00 — Forecasting.** Choose the cohort at the earliest cutoff and evaluate three expanding windows with 28-day holdouts. Compare naive baselines, AutoETS, Croston variants, TSB, and pooled recursive LightGBM. On 500 products AutoETS achieved 103.21% daily WAPE, while TSB achieved 61.28% on seven-day totals. Explain that AutoETS is best relative to tested candidates while absolute daily errors remain substantial. Irregular large orders and sparse series are plausible challenges, not proven causal explanations. Define MAE, RMSE, WAPE, MASE, and signed bias.
- **3:00–3:45 — Reproducibility and decisions.** MLflow records run settings, metrics and artifacts; the database stores snapshots for dashboard reads. Trusted serialized models support regeneration. The simulator combines lead-time demand and uncertainty with assumed stock, minimum order and budget. It does not observe real inventory outcomes.
- **3:45–4:30 — Reliability.** Separate liveness, schema readiness and prepared-data checks. Demo mode disables administrative writes. Describe authentication, parameterized SQL, bounded inputs, local artifact trust and private database networking. Training remains a single-process worker rather than a durable distributed queue.
- **4:30–5:00 — Release and next steps.** Describe Compose migration ordering and persistent volumes, then distinguish defined CI checks from checks actually executed. Reserve an untouched future period, measure PostgreSQL under load, and evaluate inventory decisions with real operational data before claiming readiness for commercial operation.
