-- Data quality checks. Every row returned is a failure, and the pipeline stops.
select 'missing month' as problem, cast(count(distinct month) as varchar) as detail
from lanes having count(distinct month) <> date_diff('month', min(month), max(month)) + 1
union all
select 'negative tonnes', lane from lanes where tonnes < 0
union all
select 'freighter load above payload', lane || ' ' || month from lanes
where freighter_tonnes > freighter_payload * 1.05 and freighter_tonnes > 1000
union all
select 'latest month looks partial', cast(round(latest / typical, 2) as varchar)
from (select sum(tonnes) filter (month = (select max(month) from lanes)) as latest,
             sum(tonnes) filter (month > (select max(month) from lanes) - interval 13 month
                             and month < (select max(month) from lanes)) / 12 as typical from lanes)
where latest / typical < 0.6;
