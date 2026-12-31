-- The central database. Every time is text in UTC, such as 2026-12-31T06:30:00Z, so that text order is time order.
-- event_at: when it happened. arrived_at: when the source had it. loaded_at: when this database took it in.
create table if not exists airports (
    code text primary key, icao text, city text, country text, region text, lat real, lon real, tz text, tonnes_day real);
create table if not exists countries (country text primary key, name text);
create table if not exists weather (
    airport text, event_at text, arrived_at text, loaded_at text, region text, gust real, visibility real, sky text, risk text,
    versions integer default 1, primary key (airport, event_at)) without rowid;
create table if not exists aircraft (
    call text, event_at text, loaded_at text, region text, airline text, type text, lat real, lon real, feet real, airport text,
    primary key (call, event_at)) without rowid;
create table if not exists delays (airport text, first_seen text, last_seen text, reason text, primary key (airport, first_seen)) without rowid;
create table if not exists rates (currency text, day text, loaded_at text, per_dollar real, primary key (currency, day)) without rowid;
-- Monthly cargo, in tonnes. Country ALL is every destination together, also those without a route of their own.
-- Every version of a figure is kept. A revised figure is added as a new version, and the old one stays.
create table if not exists cargo (
    reporter text, country text, month text, version integer, tonnes real, loaded_at text, primary key (reporter, country, month, version)) without rowid;
-- One country in one month, counted at both ends of the route. "expected" is what the US figure should be, given the other side.
create table if not exists both_ends (
    country text, month text, us real, abroad real, expected real, missing real, primary key (country, month)) without rowid;
create table if not exists forecasts (
    made text, model text, country text, month text, months_ahead integer, forecast real, low real, high real, book real, actual real,
    primary key (made, model, country, month)) without rowid;
create table if not exists accuracy (
    country text, month text, months_ahead integer, forecast real, low real, high real, booked real, actual real, inside_range integer,
    primary key (country, month, months_ahead)) without rowid;
create table if not exists plans (
    airport text, country text, month text, months_ahead integer, planned real, safe_from real, safe_to real, change real, saving real,
    primary key (airport, country, month)) without rowid;
-- Totals over every plan, before the tonnes in the plans table were rounded.
create table if not exists plan_totals (name text primary key, value real) without rowid;
create table if not exists model_runs (inputs text primary key, built text, data_through text, first_seen text) without rowid;
-- One row for each source and region in each update, also when it failed.
create table if not exists loads (
    run_at text, source text, region text, ok integer, rows_read integer, rows_new integer, rows_corrected integer, error text,
    primary key (run_at, source, region)) without rowid;
create table if not exists kpi_history (run_at text, kpi text, value real, primary key (run_at, kpi)) without rowid;
