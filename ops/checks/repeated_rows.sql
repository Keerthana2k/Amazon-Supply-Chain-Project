-- Rows that appear twice with every field the same. Counted in tonnes, so that a few tiny repeats do not raise an alarm.
select month, sum(tonnes * (copies - 1)) as value, sum(copies - 1) || ' rows' as detail
from (
    select make_date(YEAR, MONTH, 1) as month, UNIQUE_CARRIER, ORIGIN, DEST, CLASS, (FREIGHT + MAIL) / 2204.62 as tonnes, count(*) as copies
    from market where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' and YEAR >= 2021 and FREIGHT + MAIL > 0
    group by all having copies > 1
)
group by month;
