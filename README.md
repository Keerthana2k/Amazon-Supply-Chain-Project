# Commit Clock

For each US export air lane, how much cargo space should you book, and should you book it now or wait?

Most forecasting work stops at an accuracy score. Commit Clock goes one step further and asks what the forecast is for.

1. **A range, not a number.** Chronos-2, an open AI forecasting model from Amazon, reads the history of all 18 lanes together and gives a full range for each month ahead.
2. **Prices pick the point.** If late space costs 30% more, the cheapest plan covers demand about 23% of the time and buys the rest late. This is the newsvendor rule.
3. **A clock decides when.** Booking later uses a better forecast, but early space gets dearer. The backtest measures how much a later forecast is worth.
4. **A rival keeps it honest.** Nine simple models, weighted by the cost of their past bookings, book the same months. Both bookings are saved before the month happens and scored later.

## The whole network

The 18 lanes show the method up close. `pipeline/network.py` applies it to every route from a US airport to another country with at least 5 tonnes a month: 682 routes, 66 airports, 102 countries and about 4,000 open plans. That is 99.8% of US export air cargo.

Nobody can recheck 4,000 plans a month, so the workflow finds the few that matter:

1. **Forecast** every route, and give each month ahead a booking.
2. **Set a safe zone** for each plan. Buying more pays off only below it, and releasing space pays off only above it.
3. **Check** every plan when new data arrives, and work out what changing it should save.
4. **Ask** a person about the plans with the biggest expected savings, 34 this month. Leave the rest alone.
5. **Decide.** The person changes or keeps each plan and can export the list to Excel.

`analysis/excel.py` puts every open plan in an [Excel workbook](site/commit-clock.xlsx) with live formulas, lookups and a pivot table. It is rebuilt by hand when new cargo data arrives, about once a month.

## The page

The page shows this on a live 3D globe with real cargo aircraft, airport delays and sunlight. Those show today's exposure. They do not change the monthly forecast.

A second view tracks simulated containers from truck to flight to delivery, and shows how their scans would narrow the forecast and adjust booked space during the month. A step-by-step view follows one parcel through about 30 scans, from order to delivery, and says what each scan is used for. No container on the page is real, because companies keep parcel scans private.

This is an independent project. It is not affiliated with Amazon and uses no Amazon data.

## What it uses

| Feed | Used for | Refresh |
| --- | --- | --- |
| US DOT T-100 market and segment tables | Demand and aircraft capacity, 2016 onward | Checked daily, published monthly about ten weeks late |
| FAA airport status | Tonnes loading at airports with delays now | Every few hours in practice |
| Aviation Weather Center forecasts | Tonnes exposed to bad weather in the next 24 hours | Every few hours in practice |
| adsb.lol aircraft positions (ODbL 1.0) | Cargo aircraft on the globe | Every few hours in practice |
| Exchange rates | Tested daily; used only if they improve the forecast by at least 1% | Daily |

## How it runs

1. `pipeline/fetch_history.py` downloads the DOT files.
2. `pipeline/run_model.py` loads them into DuckDB with the queries in `sql/`, runs the quality checks, the AI model (`pipeline/ai.py`), the backtest and the forecasts, and adds to the ledger. It then plans the whole network (`pipeline/network.py`). The first run downloads the AI model and can take ten minutes or more. Later runs reuse saved forecasts.
3. `pipeline/fetch_live.py` turns airport trouble into tonnes at risk on each lane.
4. `pipeline/fetch_planes.py` finds large aircraft of all-cargo airlines.
5. `site/` is a plain web page that reads the results and refreshes itself every five minutes.

```
pip install -r requirements.txt
python pipeline/fetch_history.py
python pipeline/run_model.py
python pipeline/fetch_live.py
python pipeline/fetch_planes.py
python -m http.server -d site
python -m pytest -q
```

## What the backtest shows

Test months are October 2023 to September 2026. The AI method was chosen on October 2020 to September 2023.

- With late space 30% dearer, booked three months ahead: 30% less avoidable cost than booking the most accurate simple model's forecast (90% range 22% to 37%), and 23% less than booking a plain average of the nine (14% to 29%).
- Against the rival, the nine models weighted by cost, it was 4% cheaper at that price. That gap could be chance (90% range -1% to 8%).
- With late space at double the price, it was about level with the plain average.
- Its single best guess was no more accurate than that average. The gain comes from knowing the range.
- Fresher data helps. If last month's cargo were already known, as tracking could allow, avoidable cost one month ahead would fall by 15% (90% range 8% to 20%), and six months ahead by 6% (4% to 9%). This assumes tracking counts the same cargo as the official data.
- The 80% range held the actual figure 77% to 80% of the time.

### Does checking a few plans work?

`pipeline/network.py` replays the same 36 test months, with about 3,300 open plans a month. Late space costs 30% more, the early price rises 0.3% a month, and released space loses 10% of its price. All three are assumptions.

- Changing every plan worth changing cut avoidable cost by 13% (90% range 11% to 15%).
- Checking only 1% of plans, picked by expected saving, kept 89% of that (81% to 97%). Picking the biggest forecast changes kept 59%, the biggest routes 9%, and random plans 2%.
- On the three years before that, which include the pandemic, it was weaker: 1% of plans kept 57% (50% to 64%) and 5% kept 90%. The changes also saved less than expected there, about 115,000 tonnes against 189,000. `python analysis/network_earlier.py` repeats this.

Reviewing only exceptions is common practice, and so is planning by cost. Ranking air cargo space plans by the expected saving of a change, then testing how little checking is enough, is a new combination as far as we could find.

## Limits

- The plans in the network view are what this system would hold today if it had run all along. They are not any company's bookings.

- The data covers all airlines and all cargo, not any one shipper's parcels.
- Some airlines' reports appear to be missing. Cargojet shows no cargo since February 2025 and Cargolux none since January 2026, though both still fly here. Cargojet carried about 18% of Mexico, 19% of Canada and 26% of Peru before that, so those forecasts are likely too low. `python analysis/mistakes.py` lists the gaps and the worst misses. The page's alarm lists silent airlines and checks them against the live aircraft feed. It flags forecasts and never changes them.
- It records cargo carried, not cargo that found no space.
- Late prices and the monthly price rise are assumptions the reader sets.
- We cannot prove that Chronos-2 never saw similar data when Amazon trained it.
- Aircraft over open ocean are often missing, because ground receivers cannot hear them.
- The backtest uses revised data and assumes the current publication delay.

## Hosting

`.github/workflows/update.yml` asks GitHub to refresh the live feeds every 30 minutes and the forecast once a day. GitHub often delays scheduled jobs, so expect a refresh every few hours. Press "Run workflow" on the Actions page for one at once. The job then puts the page on GitHub Pages at https://keerthana2k.github.io/Amazon-Supply-Chain-Project/. GitHub Pages must use GitHub Actions as its source.

## Credits

Earth and relief images: NASA, as packaged by three-globe (MIT). Country borders: Natural Earth, as packaged by world-atlas (ISC). Typeface: B612, drawn for aircraft cockpits (OFL 1.1). 3D library: three.js (MIT). Aircraft data: adsb.lol contributors (ODbL 1.0). Forecast model: Chronos-2 (Apache 2.0).

## The same design on AWS

DuckDB SQL maps to Athena or Redshift, the scheduled jobs to EventBridge and Lambda, the data files to S3, and the dashboard to QuickSight.
