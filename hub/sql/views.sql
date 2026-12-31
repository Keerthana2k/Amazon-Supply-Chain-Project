-- What the pages, the workbook and Power BI read. The views always show the newest state of the tables.
drop view if exists clock;
create view clock as select max(run_at) as now from loads;

-- How long each report took to arrive, in minutes. Over 15 minutes is late. Airports file up to ten minutes early.
drop view if exists arrivals;
create view arrivals as
select w.airport, a.city, a.country, w.region, w.event_at, w.arrived_at, w.versions,
       round((julianday(w.arrived_at) - julianday(w.event_at)) * 1440, 1) as minutes_late,
       (julianday(w.arrived_at) - julianday(w.event_at)) * 1440 > 15 as late
from weather w join airports a on a.code = w.airport;

-- The newest report of each airport. An airport is silent when nothing has come in for two hours.
drop view if exists airport_status;
create view airport_status as
with newest as (
    select *, row_number() over (partition by airport order by event_at desc) as n from weather)
select a.code, a.icao, a.city, a.country, c.name as country_name, a.region, a.lat, a.lon, a.tonnes_day,
       w.event_at, w.arrived_at, w.gust, w.visibility, w.sky, w.risk,
       round((julianday(k.now) - julianday(w.event_at)) * 1440) as age_minutes,
       case when w.event_at is null or julianday(k.now) - julianday(w.event_at) > 2 / 24.0 then 'silent'
            when w.risk is not null then 'bad weather' else 'normal' end as status,
       d.reason as delay
from airports a
cross join clock k
left join countries c on c.country = a.country
left join newest w on w.airport = a.code and w.n = 1
left join delays d on d.airport = a.code and d.last_seen = k.now;

-- How complete each region is, and the hour up to which 95 in 100 of its cargo has reported. That is its watermark.
drop view if exists region_status;
create view region_status as
with ranked as (
    select region, event_at, sum(tonnes_day) over (partition by region order by event_at desc) as covered,
           sum(tonnes_day) over (partition by region) as total
    from airport_status where event_at is not null),
marks as (select region, max(event_at) as complete_to from ranked where covered >= 0.95 * total group by region),
speed as (
    select region, count(*) as reports, avg(late) as late_share, avg(max(minutes_late, 0)) as average_minutes, sum(versions - 1) as corrected
    from arrivals, clock where julianday(event_at) > julianday(now) - 1 group by region)
select s.region, count(*) as airports, sum(s.status <> 'silent') as reporting, round(sum(s.tonnes_day)) as tonnes_day,
       round(sum(case when s.status = 'bad weather' or s.delay is not null then s.tonnes_day else 0 end)) as tonnes_exposed,
       m.complete_to, p.reports, round(p.late_share, 4) as late_share, round(p.average_minutes, 1) as average_minutes, p.corrected
from airport_status s left join marks m using (region) left join speed p using (region)
group by s.region;

drop view if exists cargo_now;
create view cargo_now as
select reporter, country, month, tonnes, version, loaded_at from (
    select *, row_number() over (partition by reporter, country, month order by version desc) as n from cargo) where n = 1;

-- Tonnes exposed today by country, counted at the airport abroad.
drop view if exists country_status;
create view country_status as
select s.country, s.country_name, s.region, count(*) as airports, sum(s.status <> 'silent') as reporting, round(sum(s.tonnes_day), 1) as tonnes_day,
       round(sum(case when s.status = 'bad weather' then s.tonnes_day else 0 end), 1) as tonnes_exposed
from airport_status s where s.country <> 'US' group by s.country;

-- How far each country's own cargo report has come.
drop view if exists reporters;
create view reporters as
select r.reporter, coalesce(n.name, r.reporter) as name, r.month as newest, r.months, r.tonnes
from (select reporter, month, tonnes, count(*) over (partition by reporter) as months, row_number() over (partition by reporter order by month desc) as n
      from cargo_now where reporter <> 'US' or country = 'ALL') r
left join countries n on n.country = r.reporter where r.n = 1;

drop view if exists kpis;
create view kpis as
with recent as (
    select a.* from accuracy a, (select max(month) as last from accuracy) z
    where a.months_ahead = 3 and a.month > strftime('%Y-%m', z.last || '-01', '-12 months')),
monthly as (select month, tonnes from cargo_now where reporter = 'US' and country = 'ALL'),
latest as (select max(month) as month from monthly),
year_ago as (select m.tonnes from monthly m, latest l where m.month = strftime('%Y-%m', l.month || '-01', '-12 months')),
all_kpis as (
select 1 as sort, 'forecast_error' as kpi, 'Forecast error' as name, (select sum(abs(actual - forecast)) / sum(actual) from recent) as value,
       'percent' as unit, null as target, null as better, 'Three months ahead, last 12 months, 18 largest countries' as note, 'monthly' as changes
union all select 2, 'inside_range', 'Months inside the forecast range', (select avg(inside_range) from recent), 'percent', 0.8, 'near',
       'The range is meant to hold 80%', 'monthly'
union all select 3, 'cargo', 'Export cargo, newest month', (select tonnes from monthly join latest using (month)), 'tonnes', (select tonnes from year_ago), null,
       (select 'Official data for ' || month || ', against the same month a year before' from latest), 'monthly'
union all select 4, 'plans_outside', 'Plans outside their safe zone', (select value from plan_totals where name = 'outside'), 'count', null, 'low',
       (select 'Of ' || printf('%,d', value) || ' plans reviewed' from plan_totals where name = 'reviewed'), 'monthly'
union all select 5, 'saving_open', 'Saving still open', (select value from plan_totals where name = 'all_saves'), 'tonnes', null, 'low', 'In tonnes of early space, if every plan were changed', 'monthly'
union all select 6, 'airports_reporting', 'Airports reporting', (select avg(status <> 'silent') from airport_status), 'percent', 0.95, 'high',
       (select sum(status <> 'silent') || ' of ' || count(*) || ' airports sent a report in the last two hours' from airport_status), 'live'
union all select 7, 'late_reports', 'Reports arriving late', (select avg(late) from arrivals, clock where julianday(event_at) > julianday(now) - 1), 'percent', 0.05, 'low',
       'More than 15 minutes after the event, last 24 hours', 'live'
union all select 8, 'exposed', 'Cargo exposed now', (select sum(tonnes_day) from airport_status where status = 'bad weather' or delay is not null), 'tonnes a day', null, 'low',
       'Usual cargo at airports with bad weather or delays, both ends of each route', 'live'
union all select 9, 'missing', 'Cargo missing from the US data', (select sum(missing) from both_ends where month = (select month from latest)), 'tonnes', null, 'low',
       (select 'Seen abroad but not in the US figures for ' || month || ', from ' || (select count(distinct reporter) from cargo where reporter <> 'US') || ' countries that count the other end' from latest), 'monthly')
select a.*, k.now as measured_at,
       case when value is null then 'no data' when target is null or better is null then 'info'
            when better = 'high' then case when value >= target then 'on target' else 'off target' end
            when better = 'low' then case when value <= target then 'on target' else 'off target' end
            else case when abs(value - target) <= 0.05 then 'on target' else 'off target' end end as status
from all_kpis a, clock k;
