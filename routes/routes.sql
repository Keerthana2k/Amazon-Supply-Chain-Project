-- One row for each airport pair, month and airline, in metric tonnes. The market table says where cargo was loaded and unloaded.
create or replace table carried as
select ORIGIN as origin, DEST as dest, any_value(DEST_COUNTRY) as country, strftime(make_date(YEAR, MONTH, 1), '%Y-%m') as month,
       UNIQUE_CARRIER as airline, sum(FREIGHT) / 2204.62 as freight, sum(MAIL) / 2204.62 as mail
from market where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US'
group by all having freight + mail > 0;

-- One row for each airport pair, month, airline and aircraft. The segment table counts non-stop flights, with all the cargo on board.
create or replace table flown as
select ORIGIN as origin, DEST as dest, strftime(make_date(YEAR, MONTH, 1), '%Y-%m') as month, UNIQUE_CARRIER as airline,
       cast(AIRCRAFT_TYPE as integer) as aircraft, AIRCRAFT_CONFIG = 2 as freighter, sum(DEPARTURES_PERFORMED) as flights,
       sum(FREIGHT + MAIL) / 2204.62 as tonnes, sum(PAYLOAD) / 2204.62 as space, max(DISTANCE) * 1.609344 as km,
       sum(AIR_TIME) / 60 as hours, sum(DEPARTURES_PERFORMED) filter (AIR_TIME > 0) as timed      -- Foreign airlines do not report flying time.
from segment where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US'
group by all having flights > 0 and tonnes > 0;

-- Routes worth drawing: at least five tonnes a month, on average, over the months shown.
create or replace table routes as
select origin, dest, any_value(country) as country, sum(freight + mail) / $months as tonnes
from carried where month >= $first group by origin, dest having sum(freight + mail) / $months >= 5
order by tonnes desc;
