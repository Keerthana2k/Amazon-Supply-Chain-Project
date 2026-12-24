-- The airport that receives the most US cargo in each destination country, over the last 12 months.
create or replace table arrivals as
with recent as (
    select DEST_COUNTRY as lane, DEST as airport, sum(FREIGHT + MAIL) / 2204.62 as tonnes
    from market
    where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US'
      and make_date(YEAR, MONTH, 1) > (select max(make_date(YEAR, MONTH, 1)) from market) - interval 12 month
    group by all
)
select lane, arg_max(airport, tonnes) as airport from recent group by lane;
