-- An airline's trip report should not equal its flight-leg report.
-- Legs also carry cargo that only passes through the United States, so they normally weigh more.
-- When the two are the same, transit cargo has probably been counted as exports, and demand looks too high.
with trips as (
    select UNIQUE_CARRIER as airline, make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 as tonnes
    from market where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' and YEAR >= 2021 group by all
),
legs as (
    select UNIQUE_CARRIER as airline, make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 as tonnes
    from segment where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' and YEAR >= 2021 group by all
),
gaps as (
    select airline, month, legs.tonnes - trips.tonnes as gap,
           median(legs.tonnes - trips.tonnes) over (partition by airline order by month rows between 12 preceding and 1 preceding) as usual
    from trips join legs using (airline, month)
)
select month, sum(usual) as value, string_agg(airline, ', ') as detail
from gaps where abs(gap) < 1 and usual > 1500 group by month;
