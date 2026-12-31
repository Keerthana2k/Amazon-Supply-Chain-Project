# Commit Clock

For each US export air lane, how much cargo space should you book, and should you book it now or wait?

Most forecasting work stops at an accuracy score. Commit Clock goes one step further and asks what the forecast is for.

1. **A range, not a number.** Two models each draw a full range for every month ahead, and the forecast is their average. Chronos-2, an open AI model from Amazon, reads 48 countries together, back to 2004. A second model reads 56 factors, such as flights, prices and economic indicators, and corrects the first where it was wrong in the past.
2. **Prices pick the point.** If late space costs 30% more, the cheapest plan covers demand about 23% of the time and buys the rest late. This is the newsvendor rule.
3. **A clock decides when.** Booking later uses a better forecast, but early space gets dearer. The backtest measures how much a later forecast is worth.
4. **A rival keeps it honest.** Nine simple models, weighted by the cost of their past bookings, book the same months. Both bookings are saved before the month happens and scored later.
5. **A plan for being wrong.** The page prices a miss by when you notice it, says what to do in order, and shows how long misses lasted in the test.

## The whole network

The 18 lanes show the method up close. `pipeline/network.py` applies it to every route from a US airport to another country with at least 5 tonnes a month: 682 routes, 66 airports, 102 countries and about 4,000 open plans. That is 99.8% of US export air cargo.

Nobody can recheck 4,000 plans a month, so the workflow finds the few that matter:

1. **Forecast** every route, and give each month ahead a booking.
2. **Set a safe zone** for each plan. Buying more pays off only below it, and releasing space pays off only above it.
3. **Check** every plan when new data arrives, and work out what changing it should save.
4. **Ask** a person about the plans with the biggest expected savings, 34 this month. Leave the rest alone.
5. **Decide.** The person changes or keeps each plan and can export the list to Excel.

`analysis/excel.py` puts every open plan in an [Excel workbook](site/commit-clock.xlsx) with live formulas, lookups and a pivot table. The daily job rebuilds it when new cargo data arrives, about once a month.

## The operations desk

[`site/desk.html`](https://keerthana2k.github.io/Amazon-Supply-Chain-Project/desk.html) turns the forecast into the daily work of a planning team. It covers the 18 largest destinations in depth and the whole network for plans.

| Tab | Question it answers |
| --- | --- |
| Today | What needs a person this morning, most urgent first? Each item can become an action with an owner and a date. |
| Accuracy | How far off is the forecast, does each step help, and which lanes cost the most? For every lane and month, the miss is split by airline, US airport and kind of flight. Planners can record their own forecast and see later whether it was better. |
| Space | How does planned space compare with the forecast, and where would freighters be fuller than ever? |
| Risks | Which lanes show a warning sign that came before misses in the past? What would hurt most if it failed? |
| What if | What is the best response, lane by lane, if an airport closes, an airline stops or demand jumps? It writes the decision page. |
| Data | Did the newest data pass seven checks? Each failure comes with its SQL and a ticket ready to send. |
| Your cargo | What should one company book? It reads the company's own past tonnes and bookings in the browser. |
| Reports | Daily brief, monthly review, one-page memo, Excel workbook and plain tables. |

How it is built:

- `ops/desk.py` works out accuracy, causes, space and data checks. The checks are the queries in `ops/checks/`. It reads the forecast and never changes it.
- `ops/risks.py` tests six warning signs. `ops/own.py` tests the forecast for one company.
- `ops/reports.py` writes the reports. `ops/workbook.py` rebuilds the Excel workbook when a new month of data arrives.
- `ops/send.py` posts the daily brief to Slack, Teams or Chime. It does nothing until the repository has a secret named `REPORT_WEBHOOK`.

What the tests found:

- **Only one of six warning signs held up.** Lanes where one US airport handles at least half of the cargo missed their 80% range 23% of the time, against a usual 17% (30% against 19% on the practice months). A silent airline, a recent miss, a wide range, a moving forecast or one dominant airline did not warn reliably.
- **One company's cargo.** 77 airlines stood in for companies, because their tonnes are public. Booked three months ahead with late space 30% dearer, the plan cost 19% less than booking the average of the last three months (90% range 13% to 24%). Almost all of that comes from booking by a range. Against the same average with its own range, the gain was 1% and could be chance (-1% to 2%).
- **A likely error in the official data.** In October and November 2025, FedEx's trip report equals its flight-leg report, which normally runs about 15,000 tonnes higher. Transit cargo was probably counted as exports, so those two months look about 5% too high. This is our inference. Nobody has confirmed it, and the forecast is not changed for it.

Limits: actions, prices and uploaded files stay in one browser, and a team shares them by sending a saved log. There is no login and no shared database.

## The control tower and the central database

`site/tower.html` shows live reports from 190 airports in 82 countries on their way into one database, in 3D, with key figures, the slowest reporters and a box for your own SQL.

`python hub/run.py` does the work in under a minute:

1. Seven world regions collect at the same time, each into its own small SQLite file. If one fails, the others carry on, and the next run fetches what was missed.
2. `hub/sql/merge.sql` joins the parts. A late report is filed under the time it describes. A correction replaces the first report. Repeats change nothing.
3. Official cargo, plans and forecasts are added. A revised figure is kept as a new version. 33 European countries add what they counted arriving from the US, and `hub/partners.py` compares both ends.
4. `hub/publish.py` writes the page's data, one CSV for each table, a copy of the database, and two Excel workbooks. One of them fetches new figures each time it opens in Excel for Windows.

The database is kept on the branch `live-data`, always as a single commit. To keep it fresh during a demo, start the workflow "Live session".

**Power BI:** open `powerbi/CommitClock.pbip` in Power BI Desktop and press Refresh. The tables come from the `live-data` branch.

## The page

The page shows this on a live 3D globe with real cargo aircraft, airport delays and sunlight. Those show today's exposure. They do not change the monthly forecast.

A second view tracks simulated containers from truck to flight to delivery, and shows how their scans would narrow the forecast and adjust booked space during the month. A step-by-step view follows one parcel through about 30 scans, from order to delivery, and says what each scan is used for. No container on the page is real, because companies keep parcel scans private.

This is an independent project. It is not affiliated with Amazon and uses no Amazon data.

## The Routes view

On the globe, choose Routes. Each of the 969 lines is one US airport to one airport abroad. Click a line, or search for one, to see that route in any of 24 months:

- tonnes carried, against a year earlier and against any other month you pick
- which airlines carried it, on which aircraft, how many flights, how full, and how long they flew
- what the US flew to that country in that month, by value
- the space planned ahead on that lane
- sample shipments, which are **simulated**

The search box understands places, airport codes, countries, airlines, goods, months and shipment numbers, such as "chips to Taiwan in June" or `SIM-MEMNRT-2609-001`. An address such as `#route=MEM-NRT-2026-09`, `#route=MEM-JP-2026-09` or `#ship=SIM-MEMNRT-2609-001` opens the same thing directly.

Three things to know. Cargo is counted where it was loaded and unloaded, while flights are counted non-stop, so the two can differ when a plane stops on the way. Customs values are by country, not by airport, and they are in dollars, not weight. Planes on the lines show how many were in the air at once on average, not live positions.

`routes/build.py` and `routes/routes.sql` make the files in `site/data/routes/`. They sit apart from `pipeline/`, so changing them never retrains the forecast.

## What it uses

| Feed | Used for | Refresh |
| --- | --- | --- |
| US DOT T-100 market and segment tables | Demand and aircraft capacity, 2004 onward | Checked daily, published monthly about ten weeks late |
| FAA airport status | Tonnes loading at airports with delays now | Every few hours in practice |
| Aviation Weather Center forecasts | Tonnes exposed to bad weather in the next 24 hours | Every few hours in practice |
| adsb.lol aircraft positions (ODbL 1.0) | Cargo aircraft on the globe | Every few hours in practice |
| FRED: fuel, dollar, freight and export prices, trade policy worry, leading indicators | Factors for the second model, saved once a month in `data/drivers.csv` | Monthly |
| Exchange rates by country | Tested daily; used only if they improve the forecast by at least 1% | Daily |

## How it runs

1. `pipeline/fetch_history.py` downloads the DOT files.
2. `pipeline/run_model.py` loads them into DuckDB with the queries in `sql/`, runs the quality checks, the two models (`pipeline/ai.py` and `pipeline/hybrid.py`), the backtest, the study of misses (`pipeline/aftermath.py`) and the forecasts, and adds to the ledger. It then plans the whole network (`pipeline/network.py`). The first run downloads the AI model and can take half an hour. Later runs reuse saved forecasts. If the cargo data, the factors and the code are unchanged, it leaves the forecast as it is; add `--force` to run it anyway.
3. `pipeline/fetch_live.py` turns airport trouble into tonnes at risk on each lane.
4. `pipeline/fetch_planes.py` finds large aircraft of all-cargo airlines.
5. `site/` is a plain web page that reads the results and refreshes itself every five minutes.

```
pip install -r requirements.txt
python pipeline/fetch_history.py
python pipeline/run_model.py
python pipeline/fetch_live.py
python pipeline/fetch_planes.py
python ops/desk.py
python ops/reports.py
python -m http.server -d site
python -m pytest -q
```

## What the backtest shows

Test months are October 2023 to September 2026. The method was chosen on October 2020 to September 2023, then scored once on the test months.

- With late space 30% dearer, booked three months ahead: 32% less avoidable cost than booking the most accurate simple model's forecast (90% range 24% to 39%), and 25% less than booking a plain average of the nine (16% to 32%).
- Against the rival, the nine models weighted by cost, it was 6% cheaper at that price (2% to 11%).
- With late space at double the price, it was 5% cheaper than the plain average (1% to 8%).
- Against the first version, which used Chronos-2 alone on 18 lanes from 2016, it was cheaper at all 54 mixes of price and months ahead, by 4% on average. At 30% dearer and three months ahead the gap was 3% and could be chance (-1% to 6%).
- Its middle forecast was 1% to 5% closer than the plain average. Most of the gain comes from knowing the range.
- Fresher data helps. If last month's cargo were already known, as tracking could allow, avoidable cost one month ahead would fall by 15% (90% range 8% to 20%), and six months ahead by 7% (4% to 11%). This assumes tracking counts the same cargo as the official data.
- The 80% range held the actual figure 79% to 84% of the time.

### How the forecast was chosen

`python analysis/forecast_trials.py` repeats this on the practice months. It never sees the test months.

- Reading 48 countries from 2004 cut the first version's cost by 7%. Adding the factor model and averaging cut it by about 11%. On the test months the total gain was 4%, which is the figure to quote.
- The factor model alone did slightly better than the average on the practice months, but no better than the AI model in 2010 to 2015. The even split is the safer choice.
- Training the factor model on another computer shifts the results slightly. A rerun on GitHub made the test-month saving against the rival 7% instead of 6%. The figures here come from the first scoring.
- Leading economic indicators are the factor that helps most. Without them the gain on the practice months falls from 10.6% to 8.4%. No other group moved it by more than 0.2 points, so each of the others adds little on its own.
- Fine-tuning Chronos-2 was tried with three recipes. None clearly beat leaving it alone. Learned weights, adjusting the range after recent misses, and customs export values did not help either.
- Chronos-3, Amazon's newer model from December 2026, was tried in its mini and small sizes. On its own it cost about 2% more than Chronos-2. Averaged with the factor model it made no real difference. Its [training data](https://huggingface.co/amazon/chronos-3-mini/blob/main/TRAINING_DATA.md) lists the source of our cargo data up to January 2025, so past months may flatter it. Only months after that are a fair test.

### What happens after a miss?

- One booking in ten caused 30% of the avoidable cost, booked three months ahead with late space 30% dearer.
- After a month outside the 80% range, the next month missed the same way 49% of the time, against a usual 10%. It took about six months to fade.
- Checking plans every month won back 22% of the cost of the worst tenth of bookings (11% to 33%), and 9% of all cost (4% to 14%).
- Several of the worst misses line up with an airline that had stopped appearing in the official data, such as Turkish Airlines in March 2026. Nobody has confirmed why.

### Does checking a few plans work?

`pipeline/network.py` replays the same 36 test months, with about 3,300 open plans a month. Late space costs 30% more, the early price rises 0.3% a month, and released space loses 10% of its price. All three are assumptions.

- Changing every plan worth changing cut avoidable cost by 12% (90% range 10% to 14%).
- Checking only 1% of plans, picked by expected saving, kept 88% of that (79% to 100%). Picking the biggest forecast changes kept 58%, the biggest routes 7%, and random plans 2%.
- On the three years before that, which include the pandemic, it was weaker: 1% of plans kept 54% (46% to 62%) and 5% kept 91%. The changes also saved less than expected there, about 101,000 tonnes against 194,000. `python analysis/network_earlier.py` repeats this.
- The new forecast made no real difference on single airport routes. Their ranges are scaled to add up to the country forecast, so the two views agree.

Reviewing only exceptions is common practice, and so is planning by cost. Ranking air cargo space plans by the expected saving of a change, then testing how little checking is enough, is a new combination as far as we could find.

## Limits

- The plans in the network view are what this system would hold today if it had run all along. They are not any company's bookings.

- The data covers all airlines and all cargo, not any one shipper's parcels.
- Some airlines' reports appear to be missing. Cargojet shows no cargo since February 2025 and Cargolux none since January 2026, though both still fly here. Cargojet carried about 18% of Mexico, 19% of Canada and 26% of Peru before that, so those forecasts are likely too low. `python analysis/mistakes.py` lists the gaps and the worst misses. The page's alarm lists silent airlines and checks them against the live aircraft feed. It flags forecasts and never changes them.
- It records cargo carried, not cargo that found no space.
- Late prices and the monthly price rise are assumptions the reader sets.
- We cannot prove that Chronos-2 never saw similar data when Amazon trained it.
- Aircraft over open ocean are often missing, because ground receivers cannot hear them.
- The world factors in `data/drivers.csv` are saved as they stood when each forecast could have been made. Leading indicators have saved versions only from July 2018, so older months use those versions.
- The backtest uses revised cargo data and assumes the current publication delay.

## Hosting

`.github/workflows/update.yml` asks GitHub to refresh the live feeds every 30 minutes and the forecast once a day. GitHub often delays scheduled jobs, so expect a refresh every few hours. Press "Run workflow" on the Actions page for one at once. The job then puts the page on GitHub Pages at https://keerthana2k.github.io/Amazon-Supply-Chain-Project/. GitHub Pages must use GitHub Actions as its source.

## Credits

Earth and relief images: NASA, as packaged by three-globe (MIT). Country borders: Natural Earth, as packaged by world-atlas (ISC). Typeface: B612, drawn for aircraft cockpits (OFL 1.1). 3D library: three.js (MIT). Aircraft data: adsb.lol contributors (ODbL 1.0). Forecast models: Chronos-2 (Apache 2.0) and LightGBM (MIT). World factors: FRED, Federal Reserve Bank of St. Louis, with series from the US Energy Information Administration, the Federal Reserve Board, the Bureau of Labor Statistics, the OECD, and Baker, Bloom and Davis (trade policy uncertainty).

## The same design on AWS

DuckDB SQL maps to Athena or Redshift, the scheduled jobs to EventBridge and Lambda, the data files to S3, and the dashboard to QuickSight.
