-- What was flying to each country each month, in metric tonnes. The factor model reads this.
create or replace table factors as
with demand as (
    select DEST_COUNTRY as lane, make_date(YEAR, MONTH, 1) as month, UNIQUE_CARRIER as airline, sum(FREIGHT + MAIL) / 2204.62 as tonnes,
           sum(FREIGHT) as freight
    from market where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' group by all
),
airlines as (
    select lane, month, sum(tonnes) as tonnes, count(*) filter (freight > 0) as airlines,
           max(tonnes) / greatest(sum(tonnes), 1) as biggest_airline
    from demand group by all
),
space as (
    select DEST_COUNTRY as lane, make_date(YEAR, MONTH, 1) as month, sum(PAYLOAD) / 2204.62 as space,
           coalesce(sum(PAYLOAD) filter (AIRCRAFT_CONFIG = 2), 0) / 2204.62 as freighter_space
    from segment where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' group by all
),
imports as (
    select ORIGIN_COUNTRY as lane, make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 as imports
    from market where DEST_COUNTRY = 'US' and ORIGIN_COUNTRY <> 'US' group by all
)
select lane, month, coalesce(tonnes, 0) as tonnes, coalesce(airlines, 0) as airlines, coalesce(biggest_airline, 0) as biggest_airline,
       coalesce(space, 0) as space, coalesce(freighter_space, 0) as freighter_space, coalesce(imports, 0) as imports
from airlines full join space using (lane, month) full join imports using (lane, month);
