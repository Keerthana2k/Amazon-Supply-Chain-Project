-- Share of each lane's tonnes that was loaded at each US airport over the latest 12 months.
create or replace table gateways as
with recent as (
    select DEST_COUNTRY as lane, ORIGIN as airport, sum(FREIGHT + MAIL) / 2204.62 as tonnes
    from market
    where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US'
      and make_date(YEAR, MONTH, 1) > (select max(make_date(YEAR, MONTH, 1)) from market) - interval 12 month
    group by all
)
select lane, airport, tonnes, tonnes / sum(tonnes) over (partition by lane) as share
from recent
where tonnes > 0;
