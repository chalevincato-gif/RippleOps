# RippleOps demo script

## Before recording

Start the prepared demo and run `python -m rippleops.cli demo-check` in the API environment. Open Overview, Demand forecasting, Model evaluation, and Inventory analysis in separate tabs. Choose a forecast product with visible historical demand and prediction bands. Keep the release README open to its architecture diagram. [Demo setup](DEMO_GUIDE.md)

## 2:35 walkthrough

| Time | Show | Say |
| --- | --- | --- |
| 0:00–0:28 | Overview, historical totals and monthly sales | “RippleOps turns the UCI Online Retail II workbook into a retail analytics and forecasting dashboard. The pipeline imported 1,067,371 transaction rows. The source history ends on December 9, 2011. I can narrow the date range to inspect historical sales and product demand.” |
| 0:28–0:53 | Demand forecasting, selected product and shaded band | “This chart separates recorded demand, backtest predictions, and the 28-day forecast beyond the end of the workbook. Switch the model to compare candidates for this product. The shaded band shows uncertainty around the forecast.” |
| 0:53–1:25 | Model evaluation, daily and weekly WAPE, cohort coverage | “I compared 11 candidates with three 28-day rolling-origin holdouts. On 100 products, AutoETS had the lowest daily WAPE at 97.39%. TSB had the lowest WAPE on seven-day totals at 58.02%. Those targets use different time resolutions. The daily error remains large, especially for sparse products.” |
| 1:25–2:00 | Inventory analysis, change assumed stock or lead time | “The simulator combines a demand forecast with synthetic stock, lead time, order minimums, and purchasing costs. Changing the inputs changes the suggested purchase quantity and scenario outcomes. The workbook supplies historical sales. The inventory scenarios use assumptions and do not measure real savings.” |
| 2:00–2:35 | README architecture diagram | “The importer cleans source rows and materializes product-day aggregates. Training reads the aggregates, evaluates models on historical folds, and logs metrics and artifacts with MLflow. FastAPI serves persisted results to React. The demo uses those saved results and allows simulations while administrative writes are disabled.” |

## Screenshot checklist

- [ ] Overview shows the date filter, historical summaries, and monthly trend after loading completes.
- [ ] Demand forecasting shows the selected product, model, dates, and legend for actuals, forecasts, and uncertainty.
- [ ] Model evaluation shows the run, cohort coverage, and labelled daily and weekly metrics.
- [ ] Inventory analysis shows the synthetic-assumption labels, edited inputs, and simulated outcomes together.
- [ ] Captures use one viewport and show no tokens, database URLs, local paths, browser notifications, or source rows containing customer identifiers.
- [ ] Confirm each image matches the prepared run described in its caption. Link only captures that exist.

Use the existing browser or operating system capture tool. Keep chart labels legible at README width. [Capture guidance](DEMO_GUIDE.md#walkthrough-and-screenshot-capture)

## Two-minute product demonstration

| Time | Show and narration |
| --- | --- |
| 0:00–0:25 | Overview: “RippleOps helps an analyst explore retail sales, compare demand forecasts and inspect purchasing scenarios. It imported 1,067,371 historical transaction rows from UCI Online Retail II. History ends on 9 December 2011.” |
| 0:25–0:50 | Forecast: “Choose a product and compare recorded demand, held-out predictions and the 28-day future forecast. The shaded interval communicates uncertainty. These future dates follow the historical workbook, rather than today's calendar.” |
| 0:50–1:15 | Evaluation: “Eleven candidates were compared using three rolling 28-day holdouts. AutoETS led daily WAPE, reaching 103.21% on 500 products. Being the best candidate still leaves substantial error. TSB led seven-day totals; that is a different evaluation target.” |
| 1:15–1:40 | Inventory: “Change assumed stock or lead time to see the suggested order and simulated shortages. Stock, supplier conditions and costs are synthetic. This demonstrates decision logic and provides no evidence of real business savings.” |
| 1:40–2:00 | Architecture: “Python imports and aggregates the workbook. Training logs metrics and artifacts with MLflow. PostgreSQL stores results, FastAPI exposes them and React displays them. The read-only demo uses saved forecasts and blocks administrative writes.” |
