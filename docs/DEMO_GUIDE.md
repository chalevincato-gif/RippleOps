# Demo guide

Prepare a clean demo once before recording or presenting. Follow the [README Docker commands](../README.md#docker) to provision PostgreSQL, run migrations, acquire and import the workbook, then explicitly train the 100-product benchmark. The same setup commands work in a [local development environment](DEVELOPMENT.md). Run `python -m rippleops.cli demo-check` in the API environment to confirm saved analytics, forecasts, and model scores exist.

Keep the prepared volumes. Start the stack with `docker compose up -d` and open http://localhost:8080. No workbook download, import, or training is needed on subsequent starts. The dashboard uses the persisted forecasts even when local serialized models are absent. A fresh environment can reproduce the setup from the workbook; no model weight or dataset download is bundled in the images.

## Walkthrough and screenshot capture

1. Open Overview at `/#overview` and show historical totals and the monthly trend.
2. Open Demand forecasting at `/#forecast`. Choose a product and show the historical demand, held-out forecasts and future prediction bands.
3. Open Model evaluation at `/#models`. Show revenue coverage, daily and weekly WAPE, and why AutoETS remained the best overall daily model.
4. Open Inventory analysis at `/#inventory`. Change assumed stock or lead time and show the resulting budget impact and simulated stockout or excess-stock scenarios.

For portfolio screenshots, use a prepared demo on a 1440 × 900 viewport, wait for each page to finish loading, and use your browser's screenshot feature or OS capture tool. Capture the charts and labels together. Use synthetic scenario inputs and keep tokens, system paths, and database settings out of frame. Store shareable screenshots separately or add optimized images under docs only when they have been captured.
