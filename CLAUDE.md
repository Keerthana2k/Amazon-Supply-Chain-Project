# Commit Clock: context for Claude

## Goal

A public, live dashboard for US export air cargo. For each destination country it answers two questions: how much space to book, and whether to book now or wait. It plans the whole US network (682 routes, about 4,000 open plans) and finds the few plans worth a person's time. The main view is a live 3D globe, but the focus is the forecast and how it was made. It should be novel, honest about its limits, and easy to explain aloud in two minutes.

## Scope for January 2, 2027

In: the whole-network workflow (built), the simulated container tracking (built), the hosted globe and forecast page, scheduled updates, an Excel version of the board, a one-page memo, and a two-minute walkthrough.
Out: training or adding more models, logins, paid data, a move to AWS. Stop adding features on December 29.

## Decisions already made

- Judge forecasts by the cost of the booking they lead to (regret), not by accuracy alone.
- Demand comes from the DOT T-100 **market** table and capacity from the **segment** table. Summing flight legs overstates demand, because Asian freighters refuel in Anchorage.
- Live aircraft, airport and weather feeds show cargo exposed today. They do not change the monthly forecast, and the page must not imply that they do.
- A live signal enters the forecast only if it cuts backtest error by at least 1%. Exchange rates failed this test and are left out. Live flight activity was also tested: even perfect flight data did not help. Do not retry it.
- The AI model is Chronos-2 with its published weights, chosen on the development months. Mixing it half and half with the rival scored slightly better on the test months, but that was seen only afterwards, so it is not used.
- Container tracking on the page is simulated (`site/track.js`, `site/tracking.js`; the parcel's steps are in `site/journey.js` and drawn by `site/inside.js`), because companies keep parcel scans private. Always label it as simulated, and never quote its numbers as results.
- The section comparing this with Amazon uses only what Amazon has published, with links. Its internal export tools are not public. Do not guess at them.
- Scans adjust space inside the month. They do not change the monthly forecast. The one real result here is the value of fresher data, below.
- Tested on the development months and rejected: filling in silent airlines, correcting recent bias, and widening ranges lane by lane. None helped consistently, so do not retry them without a new reason.
- Whole network (`pipeline/network.py`, `site/network.js`): plans are ranked by the expected saving of changing them. This is the workflow idea to lead with. Reviewers' choices stay in the browser and are not scored. The plans are practice plans, never a company's bookings.
- The ledger (`site/data/ledger.json`) is append-only. Never edit or delete a saved forecast. Only add the actual figure.
- The page's look: a dark window for the globe, then white pages like an aviation chart. Blue always means the safe zone and pink always means a plan that needs a person. On the globe, each post shows the forecast range, the safe zone and the plan. `site/data/plans.json` holds every plan for the dot chart.
- The site is plain HTML with no build step. three.js is saved in `site/vendor/`.

## Method

1. Chronos-2 (`pipeline/ai.py`) reads all 18 lanes together and gives 19 points of the range for each month ahead.
2. The booking is the point where demand is covered (late price - 1) / late price of the time. At 30% dearer, that is 23%.
3. Rival: nine simple forecasters at eleven booking levels, weighted by recent regret (`pool_booking` in `pipeline/model.py`).
4. Regret = booked + premium x shortfall - demand. Unused space is wasted.
5. Regret at one to six months ahead gives the value of waiting. The page compares it with the price rise the reader sets.
6. The ledger saves the AI booking and the rival booking, to be scored when official figures arrive.

Whole network: each plan is made six months ahead and has a safe zone. Below it, buying more pays. Above it, releasing pays. Each month `review` finds the best change to every plan and its expected saving, and `replay` tests which plans a person should check.

Do not tune anything on the test months, October 2023 to September 2026.

Container tracking: the hidden total is drawn from the AI's range. Each day's scans are compared with the usual pace, and the range is updated by how well each possible total explains them. Buy space at least nine in ten outcomes need. Release space at least nine in ten would leave empty.

## Results to state accurately

- With late space 30% dearer, booked three months ahead: 30% less avoidable cost than booking the most accurate simple model's forecast (90% range 22% to 37%), and 23% less than booking a plain average of the nine (14% to 29%).
- Against the rival, the nine models weighted by cost, it was 4% cheaper at that price. That gap could be chance (90% range -1% to 8%).
- With late space at double the price, it was about level with the plain average.
- Its single best guess was no more accurate than that average. The gain comes from knowing the range.
- The 80% range held the actual figure 77% to 80% of the time.
- Fresher data (`value_of_fresh_data` in `pipeline/model.py`): if last month's cargo were already known, avoidable cost one month ahead would fall by 15% (90% range 8% to 20%), and six months ahead by 6% (4% to 9%). Late space 30% dearer, same test months. It assumes tracking counts the same cargo as the official data.
- Whole network, 36 test months, late space 30% dearer, price rise 0.3% a month, 10% lost on released space: changing every plan worth changing cut avoidable cost by 13% (11% to 15%). Checking 1% of plans by expected saving kept 89% of that (81% to 97%), against 59% for the biggest forecast changes, 9% for the biggest routes and 2% at random.
- On October 2020 to September 2023 the same 1% kept 57% (50% to 64%), against 27% for the biggest forecast changes. Always say so with the 89%.
- Call it a new combination of known ideas, not a first.

## Data caveats

- All airlines and all cargo. Never present it as any one company's volumes.
- Monthly, and published about ten weeks after the month ends.
- Some airlines' reports appear to be missing. Cargojet shows no cargo since February 2025 and Cargolux none since January 2026, though both still fly here. Cargojet carried about 18% of Mexico, 19% of Canada and 26% of Peru before that, so those forecasts are likely too low. `python analysis/mistakes.py` lists the gaps and the worst misses. The page's alarm lists silent airlines and checks them against the live aircraft feed. It flags forecasts and never changes them.
- Cargo carried, not cargo that found no space.
- Prices on the page are the reader's assumptions.
- Some transit cargo remains, most visibly Mexico via Anchorage.
- The backtest uses today's revised data and assumes the current publication delay.
- Census code 9880 (low-value exports) is estimated from past ratios. Do not use it as evidence of a change.
- OpenSky aircraft positions refused our server. The FAA and weather sites do not allow direct browser calls, so a scheduled job fetches them. Aircraft come from adsb.lol, which allows 500 requests a day; each update uses six.

## Run it

```
pip install -r requirements.txt
python pipeline/fetch_history.py    # DOT files, a few minutes the first time
python pipeline/run_model.py        # SQL, checks, backtest, forecasts, ledger
python pipeline/fetch_live.py       # airport status and weather
python pipeline/fetch_planes.py     # cargo aircraft positions
python -m http.server -d site       # open http://localhost:8000
python -m pytest -q
```

Rerun the tests after changing anything in `pipeline/`. `test_no_peeking` and `test_ai_no_peeking` guard against using data that was not yet published.

## Status

Done: data pipeline, SQL quality checks, AI model and rival, backtest, globe page, whole-network view and workflow, simulated container tracking, tests, and the update job in `.github/workflows/update.yml`.
Hosting: the page address is https://keerthana2k.github.io/Amazon-Supply-Chain-Project/. It went live on December 24, 2026. FAA, weather and adsb.lol accept requests from GitHub.
Excel: `analysis/excel.py` builds `site/commit-clock.xlsx`. Rebuild it by hand when `data_through` changes, then recalculate it in LibreOffice or Excel and save, so that the values show everywhere.
Next: the walkthrough. The one-page memo is written outside this repository.

## Working rules

- Several people and Claude sessions edit this repository. Pull before starting, and keep changes small.
- The code may be public. Keep personal details and private plans out of files and commit messages.
- Write for readers new to air cargo: short sentences and plain words.
