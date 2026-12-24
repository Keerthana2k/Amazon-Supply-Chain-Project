# Commit Clock: context for Claude

## Goal

A public, live dashboard for US export air cargo. For each destination country it answers two questions: how much space to book, and whether to book now or wait. It should be novel, honest about its limits, and easy to explain aloud in two minutes.

## Scope for January 2, 2027

In: the hosted dashboard, scheduled updates, an Excel version of the board, a one-page memo, and a two-minute walkthrough.
Out: new machine-learning models, logins, paid data, a move to AWS. Stop adding features on December 29.

## Decisions already made

- Judge forecasts by the cost of the booking they lead to (regret), not by accuracy alone.
- Demand comes from the DOT T-100 **market** table and capacity from the **segment** table. Summing flight legs overstates demand, because Asian freighters refuel in Anchorage.
- Live airport and weather feeds show cargo exposed today. They do not change the monthly forecast, and the page must not imply that they do.
- A live signal enters the forecast only if it cuts backtest error by at least 1%. Exchange rates failed this test and are left out.
- The ledger (`site/data/ledger.json`) is append-only. Never edit or delete a saved forecast. Only add the actual figure.
- The site is plain HTML with no build step.

## Method

1. Nine simple forecasters per lane, in `pipeline/model.py`.
2. Each is tried at eleven booking levels, from 70% to 120% of its forecast.
3. Regret = booked + premium x shortfall - demand. Unused space is wasted.
4. Low recent regret earns more weight: 30-month window, 0.95 decay, 80% shared across lanes. The weighted average is the booking.
5. Regret at one to six months ahead gives the value of waiting. The page compares it with the price rise the reader sets.

Sharpness (20) and sharing (0.8) were chosen on October 2020 to September 2023. Do not tune anything on the test months, October 2023 to September 2026.

## Results to state accurately

- Late space 30% dearer, booked three months ahead: 27% less avoidable cost than booking the most accurate model's forecast, and 19% less than booking a plain average of the nine models.
- Late space about double: the plain average is 3% to 5% better than this method.
- The 80% range held the actual figure about 78% of the time.
- Call it a new combination of known ideas, not a first.

## Data caveats

- All airlines and all cargo. Never present it as any one company's volumes.
- Monthly, and published about ten weeks after the month ends.
- Cargo carried, not cargo that found no space.
- Prices on the page are the reader's assumptions.
- Some transit cargo remains, most visibly Mexico via Anchorage.
- The backtest uses today's revised data and assumes the current publication delay.
- Census code 9880 (low-value exports) is estimated from past ratios. Do not use it as evidence of a change.
- OpenSky aircraft positions refused our server. The FAA and weather sites do not allow direct browser calls, so a scheduled job fetches them.

## Run it

```
pip install -r requirements.txt
python pipeline/fetch_history.py    # DOT files, a few minutes the first time
python pipeline/run_model.py        # SQL, checks, backtest, forecasts, ledger
python pipeline/fetch_live.py       # airport status and weather
python -m http.server -d site       # open http://localhost:8000
python -m pytest -q
```

Rerun the tests after changing anything in `pipeline/`. `test_no_peeking` guards against using data that was not yet published.

## Status

Done: data pipeline, SQL quality checks, model, backtest, dashboard, tests, and a draft update job in `deploy/github-pages.yml`.
Not switched on: the update job runs only once it is copied to `.github/workflows/update.yml` and GitHub Pages is enabled with GitHub Actions as the source. It has never run, so check that the DOT and FAA sites accept requests from GitHub.
Next, in order: first hosted run, Excel version, one-page memo, walkthrough.

## Working rules

- Several people and Claude sessions edit this repository. Pull before starting, and keep changes small.
- The code may be public. Keep personal details and private plans out of files and commit messages.
- Write for readers new to air cargo: short sentences and plain words.
