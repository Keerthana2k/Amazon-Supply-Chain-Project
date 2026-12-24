-- Airlines missing from the latest month, after cargo in at least nine of the twelve
-- months up to their last report.
-- This is a warning, not a failure: an airline may have stopped flying, or its report may be missing.
create or replace table silent as
with filed as (
    select coalesce(UNIQUE_CARRIER, 'NA') as airline, make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 as tonnes
    from market
    where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US'
    group by all having tonnes > 0
),
last_filed as (
    select airline, max(month) as last_month from filed group by airline
    having last_month < (select max(month) from filed)
),
steady as (
    select airline, any_value(last_month) as last_month, count(*) as reported
    from filed join last_filed using (airline)
    where month > last_month - interval 12 month
    group by airline having count(*) >= 9
)
select airline, DEST_COUNTRY as lane, any_value(last_month) as last_month,
       sum(FREIGHT + MAIL) / 2204.62 / any_value(reported) as tonnes     -- Usual tonnes a month, over its last year of reports.
from market join steady on coalesce(UNIQUE_CARRIER, 'NA') = airline
where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US'
  and make_date(YEAR, MONTH, 1) > last_month - interval 12 month
group by all;
