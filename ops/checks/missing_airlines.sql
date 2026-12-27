-- Cargo that is probably missing, because an airline that usually files did not file this month.
-- An airline counts if it carried cargo in at least nine of the twelve months before.
with filed as (
    select coalesce(UNIQUE_CARRIER, 'NA') as airline, make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 as tonnes
    from market where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' and YEAR >= 2022
    group by all having tonnes > 0
),
months as (select distinct month from filed),
usual as (
    select m.month, f.airline, sum(f.tonnes) / 12 as tonnes
    from months m join filed f on f.month < m.month and f.month >= m.month - interval 12 month
    group by all having count(*) >= 9 and sum(f.tonnes) / 12 >= 100
)
select u.month, sum(u.tonnes) as value, string_agg(u.airline, ', ' order by u.tonnes desc) as detail
from usual u anti join filed f on f.airline = u.airline and f.month = u.month
group by u.month;
