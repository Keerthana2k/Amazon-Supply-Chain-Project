# Commit Clock

For each US export air lane, how much cargo space should you book, and should you book it now or wait?

Most forecasting work stops at an accuracy score. Commit Clock scores forecasts by the cost of the booking they lead to, then uses the same score to decide when waiting stops paying.

This is an independent project. It is not affiliated with Amazon and uses no Amazon data.

## What it uses

| Feed | Used for | Refresh |
| --- | --- | --- |
| US DOT T-100 market and segment tables | Demand and aircraft capacity, 2016 onward | Checked daily, published monthly about ten weeks late |
| FAA airport status | Tonnes loading at airports with delays now | Every 15 minutes or so, once hosted |
| Aviation Weather Center forecasts | Tonnes exposed to bad weather in the next 24 hours | Every 15 minutes or so, once hosted |
| Exchange rates | Tested daily; used only if they improve the forecast by at least 1% | Daily |

## How it runs

1. `pipeline/fetch_history.py` downloads the DOT files.
2. `pipeline/run_model.py` loads them into DuckDB with the queries in `sql/`, runs the quality checks, the backtest and the forecasts, and adds to the ledger.
3. `pipeline/fetch_live.py` turns airport trouble into tonnes at risk on each lane.
4. `site/` is a plain web page that reads the results and refreshes itself every five minutes.

```
pip install -r requirements.txt
python pipeline/fetch_history.py
python pipeline/run_model.py
python pipeline/fetch_live.py
python -m http.server -d site
python -m pytest -q
```

## What the backtest shows

Test months are October 2023 to September 2026. Two settings were chosen on October 2020 to September 2023; the rest were fixed at the start.

- With late space 30% dearer and booking three months ahead, avoidable cost was 27% lower than booking the most accurate model's forecast, and 19% lower than booking a plain average of all nine models.
- With late space about twice the price, the plain average was 3% to 5% better than this method.
- The 80% forecast range held the actual figure about 78% of the time.

## Limits

- The data covers all airlines and all cargo, not any one shipper's parcels.
- It records cargo carried, not cargo that found no space.
- Late prices and the monthly price rise are assumptions the reader sets.
- The backtest uses revised data and assumes the current publication delay.

## Hosting

`deploy/github-pages.yml` is a scheduled update job for GitHub. It is not switched on yet. To use it, enable Pages with GitHub Actions as the source, then copy the file to `.github/workflows/update.yml`.

## The same design on AWS

DuckDB SQL maps to Athena or Redshift, the scheduled jobs to EventBridge and Lambda, the data files to S3, and the dashboard to QuickSight.
