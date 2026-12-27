-- Cargo above what the aircraft could lift. Either the weight or the payload was filed wrongly.
select make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL - PAYLOAD) / 2204.62 as value,
       string_agg(distinct UNIQUE_CARRIER, ', ') as detail
from segment
where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' and YEAR >= 2021 and FREIGHT + MAIL > PAYLOAD * 1.05
group by all;
