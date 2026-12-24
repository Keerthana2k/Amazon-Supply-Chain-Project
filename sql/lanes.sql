-- Monthly outbound air cargo and capacity by destination country, in metric tonnes.
-- Source: US DOT T-100 International, all carriers. Weights arrive in pounds.
-- Demand comes from the market table (where cargo was loaded and unloaded).
-- Capacity comes from the segment table (each flight leg). AIRCRAFT_CONFIG 2 = all-cargo aircraft.
create or replace table lanes as
with demand as (
    select DEST_COUNTRY as lane, make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 as tonnes
    from market
    where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US'
    group by all
),
capacity as (
    select DEST_COUNTRY as lane, make_date(YEAR, MONTH, 1) as month,
           sum(FREIGHT + MAIL) filter (AIRCRAFT_CONFIG = 2) / 2204.62 as freighter_tonnes,
           sum(PAYLOAD) filter (AIRCRAFT_CONFIG = 2) / 2204.62        as freighter_payload
    from segment
    where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US'
    group by all
)
select lane, month, coalesce(tonnes, 0) as tonnes,
       coalesce(freighter_tonnes, 0) as freighter_tonnes, coalesce(freighter_payload, 0) as freighter_payload
from demand full join capacity using (lane, month);
