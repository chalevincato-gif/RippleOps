# RippleOps CV entries

## ML Engineering internship

**RippleOps | Retail Demand Forecasting · Python, PostgreSQL, StatsForecast, MLForecast, LightGBM, MLflow**

- Built a reproducible retail demand pipeline from 1,067,371 UCI transaction rows. Benchmarked 11 forecasting candidates across 500 products using three rolling 28-day holdouts. The cohort covered 50.78% of training-period gross revenue.
- Tracked model runs and artifacts with MLflow and served persisted forecasts through FastAPI. Measured 103.21% daily WAPE for AutoETS and 61.28% WAPE for TSB on seven-day totals in the 500-product cohort.

## Applied AI / Software Engineering internship

**RippleOps | Retail Analytics and Decision Support · React, TypeScript, FastAPI, PostgreSQL, Docker Compose**

- Built dashboards for historical sales, model comparisons, and synthetic inventory planning, backed by typed APIs and a PostgreSQL data model. Added read-only demo controls and a repeatable Docker Compose setup.
- Reduced the 500-product evaluation response from 1.97 MB to 22.4 KB by loading product diagnostics on demand. Added CI for automated tests, builds, and database migrations.

## Longer technical project description

Built RippleOps, an end-to-end retail analytics and forecasting platform using Python, FastAPI, SQLAlchemy, PostgreSQL, React and TypeScript. Implemented transactional, source-hashed workbook ingestion and daily demand aggregates for 1,067,371 historical transaction rows. Compared 11 forecasting candidates across 500 products and three rolling 28-day holdouts, tracking configurations, metrics and model artifacts with MLflow. AutoETS achieved the lowest daily WAPE at 103.21%; TSB led on seven-day totals at 61.28%. Served persisted forecasts through an API and built a synthetic replenishment simulator with lead-time uncertainty, minimum orders and budget constraints. Added container configuration, migrations and CI checks. Results establish a reproducible historical comparison, not commercial savings or production usage.
