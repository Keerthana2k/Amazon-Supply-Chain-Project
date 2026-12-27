-- Countries whose cargo moved by more than 40% from its average over the twelve months before.
-- Only countries with at least 1,000 tonnes a month are checked.
with lane as (
    select DEST_COUNTRY as country, make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 as tonnes
    from market where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' and YEAR >= 2021 group by all
),
compared as (
    select *, avg(tonnes) over (partition by country order by month rows between 12 preceding and 1 preceding) as usual from lane
)
select month, count(*) as value, string_agg(country, ', ' order by abs(tonnes - usual) desc) as detail
from compared where usual >= 1000 and abs(tonnes / usual - 1) > 0.4 group by month;
