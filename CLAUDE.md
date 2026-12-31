# Commit Clock: context for Claude

## Goal

A public, live dashboard for US export air cargo. For each destination country it answers two questions: how much space to book, and whether to book now or wait. It plans the whole US network (682 routes, about 4,000 open plans) and finds the few plans worth a person's time. The main view is a live 3D globe, but the focus is the forecast and how it was made. It should be novel, honest about its limits, and easy to explain aloud in two minutes.

## Scope for January 2, 2027

In: the whole-network workflow (built), the simulated container tracking (built), the hosted globe and forecast page, scheduled updates, an Excel version of the board, a one-page memo, and a two-minute walkthrough.
Added on December 27, on request: a hybrid forecast that reads the factors, and a view of what happens after a miss.
Added on December 27, on request: the operations desk (`site/desk.html`), with automatic reports.
Added on December 31, on request: the central database and the control tower (`hub/`, `site/tower.html`), live Excel and a Power BI project.
Out: any further models, logins, paid data, a move to AWS.

## Decisions already made

- Judge forecasts by the cost of the booking they lead to (regret), not by accuracy alone.
- Demand comes from the DOT T-100 **market** table and capacity from the **segment** table. Summing flight legs overstates demand, because Asian freighters refuel in Anchorage.
- Live aircraft, airport and weather feeds show cargo exposed today. They do not change the monthly forecast, and the page must not imply that they do.
- A live signal enters the forecast only if it cuts backtest error by at least 1%. Exchange rates failed this test and are left out. Live flight activity was also tested: even perfect flight data did not help. Do not retry it.
- The forecast is a hybrid (`pipeline/hybrid.py`): half Chronos-2 with its published weights, reading 48 countries together from 2004, and half that same range corrected by a LightGBM quantile model that reads 56 factors. It was chosen on the development months and frozen before the test months were scored, once. Do not score variants on the test months.
- Tried on the development months and rejected: Chronos-3 mini and small (about 2% dearer than Chronos-2 alone, no real change in the average; its training data lists our data source up to January 2025, so past months may flatter it), fine-tuning Chronos-2 (three recipes), learned weights, adjusting the range after recent misses, calendar or economic series fed straight into Chronos-2, and customs export values for the newest month. `python analysis/forecast_trials.py` repeats the main ones.
- `data/drivers.csv` holds the world factors as they stood in each decision month. It is append-only. Never refill it with today's revised figures, because that would leak the future into the backtest.
- Airport routes are scaled to add up to their country's forecast (`add_up` in `pipeline/network.py`).
- Container tracking on the page is simulated (`site/track.js`, `site/tracking.js`; the parcel's steps are in `site/journey.js` and drawn by `site/inside.js`), because companies keep parcel scans private. Always label it as simulated, and never quote its numbers as results.
- The section comparing this with Amazon uses only what Amazon has published, with links. Its internal export tools are not public. Do not guess at them.
- Scans adjust space inside the month. They do not change the monthly forecast. The one real result here is the value of fresher data, below.
- Tested on the development months and rejected: filling in silent airlines, correcting recent bias, and widening ranges lane by lane. None helped consistently, so do not retry them without a new reason.
- Whole network (`pipeline/network.py`, `site/network.js`): plans are ranked by the expected saving of changing them. This is the workflow idea to lead with. Reviewers' choices stay in the browser and are not scored. The plans are practice plans, never a company's bookings.
- `run_model.py` stops early when the cargo data, the factors and the code are all unchanged (`inputs`), because another computer trains slightly different trees and moves the test figures by a few tenths of a point. The figures quoted here come from the first scoring. A change to any file in `pipeline/` or `sql/` makes the next daily run recompute them.
- The ledger (`site/data/ledger.json`) is append-only. Never edit or delete a saved forecast. Only add the actual figure.
- Routes view (`site/routes.js`, `site/search.js`, `site/ship.js`, built by `routes/`): official monthly facts for 969 airport pairs, 24 months of detail and 36 of totals. Shipments numbered `SIM-` are simulated and worked out from their own number, so nothing is stored. Always label them. The airline, aircraft and mix of goods are drawn from real data, and everything else about them is made up.
- `data/goods.csv` is US export value by air, in thousands of dollars, by month, country and Census HS code (`exports/hs`, `AIR_VAL_MO`). It runs from October 2024 to September 2026. The Census API needs a key, so new months are added by hand. Until then the page uses the latest month it has and says so. Chapter 88 is left out because whole aircraft that fly themselves abroad count as air exports; 8807 is parts only.
- The page's look: a dark window for the globe, then white pages like an aviation chart. Blue always means the safe zone and pink always means a plan that needs a person. On the globe, each post shows the forecast range, the safe zone and the plan. `site/data/plans.json` holds every plan for the dot chart.
- The site is plain HTML with no build step. three.js is saved in `site/vendor/`.

- Operations desk (`site/desk.html`, `site/desk.js`, Python in `ops/`): reads the saved forecast and never changes it. Keep its code out of `pipeline/` and `sql/`, because an edit there retrains the forecast. Actions, prices and uploaded files stay in the browser.
- The desk's risk signs are fixed (`ops/risks.py`). They were set before scoring, and a sign counts as proven only if it held in both periods. Do not tune them on the test months.
- The forecast for one company (`ops/own.py`) was chosen on the practice months from six methods, then scored once.

- Central database (`hub/`): seven world regions collect live airport reports by themselves, each into its own SQLite file, and `hub/sql/merge.sql` joins them. Keep it out of `pipeline/` and `sql/`. It reads the forecast and never changes it.
- Three times are kept for each report: when it happened, when the source had it, and when we loaded it. Late means more than 15 minutes. A correction replaces a report. A revised cargo figure is a new version, and the old one stays.
- The database lives on the branch `live-data`, which `hub/sync.sh` overwrites with a single commit on every update. Never merge that branch, and never put anything else on it. `site/data/hub/` is not committed.
- Before a demo, start the workflow "Live session". It updates the database every ten minutes for one to four hours.
- Both ends (`hub/partners.py`): what 33 European countries count as unloaded from the US, against the US figures. A gap is flagged when the US figure is under 70% of what the other side implies and at least 500 tonnes short. These limits were set after a first look at nine countries and not adjusted since.
- `powerbi/` is written by `hub/powerbi.py`. Do not edit it by hand. It was checked with Microsoft's own library and file schemas, but not yet opened in Power BI Desktop. The refreshing workbook was not yet opened in Excel for Windows.

## Method

1. Chronos-2 (`pipeline/ai.py`) reads 48 countries together and gives 19 points of the range for each month ahead. The factor model (`pipeline/hybrid.py`) learns from 78 countries where that range was too high or too low. The forecast is the average of the two, point by point. It is trained again every 12 months on published months only.
2. The booking is the point where demand is covered (late price - 1) / late price of the time. At 30% dearer, that is 23%.
3. Rival: nine simple forecasters at eleven booking levels, weighted by recent regret (`pool_booking` in `pipeline/model.py`).
4. Regret = booked + premium x shortfall - demand. Unused space is wasted.
5. Regret at one to six months ahead gives the value of waiting. The page compares it with the price rise the reader sets.
6. `pipeline/aftermath.py` measures what follows a miss: size, cost, how long it lasts, and what monthly checks win back.
7. The ledger saves our booking and the rival booking, to be scored when official figures arrive.

Whole network: each plan is made six months ahead and has a safe zone. Below it, buying more pays. Above it, releasing pays. Each month `review` finds the best change to every plan and its expected saving, and `replay` tests which plans a person should check.

Do not tune anything on the test months, October 2023 to September 2026.

Container tracking: the hidden total is drawn from the AI's range. Each day's scans are compared with the usual pace, and the range is updated by how well each possible total explains them. Buy space at least nine in ten outcomes need. Release space at least nine in ten would leave empty.

## Results to state accurately

- With late space 30% dearer, booked three months ahead: 32% less avoidable cost than booking the most accurate simple model's forecast (90% range 24% to 39%), and 25% less than booking a plain average of the nine (16% to 32%).
- Against the rival, the nine models weighted by cost, it was 6% cheaper at that price (2% to 11%).
- Against the first version (Chronos-2 alone, 18 lanes from 2016), it was cheaper at all 54 mixes of price and months ahead, by 4% on average. At that one price the gap was 3% and could be chance (-1% to 6%). On the development months the gain was 11%. Quote the 4%.
- Leading economic indicators help most: without them the development gain falls from 10.6% to 8.4%. Every other factor group adds 0.2 points or less on its own.
- With late space at double the price, it was 5% cheaper than the plain average (1% to 8%).
- Its middle forecast was 1% to 5% closer than that average. Most of the gain comes from knowing the range.
- The 80% range held the actual figure 79% to 84% of the time.
- After a miss: one booking in ten caused 30% of the cost. The next month missed the same way 49% of the time, against a usual 10%, fading over about six months. Monthly checks won back 22% of the cost of the worst tenth (11% to 33%) and 9% of all cost (4% to 14%).
- Fresher data (`value_of_fresh_data` in `pipeline/model.py`): if last month's cargo were already known, avoidable cost one month ahead would fall by 15% (90% range 8% to 20%), and six months ahead by 7% (4% to 11%). Late space 30% dearer, same test months. It assumes tracking counts the same cargo as the official data.
- Whole network, 36 test months, late space 30% dearer, price rise 0.3% a month, 10% lost on released space: changing every plan worth changing cut avoidable cost by 12% (10% to 14%). Checking 1% of plans by expected saving kept 88% of that (79% to 100%), against 58% for the biggest forecast changes, 7% for the biggest routes and 2% at random.
- On October 2020 to September 2023 the same 1% kept 54% (46% to 62%), against 21% for the biggest forecast changes. Always say so with the 88%.
- The hybrid made no real difference on single airport routes.
- Operations desk: one of six warning signs held up. Lanes with one US airport handling half or more of the cargo missed 23% of the time, against 17% (practice months 30% against 19%).
- One company's cargo, tested on 77 airlines, three months ahead, late space 30% dearer: 19% less than booking its recent average (13% to 24%). Almost all of it comes from using a range. Against the same average with a range it was 1% and could be chance. Always say both.
- Both ends of the route: Luxembourg counted 9,796 tonnes arriving from the US in September 2026, and the US data holds 779. About 8,650 tonnes are probably missing, 3% of all US export cargo. The same gap shows in August to October 2025 and every month since January 2026. It fits Cargolux, whose reports stopped. In March 2026 Türkiye shows a gap of about 8,600 tonnes. Say probably: the US department has not confirmed it.
- Call it a new combination of known ideas, not a first.

## Data caveats

- All airlines and all cargo. Never present it as any one company's volumes.
- Monthly, and published about ten weeks after the month ends.
- Some airlines' reports appear to be missing. Cargojet shows no cargo since February 2025 and Cargolux none since January 2026, though both still fly here. Cargojet carried about 18% of Mexico, 19% of Canada and 26% of Peru before that, so those forecasts are likely too low. `python analysis/mistakes.py` lists the gaps and the worst misses. The page's alarm lists silent airlines and checks them against the live aircraft feed. It flags forecasts and never changes them.
- FedEx's market report equals its segment report in October and November 2025. Exports probably look about 15,000 tonnes a month (5%) too high. Inferred, not confirmed. The forecast is not changed for it, and some misses in those months are partly this.
- Cargo carried, not cargo that found no space.
- Prices on the page are the reader's assumptions.
- Some transit cargo remains, most visibly Mexico via Anchorage.
- The backtest uses today's revised cargo data and assumes the current publication delay.
- Census code 9880 (low-value exports) is estimated from past ratios. Do not use it as evidence of a change.
- OpenSky aircraft positions refused our server. The FAA and weather sites do not allow direct browser calls, so a scheduled job fetches them. Aircraft come from adsb.lol, which allows 500 requests a day; each update uses six.

## Run it

```
pip install -r requirements.txt
python pipeline/fetch_history.py    # DOT files, a few minutes the first time
python pipeline/run_model.py        # SQL, checks, backtest, forecasts, ledger
python pipeline/fetch_live.py       # airport status and weather
python pipeline/fetch_planes.py     # cargo aircraft positions
python ops/desk.py                  # the operations desk: accuracy, causes, risks, data checks
python hub/run.py                   # the central database, the live workbook and the Power BI tables
python ops/reports.py               # daily brief, monthly review, memo, plain tables
python -m http.server -d site       # open http://localhost:8000
python -m pytest -q
```

Rerun the tests after changing anything in `pipeline/`. `test_no_peeking`, `test_ai_no_peeking` and `test_hybrid_no_peeking` guard against using data that was not yet published.

## Status

Done: data pipeline, SQL quality checks, hybrid forecast and rival, backtest, the view of what happens after a miss, globe page, whole-network view and workflow, simulated container tracking, tests, and the update job in `.github/workflows/update.yml`.
Hosting: the page address is https://keerthana2k.github.io/Amazon-Supply-Chain-Project/. It went live on December 24, 2026. FAA, weather and adsb.lol accept requests from GitHub.
Excel: `analysis/excel.py` builds `site/commit-clock.xlsx`. `ops/workbook.py` rebuilds and recalculates it, and the daily job runs that when `data_through` changes. Its plans must match the page, so airport ranges are scaled with `add_up` there too.
Next: the walkthrough. The one-page memo is written outside this repository.

## Working rules

- Several people and Claude sessions edit this repository. Pull before starting, and keep changes small.
- The code may be public. Keep personal details and private plans out of files and commit messages.
- Write for readers new to air cargo: short sentences and plain words.
