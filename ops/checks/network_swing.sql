-- Total export cargo against the same month a year earlier. A partial file shows up as a large fall.
with total as (
    select make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 as tonnes
    from market where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' and YEAR >= 2020 group by all
)
select a.month, a.tonnes / b.tonnes - 1 as value, '' as detail
from total a join total b on b.month = a.month - interval 12 month;
